import { useEffect, useMemo, useRef, useState } from "react";
import { io, type Socket } from "socket.io-client";
import type { Room as LiveKitRoom } from "livekit-client";
import { QRCodeSVG } from "qrcode.react";
import { ArrowLeft, ArrowRight, AudioLines, Bell, Check, ChevronDown, CircleHelp, Clock3, Copy, Crown, Headphones, Heart, Home, Info, ListVideo, Mic, MicOff, MoreHorizontal, Pause, Play, Plus, Search, Send, Settings2, Share2, ShieldCheck, SkipBack, Sparkles, Tv, Users, Video, VideoOff, Volume2, X } from "lucide-react";
import matchesSeed from "../public/data/matches.json";
import players from "../public/data/players.json";
import timelineSeed from "../public/data/timeline.json";
import { brand } from "./config/brand";
import { searchMatches } from "../../shared/search";
import { correctionForDrift, estimateClockOffset, expectedPosition } from "../../shared/sync";
import { safeSummary } from "../../shared/validate";
import type { ChatMessage, Match, PlaybackState, RoomMember, TimelineEvent } from "../../shared/types";

type Tab = "Home" | "Matches" | "The Huddle" | "Profile";
type Screen = Tab | "Search" | "Match";
type RoomPayload = { code: string; members: RoomMember[]; state: PlaybackState; chat: ChatMessage[]; everyoneControls: boolean };
type SpeechRecognitionLike = { lang: string; interimResults: boolean; onresult: ((event: { results: { [index: number]: { [index: number]: { transcript: string } } } }) => void) | null; onerror: (() => void) | null; onend: (() => void) | null; start(): void; stop(): void };
declare global { interface Window { SpeechRecognition?: new () => SpeechRecognitionLike; webkitSpeechRecognition?: new () => SpeechRecognitionLike } }

const matches = matchesSeed as Match[];
const timeline = timelineSeed as TimelineEvent[];
const avatarColors = ["#b9f36b", "#9fd4ff", "#ffb17a", "#d9b8ff", "#ffa5b7"];
const socket: Socket = io({ autoConnect: false });

export default function App() {
  const [screen, setScreen] = useState<Screen>("Home");
  const [selectedMatch, setSelectedMatch] = useState<Match>(() => matches.find((match) => match.video) ?? matches[0]);
  const [name, setName] = useState(() => localStorage.getItem("gully-name") || "Yash");
  const [premium, setPremium] = useState(() => localStorage.getItem("gully-premium") === "true");
  const [query, setQuery] = useState("");
  const [searchTab, setSearchTab] = useState("Top");
  const [listening, setListening] = useState(false);
  const [room, setRoom] = useState<RoomPayload | null>(null);
  const [roomCode, setRoomCode] = useState("");
  const [roomInput, setRoomInput] = useState("");
  const [roomError, setRoomError] = useState("");
  const [chatText, setChatText] = useState("");
  const [chatOpen, setChatOpen] = useState(false);
  const [reactions, setReactions] = useState<{ id: string; emoji: string }[]>([]);
  const [position, setPosition] = useState(0);
  const [playback, setPlayback] = useState<PlaybackState>({ playing: false, positionAtServerTime: 0, serverTime: Date.now(), playbackRate: 1 });
  const [syncText, setSyncText] = useState("In sync");
  const [drifts, setDrifts] = useState<Record<string, number>>({});
  const [matchTab, setMatchTab] = useState("Live");
  const [catchupOpen, setCatchupOpen] = useState(false);
  const [level, setLevel] = useState("Regular");
  const [callConfigured, setCallConfigured] = useState(false);
  const [callConnected, setCallConnected] = useState(false);
  const [micOn, setMicOn] = useState(false);
  const [cameraOn, setCameraOn] = useState(false);
  const [speakerOn, setSpeakerOn] = useState(true);
  const [audioBlocked, setAudioBlocked] = useState(false);
  const [callError, setCallError] = useState("");
  const [flashMessage, setFlashMessage] = useState("");
  const [gesture, setGesture] = useState(false);
  const [serverWaking, setServerWaking] = useState(true);
  const [dark, setDark] = useState(() => localStorage.getItem("gully-dark") === "true");
  const videoRef = useRef<HTMLVideoElement>(null);
  const socketOffset = useRef<number[]>([]);
  const lastDriftSent = useRef(0);
  const liveKitRef = useRef<LiveKitRoom | null>(null);
  const callMediaRef = useRef<HTMLDivElement>(null);
  const callMediaElements = useRef<HTMLMediaElement[]>([]);

  useEffect(() => {
    localStorage.setItem("gully-name", name);
    localStorage.setItem("gully-premium", String(premium));
    localStorage.setItem("gully-dark", String(dark));
  }, [name, premium, dark]);
  useEffect(() => {
    let active = true;
    let retryTimer: number | undefined;
    const checkServer = async () => {
      try {
        const response = await fetch("/api/health", { cache: "no-store", signal: AbortSignal.timeout(10_000) });
        if (!response.ok) throw new Error(`Health check returned ${response.status}`);
        const data = await response.json() as { ok: boolean; callsConfigured: boolean };
        if (!active) return;
        if (!data.ok) throw new Error("Server is not ready");
        setCallConfigured(data.callsConfigured);
        setServerWaking(false);
      } catch {
        if (active) retryTimer = window.setTimeout(() => { void checkServer(); }, 3000);
      }
    };
    void checkServer();
    return () => { active = false; if (retryTimer !== undefined) window.clearTimeout(retryTimer); };
  }, []);
  useEffect(() => {
    const onState = (state: PlaybackState) => { setPlayback(state); };
    const onMembers = (members: RoomMember[]) => setRoom((r) => r ? { ...r, members } : r);
    const onMessage = (message: ChatMessage) => setRoom((r) => r ? { ...r, chat: [...r.chat, message] } : r);
    const onReaction = (reaction: { id: string; emoji: string }) => { setReactions((r) => [...r, reaction]); window.setTimeout(() => setReactions((r) => r.filter((x) => x.id !== reaction.id)), 2400); };
    socket.on("sync:state", onState); socket.on("room:members", onMembers); socket.on("chat:message", onMessage); socket.on("reaction", onReaction);
    socket.on("room:settings", (settings: { everyoneControls: boolean }) => setRoom((r) => r ? { ...r, ...settings } : r));
    socket.on("connect", () => { const inviteCode = window.location.pathname.match(/^\/r\/([A-HJ-NP-Z2-9]{6})$/i)?.[1]; const code = inviteCode ?? localStorage.getItem("gully-room"); if (code && name) socket.emit("room:join", { code, name, color: avatarColors[0] }, (data: RoomPayload | { error: string }) => { if ("error" in data) { localStorage.removeItem("gully-room"); setRoomError(data.error); return; } setRoom(data); setPlayback(data.state); setCatchupOpen(true); setScreen("The Huddle"); localStorage.setItem("gully-room", data.code); }); });
    socket.connect();
    return () => { socket.off("sync:state", onState); socket.off("room:members", onMembers); socket.off("chat:message", onMessage); socket.off("reaction", onReaction); socket.off("room:settings"); };
  }, [name]);
  useEffect(() => {
    if (!room) return;
    let active = true;
    const ping = () => { const sent = Date.now(); socket.emit("clock:ping", {}, (data: { serverTime: number }) => { if (!active || !data?.serverTime) return; socketOffset.current = [...socketOffset.current, data.serverTime - (sent + Date.now()) / 2].slice(-5); }); };
    ping(); const pingTimer = window.setInterval(ping, 30_000);
    const timer = window.setInterval(() => {
      const now = Date.now() + estimateClockOffset(socketOffset.current);
      const expected = expectedPosition(playback, now);
      const el = videoRef.current;
      if (el && el.readyState > 0 && Number.isFinite(el.currentTime)) {
        const drift = expected - el.currentTime;
        const decision = correctionForDrift(drift, expected);
        if (decision.kind === "seek" && Math.abs(drift) > 1) el.currentTime = expected;
        if (decision.kind === "rate") el.playbackRate = decision.playbackRate;
        else if (decision.kind === "none") el.playbackRate = playback.playbackRate;
        const clientId = socket.id ?? "local";
        setPosition(el.currentTime); setDrifts((d) => ({ ...d, [clientId]: Number(drift.toFixed(2)) }));
        if (Date.now() - lastDriftSent.current > 2000) {
          lastDriftSent.current = Date.now();
          socket.emit("sync:drift", { code: room.code, drift: Number(drift.toFixed(2)) });
        }
        setSyncText(el.readyState < 2 ? "Buffering" : Math.abs(drift) < .15 ? "In sync" : "Catching up");
      } else { setPosition(expected); setSyncText("Buffering"); }
    }, 500);
    return () => { active = false; clearInterval(timer); clearInterval(pingTimer); };
  }, [room?.code, playback]);
  useEffect(() => {
    const el = videoRef.current;
    if (el && playback.playing && room) void el.play().catch(() => { setSyncText("Tap to join"); setGesture(true); });
    if (el && !playback.playing) el?.pause();
  }, [playback.playing, room?.code, screen]);
  useEffect(() => () => { liveKitRef.current?.disconnect(); }, []);

  const results = useMemo(() => {
    const found = searchMatches(query, matches);
    if (!query.trim() || found.length) return found;
    const playerTeams = players.filter((p) => p.name.toLowerCase().includes(query.toLowerCase())).map((p) => p.team.toLowerCase());
    if (playerTeams.length) return matches.filter((m) => playerTeams.some((team) => m.teams.some((name) => name.toLowerCase() === team)));
    if (/highlight|video|clip|watch|live/i.test(query)) return [matches[0]];
    return found;
  }, [query]);
  const summary = useMemo(() => createSummary(position, level), [position, level]);
  const selectedSeries = [...new Set(matches.map((m) => m.series))];

  function openMatch(match: Match) { setSelectedMatch(match); setMatchTab("Live"); setScreen("Match"); }
  function openHuddle(match?: Match) {
    setSelectedMatch(match?.video ? match : matches.find((item) => item.video) ?? match ?? matches[0]);
    setScreen("The Huddle");
  }
  function joinRoom(code: string) {
    setRoomError("");
    socket.emit("room:join", { code: code.trim().toUpperCase(), name, color: avatarColors[0] }, (data: RoomPayload | { error: string }) => {
      if ("error" in data) { setRoomError(data.error); return; }
      setRoom(data); setPlayback(data.state); setPosition(data.state.positionAtServerTime); setScreen("The Huddle"); localStorage.setItem("gully-room", data.code); setCatchupOpen(true);
    });
  }
  useEffect(() => {
    const code = window.location.pathname.match(/^\/r\/([A-HJ-NP-Z2-9]{6})$/i)?.[1];
    if (code) { setRoomInput(code.toUpperCase()); setScreen("The Huddle"); }
  }, []);
  function createRoom() {
    setRoomError("");
    if (!premium) { setRoomError("Turn on Premium demo in Profile to create a room. No payment."); return; }
    socket.emit("room:create", { name, color: avatarColors[0] }, (data: RoomPayload | { error: string }) => {
      if ("error" in data) { setRoomError(data.error); return; }
      setRoom(data); setPlayback(data.state); setScreen("The Huddle"); localStorage.setItem("gully-room", data.code);
    });
  }
  function leaveRoom() { if (room) socket.emit("room:leave", { code: room.code }); setRoom(null); setChatOpen(false); localStorage.removeItem("gully-room"); void leaveCall(); }
  function control(kind: "play" | "pause" | "seek" | "rate", next?: number) {
    if (!room) return;
    const playing = kind === "play" ? true : kind === "pause" ? false : playback.playing;
    const positionNow = kind === "seek" ? next ?? position : videoRef.current?.currentTime ?? position;
    const playbackRate = kind === "rate" ? next ?? playback.playbackRate : playback.playbackRate;
    socket.emit("sync:update", { code: room.code, playing, position: positionNow, playbackRate });
  }
  function sendChat(event: React.FormEvent) { event.preventDefault(); if (!room || !chatText.trim()) return; socket.emit("chat:send", { code: room.code, text: chatText }); setChatText(""); }
  async function shareRoom() {
    if (!room) return;
    const url = `${location.origin}/r/${room.code}`;
    if (navigator.share) { try { await navigator.share({ title: "Join my Gully Huddle", text: `Watch together — room ${room.code}`, url }); } catch { /* User cancelled share. */ } }
    else { await navigator.clipboard.writeText(`${url} · Code ${room.code}`); notify("Invite copied"); }
  }
  function notify(message: string) { setFlashMessage(message); window.setTimeout(() => setFlashMessage(""), 2200); }
  function startVoiceSearch() {
    const Constructor = window.SpeechRecognition ?? window.webkitSpeechRecognition;
    if (!Constructor) { notify("Voice search isn't available in this browser."); return; }
    const recognition = new Constructor(); recognition.lang = "en-IN"; recognition.interimResults = false;
    recognition.onresult = (event) => { setQuery(event.results[0][0].transcript); setListening(false); };
    recognition.onerror = () => { setListening(false); notify("Couldn't hear that. Try typing instead."); };
    recognition.onend = () => setListening(false); recognition.start(); setListening(true);
  }
  async function enterCall() {
    if (!room || !callConfigured) return;
    setCallError("");
    try {
      const response = await fetch("/api/call-token", { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ room: room.code, participant: name }) });
      if (!response.ok) throw new Error("Couldn't get a call token.");
      const { token, url } = await response.json() as { token: string; url: string };
      const { Room, RoomEvent, Track, VideoPresets, VideoQuality, ConnectionQuality, LocalVideoTrack } = await import("livekit-client");
      const lk = new Room({ adaptiveStream: true, dynacast: true, videoCaptureDefaults: { resolution: VideoPresets.h360 } });
      lk.on(RoomEvent.TrackSubscribed, (track) => {
        const element = track.attach();
        element.className = track.kind === Track.Kind.Video ? "remote-video-feed" : "remote-audio-feed";
        element.autoplay = true;
        if (track.kind === Track.Kind.Video) element.setAttribute("playsinline", "");
        else element.muted = !speakerOn;
        callMediaRef.current?.appendChild(element);
        callMediaElements.current.push(element);
      });
      lk.on(RoomEvent.TrackUnsubscribed, (track) => {
        track.detach().forEach((element) => element.remove());
        callMediaElements.current = callMediaElements.current.filter((element) => element.isConnected);
      });
      lk.on(RoomEvent.AudioPlaybackStatusChanged, () => setAudioBlocked(!lk.canPlaybackAudio));
      lk.on(RoomEvent.ConnectionQualityChanged, (quality, participant) => {
        if (participant.identity !== lk.localParticipant.identity) return;
        for (const publication of lk.localParticipant.videoTrackPublications.values()) {
          const track = publication.track;
          if (track instanceof LocalVideoTrack) track.setPublishingQuality(quality === ConnectionQuality.Poor || quality === ConnectionQuality.Lost ? VideoQuality.LOW : VideoQuality.HIGH);
        }
      });
      await lk.connect(url, token);
      liveKitRef.current = lk;
      setCallConnected(true);
      try { await lk.startAudio(); setAudioBlocked(false); } catch { setAudioBlocked(true); }
      void lk.startVideo().catch(() => setCallError("Tap the call video control to enable remote video."));
    } catch (error) { setCallError(error instanceof Error ? error.message : "Call connection failed."); }
  }
  async function toggleMic() { try { const enabled = !micOn; await liveKitRef.current?.localParticipant.setMicrophoneEnabled(enabled); setMicOn(enabled); if (room) socket.emit("call:mute", { code: room.code, muted: !enabled }); setCallError(""); } catch { setCallError("Microphone permission was denied or unavailable."); } }
  async function toggleCamera() { try { await liveKitRef.current?.localParticipant.setCameraEnabled(!cameraOn); setCameraOn(!cameraOn); setCallError(""); } catch { setCallError("Camera permission was denied or unavailable."); } }
  async function toggleSpeaker() {
    if (audioBlocked) {
      try { await liveKitRef.current?.startAudio(); setAudioBlocked(false); }
      catch { setCallError("Tap again to enable call audio."); }
      return;
    }
    const enabled = !speakerOn; setSpeakerOn(enabled);
    for (const element of callMediaElements.current) if (element.tagName === "AUDIO") element.muted = !enabled;
  }
  async function leaveCall() {
    liveKitRef.current?.disconnect(); liveKitRef.current = null;
    callMediaElements.current.forEach((element) => element.remove()); callMediaElements.current = [];
    callMediaRef.current?.replaceChildren();
    setCallConnected(false); setMicOn(false); setCameraOn(false); setSpeakerOn(true); setAudioBlocked(false);
  }

  return <div className={`app font-sans ${dark ? "dark" : ""}`}>
    {serverWaking && <div className="server-waking" role="status" aria-live="polite"><span className="server-waking-indicator"/><b>Waking up the server...</b><small>Free hosting can take up to a minute to start.</small></div>}
    <header className="topbar">
      {screen === "Search" || screen === "Match" ? <button className="icon-btn" aria-label="Go back" onClick={() => setScreen(screen === "Search" ? "Home" : "Matches")}><ArrowLeft /></button> : <Logo onClick={() => setScreen("Home")} />}
      {screen === "Search" ? <div className="searchbox"><Search size={18}/><input autoFocus value={query} onChange={(e) => setQuery(e.target.value)} placeholder="Teams, players, series..." aria-label="Search sport"/>{query && <button className="clear-btn" onClick={() => setQuery("")}><X size={16}/></button>}</div> :
      screen === "Match" ? <div className="top-title"><span>{selectedMatch.series}</span><b>{selectedMatch.shortCodes.join(" vs ")}</b></div> :
      <div className="top-spacer"/>}
      {screen !== "Search" && <button className="icon-btn search-action" aria-label="Search" onClick={() => { setQuery(""); setScreen("Search"); }}><Search /></button>}
      {screen !== "Search" && screen !== "Match" && <button className="icon-btn" aria-label="Notifications"><Bell /></button>}
    </header>

    <main className="page">
      {screen === "Home" && <HomeScreen onMatch={openMatch} onSearch={() => { setQuery(""); setScreen("Search"); }} onHuddle={() => openHuddle()} series={selectedSeries}/>}
      {screen === "Matches" && <MatchesScreen onMatch={openMatch}/>}
      {screen === "Search" && <SearchScreen query={query} results={results} tab={searchTab} setTab={setSearchTab} onVoice={startVoiceSearch} listening={listening} onMatch={openMatch} onSearchQuery={setQuery}/>}
      {screen === "Match" && <MatchScreen match={selectedMatch} tab={matchTab} setTab={setMatchTab} position={position} onHuddle={() => openHuddle(selectedMatch)}/>}
      {screen === "The Huddle" && <HuddleScreen room={room} match={selectedMatch} name={name} premium={premium} openProfile={()=>setScreen("Profile")} roomInput={roomInput} setRoomInput={setRoomInput} roomError={roomError} createRoom={createRoom} joinRoom={joinRoom} leaveRoom={leaveRoom} onMatch={() => openMatch(matches[0])} videoRef={videoRef} mediaRef={callMediaRef} playback={playback} position={position} control={control} syncText={syncText} drifts={drifts} gesture={gesture} setGesture={setGesture} chatOpen={chatOpen} setChatOpen={setChatOpen} chatText={chatText} setChatText={setChatText} sendChat={sendChat} reactions={reactions} sendReaction={(emoji) => room && socket.emit("reaction:send", { code: room.code, emoji })} shareRoom={shareRoom} catchupOpen={catchupOpen} setCatchupOpen={setCatchupOpen} level={level} setLevel={setLevel} summary={summary} callConfigured={callConfigured} callConnected={callConnected} micOn={micOn} cameraOn={cameraOn} speakerOn={speakerOn} audioBlocked={audioBlocked} toggleSpeaker={toggleSpeaker} enterCall={enterCall} toggleMic={toggleMic} toggleCamera={toggleCamera} leaveCall={leaveCall} callError={callError}/>}
      {screen === "Profile" && <ProfileScreen name={name} setName={setName} premium={premium} setPremium={setPremium} dark={dark} setDark={setDark} notify={notify}/>}
    </main>
    <nav className="tabbar" aria-label="Main navigation">
      {(["Home","Matches","The Huddle","Profile"] as Tab[]).map((tab) => <button key={tab} className={`tab-item ${screen === tab || (tab === "Matches" && screen === "Match") ? "active" : ""}`} onClick={() => tab === "The Huddle" ? openHuddle() : setScreen(tab)} aria-current={screen === tab ? "page" : undefined}>
        {tab === "Home" ? <Home/> : tab === "Matches" ? <ListVideo/> : tab === "The Huddle" ? <Users/> : <span className="tab-avatar">R</span>}<span>{tab === "The Huddle" ? "Huddle" : tab}</span>
      </button>)}
    </nav>
    {flashMessage && <div className="toast" role="status">{flashMessage}</div>}
  </div>;
}

function Logo({ onClick }: { onClick: () => void }) {
  return <button className="brand-lockup" onClick={onClick} aria-label="Gully Live home"><svg className="brand-mark" viewBox="0 0 42 42" aria-hidden="true"><rect width="42" height="42" rx="14" fill="currentColor"/><path d="M12 27 21 9l10 23M15 20h13M19 27l5-9" fill="none" stroke="#14231b" strokeWidth="3.1" strokeLinecap="round" strokeLinejoin="round"/></svg><span>gully<span className="brand-live">live</span></span></button>;
}
function TeamBadge({ code, color = "lime" }: { code: string; color?: string }) { return <span className={`team-badge ${color}`}>{code}</span>; }
function MatchCard({ match, onClick, compact = false }: { match: Match; onClick: () => void; compact?: boolean }) {
  return <button className={`match-card ${compact ? "compact" : ""}`} onClick={onClick}>
    <div className="match-card-top"><span className="eyebrow">{match.series}</span>{match.status === "live" ? <span className="live-tag"><i/> LIVE</span> : match.status === "completed" ? <span className="ended-tag">RESULT</span> : <span className="subtle-time">{match.startTime ?? "UP NEXT"}</span>}</div>
    <div className="teams-row"><div className="team"><TeamBadge code={match.shortCodes[0]}/><b>{match.shortCodes[0]}</b></div><span className="versus">v</span><div className="team"><TeamBadge code={match.shortCodes[1]} color="lavender"/><b>{match.shortCodes[1]}</b></div></div>
    <div className="match-score">{match.score}</div>
    {!compact && <div className="match-footer"><span>{match.venue}</span><ArrowRight size={16}/></div>}
  </button>;
}
function HomeScreen({ onMatch, onSearch, onHuddle, series }: { onMatch: (m: Match) => void; onSearch: () => void; onHuddle: () => void; series: string[] }) {
  const live = matches.filter((m) => m.status === "live");
  const upcoming = matches.filter((m) => m.status === "upcoming").slice(0, 3);
  return <div className="home-screen">
    <section className="welcome-row"><div><p className="eyebrow">SUNDAY, MATCH DAY</p><h1>The game hits<br/>different <em>together.</em></h1></div><button className="round-search" onClick={onSearch} aria-label="Search matches"><Search/></button></section>
    <div className="series-row">{series.slice(0,4).map((s) => <button className="series-chip" key={s} onClick={onSearch}>{s}</button>)}</div>
    <SectionTitle title="Live now" action="All live" onAction={onSearch}/>
    <div className="horizontal-rail">{live.map((m) => <MatchCard key={m.id} match={m} onClick={() => onMatch(m)}/>)}</div>
    <div className="sync-banner"><span className="sync-icon"><AudioLines/></span><div><b>Same match. Your own stream.</b><small>Sync the moment, not the video.</small></div><ArrowRight size={17}/></div>
    <SectionTitle title="Coming up" action="See fixtures" onAction={onSearch}/>
    <div className="upcoming-list">{upcoming.map((m) => <MatchCard key={m.id} match={m} compact onClick={() => onMatch(m)}/>)}</div>
    <SectionTitle title="Quick highlights" action="Explore" onAction={() => onMatch(matches[0])}/>
    <div className="horizontal-rail highlight-rail">
      {[["Last-over nerves","0:28",31],["One to remember","0:16",72],["The perfect cover drive","0:22",116]].map(([title,duration,start]) => <button className="highlight-card" key={title} onClick={() => onMatch(matches[0])}><div className="highlight-thumb"><span className="play-disc"><Play size={16} fill="currentColor"/></span><span className="duration">{duration}</span></div><b>{title}</b><small>India v Australia · Moment {start}s</small></button>)}
    </div>
    <button className="huddle-promo" onClick={onHuddle}><div className="huddle-art"><div className="orbit o1"/><div className="orbit o2"/><span>🏏</span><span className="mini-face f1">R</span><span className="mini-face f2">A</span></div><div><span className="eyebrow">MAKE IT A MOMENT</span><h2>Start a Huddle</h2><p>Bring your people into the game.</p></div><ArrowRight/></button>
    <p className="sample-note"><Info size={14}/> Scores and match details are illustrative sample data.</p>
  </div>;
}
function SectionTitle({ title, action, onAction }: { title: string; action: string; onAction: () => void }) { return <div className="section-title"><h2>{title}</h2><button onClick={onAction}>{action}<ArrowRight size={15}/></button></div>; }
function MatchesScreen({ onMatch }: { onMatch: (m: Match) => void }) {
  const [filter, setFilter] = useState("All");
  const filtered = matches.filter((m) => filter === "All" || m.status === filter.toLowerCase());
  return <div className="screen-pad"><div className="screen-heading"><span className="eyebrow">THE FIXTURES</span><h1>Matches</h1><p>Follow every fixture, from first ball to final call.</p></div><div className="filter-row">{["All","Live","Upcoming","Completed"].map((item) => <button key={item} className={`filter-chip ${filter === item ? "selected" : ""}`} onClick={() => setFilter(item)}>{item}</button>)}</div>{filtered.length ? <div className="match-grid">{filtered.map((m) => <MatchCard key={m.id} match={m} onClick={() => onMatch(m)}/>)}</div> : <EmptyState title="Nothing on this list" text="Try another match filter."/ >}<p className="sample-note">Sample fixture data · Scores shown for demo only.</p></div>;
}
function SearchScreen({ query, results, tab, setTab, onVoice, listening, onMatch, onSearchQuery }: { query: string; results: Match[]; tab: string; setTab: (s: string) => void; onVoice: () => void; listening: boolean; onMatch: (m: Match) => void; onSearchQuery: (q: string) => void }) {
  const tabs = ["Top","Matches","Tours","Players","Videos"];
  return <div className="search-screen">
    {!query ? <><div className="screen-heading"><span className="eyebrow">FIND YOUR GAME</span><h1>Search</h1></div><div className="search-section"><SectionTitle title="Trending searches" action="" onAction={() => {}}/>{["India","IPL","RCB","Australia"].map((term,i) => <button key={term} className="trend-row" onClick={() => onSearchQuery(term)}><span className="trend-number">0{i+1}</span><span>{term}</span><ArrowRight size={16}/></button>)}</div><div className="search-section"><SectionTitle title="Quick links" action="" onAction={() => {}}/><div className="quicklinks">{["Watch live","Highlights","Trending series"].map((text,i) => <button key={text} onClick={() => onSearchQuery(i===0?"live":i===1?"highlights":"IPL")}>{i===0?<Tv/>:i===1?<Play/>:<Sparkles/>}{text}<ArrowRight size={14}/></button>)}</div></div><div className="search-section"><SectionTitle title="Trending matches" action="" onAction={() => {}}/>{matches.slice(0,3).map((m) => <MatchCard key={m.id} match={m} compact onClick={() => onMatch(m)}/>)}</div></> :
    <><div className="filter-row search-tabs">{tabs.map((x) => <button className={`filter-chip ${tab===x?"selected":""}`} key={x} onClick={() => setTab(x)}>{x}</button>)}</div><span className="eyebrow">{results.length ? "TOP RESULTS" : "NO MATCHES FOUND"}</span>
      {results.length ? <><div className="top-result"><span className="result-type">MATCH</span><MatchCard match={results[0]} compact onClick={() => onMatch(results[0])}/></div><div className="search-results">
        {(tab==="Top" || tab==="Matches") && results.slice(tab==="Top"?1:0).map((m) => <MatchCard key={m.id} match={m} compact onClick={() => onMatch(m)}/>)}
        {(tab==="Top" || tab==="Tours") && <div className="search-group"><h3>Tours & series</h3>{[...new Set(results.map((m)=>m.series))].map((s)=><button className="plain-result" key={s} onClick={()=>onSearchQuery(s)}><span className="result-icon"><Crown/></span><span><b>{s}</b><small>Series · {results.filter((m)=>m.series===s).length} matches</small></span><ArrowRight/></button>)}</div>}
        {(tab==="Top" || tab==="Players") && <div className="search-group"><h3>Players</h3>{players.filter((p)=>`${p.name} ${p.team}`.toLowerCase().includes(query.toLowerCase()) || query.toLowerCase()==="india").slice(0,3).map((p)=><button className="plain-result" key={p.name}><span className="player-avatar">{p.name[0]}</span><span><b>{p.name}</b><small>{p.team} · {p.role}</small></span><ArrowRight/></button>)}</div>}
        {(tab==="Top" || tab==="Videos") && <div className="search-group"><h3>Videos</h3><button className="plain-result" onClick={()=>onMatch(matches[0])}><span className="video-tile"><Play/></span><span><b>India v Australia · Highlights</b><small>Watch moments from the match</small></span><ArrowRight/></button></div>}
      </div></> : <EmptyState title="No results yet" text="Try a team, series, or player name."/>}
      </>}
    <button className={`voice-search ${listening?"listening":""}`} onClick={onVoice}><span><Mic size={18}/></span><div><b>{listening ? "Listening..." : "Search with your voice"}</b><small>{listening ? "Say a team, match, or player" : "Try saying “India live” or “IPL”"}</small></div><AudioLines/></button>
  </div>;
}
function MatchScreen({ match, tab, setTab, position, onHuddle }: { match: Match; tab: string; setTab: (t: string) => void; position: number; onHuddle: () => void }) {
  const [playing, setPlaying] = useState(false);
  const [explainOpen, setExplainOpen] = useState(false);
  const video = useRef<HTMLVideoElement>(null);
  const tabs = ["Live","Scorecard","Squads","Highlights"];
  return <div className="match-page">
    <div className="score-header"><div className="score-teams"><div><TeamBadge code={match.shortCodes[0]}/><b>{match.shortCodes[0]}</b></div><strong>184<span>/4</span></strong></div><div className="score-middle"><span className="live-tag"><i/> LIVE</span><small>27.3 overs</small><span className="required">CRR 6.69</span></div><div className="score-teams"><div><TeamBadge code={match.shortCodes[1]} color="lavender"/><b>{match.shortCodes[1]}</b></div><strong>—</strong></div></div>
    <div className="match-detail">{match.series} <span>·</span> {match.venue}</div>
    <div className="player-wrap"><video ref={video} src={match.video} playsInline preload="metadata" poster="/icon.svg" onPlay={()=>setPlaying(true)} onPause={()=>setPlaying(false)} onError={()=>setPlaying(false)} aria-label={`${match.shortCodes.join(" versus ")} match video`}/>
      <div className="player-overlay"><button onClick={()=>{if(video.current){if(playing)video.current.pause();else void video.current.play().catch(()=>{});}}} aria-label={playing?"Pause video":"Play video"}>{playing?<Pause fill="currentColor"/>:<Play fill="currentColor"/>}</button><span>{match.video?`${match.shortCodes.join(" v ")} · Match video`:"No match video configured"}</span><button aria-label="More video options"><MoreHorizontal/></button></div>
    </div>
    <button className="watch-friends" onClick={onHuddle}><Users/><span><b>Watch with friends</b><small>Sync on your own video stream</small></span><ArrowRight/></button>
    <div className="match-tabs">{tabs.map((t)=><button key={t} className={tab===t?"selected":""} onClick={()=>setTab(t)}>{t}</button>)}</div>
    {tab==="Live" && <><div className="scorecard-box"><div className="scorecard-title"><div><span className="eyebrow">INDIA · INNINGS</span><h2>184/4 <small>(27.3 ov)</small></h2></div><span className="innings-chip">1st INNINGS</span></div><div className="table-head"><span>BATTER</span><span>R</span><span>B</span><span>4s</span><span>6s</span><span>SR</span></div><PlayerRow name="R Sharma" runs="68" balls="51" fours="8" sixes="2" rate="133.3" active/><PlayerRow name="V Kohli" runs="42" balls="38" fours="4" sixes="1" rate="110.5"/><div className="score-extras">Extras <b>11</b><span> · </span>Partnership <b>54 (41)</b></div></div><div className="moment-card"><span className="moment-badge"><Sparkles size={14}/> MOMENT</span><b>Fifty partnership</b><p>India steady the innings with a confident stand.</p><span className="moment-time"><Clock3 size={14}/> {formatTime(position)}</span><button className="explain-chip" onClick={()=>setExplainOpen(true)}><Sparkles size={13}/> Explain this moment</button></div>{explainOpen&&<CatchupModal summary={createSummary(position)} level="Regular" setLevel={()=>{}} close={()=>setExplainOpen(false)}/>}</>}
    {tab==="Scorecard" && <div className="empty-panel"><h3>Match scorecard</h3><p>Sample score data for this match.</p><PlayerRow name="R Sharma" runs="68" balls="51" fours="8" sixes="2" rate="133.3"/><PlayerRow name="V Kohli" runs="42" balls="38" fours="4" sixes="1" rate="110.5"/></div>}
    {tab==="Squads" && <div className="empty-panel"><h3>Playing squads</h3>{players.slice(0,4).map((p)=><div className="squad-player" key={p.name}><span className="player-avatar">{p.name[0]}</span><b>{p.name}</b><small>{p.role}</small></div>)}</div>}
    {tab==="Highlights" && <div className="empty-panel"><h3>Best bits</h3><p>Jump to a moment in the sample timeline.</p>{timeline.slice(0,4).map((e)=><div className="timeline-row" key={e.time}><span>{formatTime(e.time)}</span><b>{e.title}</b><small>{e.detail}</small></div>)}</div>}
  </div>;
}
function PlayerRow({name,runs,balls,fours,sixes,rate,active=false}: {name:string;runs:string;balls:string;fours:string;sixes:string;rate:string;active?:boolean}) { return <div className={`player-row ${active?"on-strike":""}`}><span>{name}{active&&<i/>}</span><b>{runs}</b><span>{balls}</span><span>{fours}</span><span>{sixes}</span><span>{rate}</span></div>; }
function HuddleScreen(props: {
  room: RoomPayload|null; match:Match; name:string; premium:boolean; openProfile:()=>void; roomInput:string; setRoomInput:(s:string)=>void; roomError:string;
  createRoom:()=>void; joinRoom:(s:string)=>void; leaveRoom:()=>void; onMatch:()=>void; videoRef:React.RefObject<HTMLVideoElement>; mediaRef:React.RefObject<HTMLDivElement>;
  playback:PlaybackState; position:number; control:(k:"play"|"pause"|"seek"|"rate",n?:number)=>void; syncText:string; drifts:Record<string,number>; gesture:boolean; setGesture:(v:boolean)=>void;
  chatOpen:boolean; setChatOpen:(v:boolean)=>void; chatText:string; setChatText:(s:string)=>void; sendChat:(e:React.FormEvent)=>void;
  reactions:{id:string;emoji:string}[]; sendReaction:(e:string)=>void; shareRoom:()=>void; catchupOpen:boolean; setCatchupOpen:(v:boolean)=>void;
  level:string;setLevel:(s:string)=>void;summary:ReturnType<typeof createSummary>;callConfigured:boolean;callConnected:boolean;micOn:boolean;cameraOn:boolean;speakerOn:boolean;audioBlocked:boolean;
  enterCall:()=>void;toggleMic:()=>void;toggleCamera:()=>void;toggleSpeaker:()=>void;leaveCall:()=>void;callError:string;
}) {
  const [copied, setCopied] = useState(false);
  const [sampleMissing, setSampleMissing] = useState(false);
  const [duration, setDuration] = useState(0);
  if (!props.room) return <div className="huddle-lobby screen-pad">
    <div className="huddle-hero"><span className="eyebrow">THE HUDDLE</span><h1>Watch together.<br/><em>Feel every ball.</em></h1><p>Your video. Your quality. Tiny sync messages keep everyone on the same moment.</p><HuddleIllustration/></div>
    <div className="lobby-card"><div className="lobby-card-heading"><span className="lobby-icon"><Plus/></span><div><h2>Start a room</h2><p>Invite your crew and call the shots.</p></div></div><button className="primary-btn" onClick={()=>props.premium?props.createRoom():props.openProfile()}>{props.premium?"Create a Huddle":"Enable demo in Profile"} <ArrowRight size={17}/></button><span className="demo-caption"><Crown size={13}/> Premium demo required · No payment</span></div>
    <div className="join-card"><div><h2>Join with a code</h2><p>Got an invite? Enter the 6-letter code.</p></div><div className="join-form"><input value={props.roomInput} onChange={(e)=>props.setRoomInput(e.target.value.toUpperCase().slice(0,6))} placeholder="E.G. 7K2RVP" maxLength={6} aria-label="Room code"/><button onClick={()=>props.joinRoom(props.roomInput)} disabled={props.roomInput.length!==6}><ArrowRight/></button></div>{props.roomError&&<p className="error-text">{props.roomError}</p>}</div>
    <div className="recent-rooms"><SectionTitle title="Good to see you again" action="" onAction={()=>{}}/><div className="recent-room-row"><span className="recent-avatar">🏏</span><span><b>India v Australia</b><small>Sample room · recently watched</small></span><button onClick={props.onMatch}><ArrowRight/></button></div><div className="recent-room-row"><span className="recent-avatar alt">🎙</span><span><b>Friends' watch party</b><small>Enter a room code to rejoin</small></span><ChevronDown/></div></div>
    <div className="sync-explainer"><AudioLines/><div><b>Sync, don't stream.</b><p>Each friend plays the video directly. No screen sharing. No quality loss.</p></div></div>
  </div>;
  const room = props.room;
  const match = props.match;
  const isHost = room.members.find((m)=>m.id===socket.id)?.host ?? false;
  const canControl = isHost || room.everyoneControls;
  const adjust = (val:number) => props.control("seek", val);
  return <div className="room-page">
    <div className="room-topline"><button className="room-back" onClick={props.leaveRoom}><ArrowLeft/></button><div><span className="eyebrow">THE HUDDLE</span><b>{match.shortCodes.join(" v ")}</b></div><button className="room-share" onClick={props.shareRoom}><Share2/> Invite</button></div>
    <div className="room-player-wrap">
      <video ref={props.videoRef} src={match.video} playsInline preload="metadata" onWaiting={()=>{}} onLoadedMetadata={(event)=>setDuration(Number.isFinite(event.currentTarget.duration)?event.currentTarget.duration:0)} onLoadedData={()=>setSampleMissing(false)} onError={()=>{props.setGesture(false);setSampleMissing(true);}} aria-label={`${match.shortCodes.join(" versus ")} match video`}/>
      {(!match.video||sampleMissing)&&<div className="video-placeholder"><b>{sampleMissing?"Match video could not be loaded":"No video attached to this match"}</b><span>{sampleMissing?"Check that the MP4 is present in client/public/media and supported by your browser.":"Choose a match with supplied footage to watch together."}</span></div>}
      <div className="room-reactions">{props.reactions.map((r)=><span key={r.id}>{r.emoji}</span>)}</div>
      {props.gesture && !sampleMissing && <button className="gesture-overlay" onClick={()=>{props.setGesture(false);void props.videoRef.current?.play().catch(()=>{});}}><Play fill="currentColor"/> Tap to join the moment</button>}
      <div className="room-video-caption"><span className={match.status==="live"?"live-tag":"subtle-time"}>{match.status==="live"&&<i/>}{match.status.toUpperCase()}</span><span>{match.score}</span><button onClick={()=>props.setCatchupOpen(true)}><Sparkles size={15}/> Catch up</button></div>
      <div className="room-video-controls"><button disabled={!canControl} onClick={()=>adjust(Math.max(0,props.position-10))} aria-label="Back 10 seconds"><SkipBack/></button><button className="round-play" disabled={!canControl} onClick={()=>props.control(props.playback.playing?"pause":"play")}>{props.playback.playing?<Pause fill="currentColor"/>:<Play fill="currentColor"/>}</button><button disabled={!canControl} onClick={()=>adjust(props.position+10)} aria-label="Forward 10 seconds"><ArrowRight/></button><span>{formatTime(props.position)}</span><input type="range" min="0" max={duration || 420} step="1" value={Math.min(props.position,duration || 420)} disabled={!canControl} onChange={(e)=>adjust(Number(e.target.value))} aria-label="Seek match video"/><button className="rate-control" disabled={!canControl} onClick={()=>props.control("rate",props.playback.playbackRate===1?1.25:props.playback.playbackRate===1.25?1.5:1)} aria-label="Playback speed">{props.playback.playbackRate}×</button></div>
    </div>
    <div className="sync-state-row"><span className={`sync-dot ${props.syncText==="In sync"?"good":props.syncText==="Buffering"?"buffer":""}`}/><b>{props.syncText}</b><small> · Each device plays its own video</small>{isHost&&<button className="control-setting" onClick={()=>socket.emit("room:settings",{code:room.code,everyoneControls:!room.everyoneControls})}><Settings2 size={14}/>{room.everyoneControls?"Everyone":"Host"} controls</button>}<button onClick={()=>props.setCatchupOpen(true)}><CircleHelp size={15}/></button></div>
    <div className="member-strip">{room.members.map((member)=><div className="member" key={member.id}><span className={`member-avatar ${member.host?"host":""}`} style={{background:member.color}}>{member.name[0]?.toUpperCase()}<i className={member.muted?"muted":"speaking"}/></span><span>{member.name}{member.host?" · host":""}</span><small>{member.id===socket.id?"You":props.drifts[member.id]!==undefined?`${props.drifts[member.id]}s drift`:"In sync"}</small></div>)}<button className="add-member" onClick={props.shareRoom}><Plus/></button></div>
    <div className="room-toolbar"><button onClick={()=>props.sendReaction("👏")}>👏</button><button onClick={()=>props.sendReaction("🔥")}>🔥</button><button onClick={()=>props.sendReaction("💚")}>💚</button><button onClick={()=>props.setChatOpen(!props.chatOpen)}><span className="chat-bubble-icon">•••</span> Chat <span className="chat-count">{room.chat.length}</span></button></div>
    <div className="call-panel"><div className="remote-media" ref={props.mediaRef}/>{props.callConfigured ? <><div className="call-meta"><span className={props.callConnected?"call-live-dot":""}/><div><b>{props.callConnected?"Call connected":"Voice & video"}</b><small>{props.callConnected?"Mic and camera start off":"Separate from your match video"}</small></div></div>{props.callConnected ? <div className="call-controls"><button className={props.micOn?"on":""} onClick={props.toggleMic} aria-label={props.micOn?"Mute microphone":"Unmute microphone"}>{props.micOn?<Mic/>:<MicOff/>}</button><button className={props.cameraOn?"on":""} onClick={props.toggleCamera} aria-label={props.cameraOn?"Turn camera off":"Turn camera on"}>{props.cameraOn?<Video/>:<VideoOff/>}</button><button className={props.speakerOn?"on":""} onClick={props.toggleSpeaker} aria-label={props.audioBlocked?"Enable call audio":props.speakerOn?"Turn speaker off":"Turn speaker on"}><Volume2/></button><button className="leave-call" onClick={props.leaveCall} aria-label="Leave call"><X/></button></div>:<button className="call-join" onClick={props.enterCall}><Headphones size={17}/> Join call</button>}</> : <div className="call-meta"><span/><div><b>Calls not configured</b><small>Add LiveKit Cloud keys in .env to enable calls.</small></div><Info size={18}/></div>}{props.callError&&<p className="error-text">{props.callError}</p>}</div>
    <div className="share-card"><div className="share-code"><span className="eyebrow">ROOM CODE</span><b>{room.code}</b><button onClick={()=>{void navigator.clipboard?.writeText(room.code);setCopied(true);setTimeout(()=>setCopied(false),1500);}} aria-label="Copy room code">{copied?<Check/>:<Copy/>}</button></div><div className="real-qr"><QRCodeSVG value={`${location.origin}/r/${room.code}`} size={48} level="M" includeMargin aria-label={`QR code to join room ${room.code}`}/></div><button className="share-button" onClick={props.shareRoom}><Share2 size={16}/> Share invite link <span>/r/{room.code}</span></button></div>
    {props.catchupOpen && <CatchupModal summary={props.summary} level={props.level} setLevel={props.setLevel} close={()=>props.setCatchupOpen(false)}/>}
    {props.chatOpen && <div className="chat-drawer"><div className="chat-header"><div><span className="eyebrow">HUDDLE CHAT</span><b>{room.members.length} in the room</b></div><button onClick={()=>props.setChatOpen(false)} aria-label="Close chat"><X/></button></div><div className="chat-messages">{room.chat.length?room.chat.map((msg)=><div className="chat-message" key={msg.id}><span>{msg.name}</span><p>{msg.text}</p></div>):<div className="chat-empty"><span>💬</span><b>Start the banter</b><small>Messages are just for this room.</small></div>}</div><form className="chat-form" onSubmit={props.sendChat}><input value={props.chatText} onChange={(e)=>props.setChatText(e.target.value)} placeholder="Say something..." aria-label="Chat message" maxLength={240}/><button aria-label="Send message"><Send/></button></form></div>}
  </div>;
}
function HuddleIllustration(){return <div className="hero-illustration" aria-hidden="true"><svg viewBox="0 0 300 180"><circle cx="150" cy="93" r="67" fill="#b9f36b"/><circle cx="150" cy="93" r="48" fill="none" stroke="#16261d" strokeDasharray="3 7" strokeWidth="2"/><path d="M140 112l24-44 25 46m-37-22h29" fill="none" stroke="#14231b" strokeWidth="7" strokeLinecap="round" strokeLinejoin="round"/><circle cx="78" cy="70" r="21" fill="#ffd7b7"/><path d="M48 124q8-30 30-30t31 30" fill="#b1d5ff"/><circle cx="224" cy="109" r="20" fill="#ffd7b7"/><path d="M194 158q7-29 30-29t30 29" fill="#d9b8ff"/><path d="M62 50l-5-8m19 2 4-9M220 84l-4-8" stroke="#d7ff8f" strokeWidth="4" strokeLinecap="round"/></svg></div>}
function CatchupModal({summary,level,setLevel,close}:{summary:ReturnType<typeof createSummary>;level:string;setLevel:(s:string)=>void;close:()=>void}) {
  return <div className="modal-backdrop" role="presentation" onClick={close}><div className="catchup-modal" role="dialog" aria-modal="true" aria-labelledby="catchup-title" onClick={(e)=>e.stopPropagation()}><div className="modal-top"><span className="ai-tag"><Sparkles size={13}/> AI SUMMARY</span><button onClick={close} aria-label="Close summary"><X/></button></div><h2 id="catchup-title">Back in the game.</h2><p className="catchup-sub">A quick read from the match timeline at {formatTime(summary.now)}.</p><div className="level-toggle">{["Newcomer","Regular","Hardcore"].map((x)=><button className={level===x?"selected":""} key={x} onClick={()=>setLevel(x)}>{x}</button>)}</div><div className="summary-card"><span>HOW WE GOT HERE</span><p>{summary.here}</p></div><div className="summary-card live-summary"><span><i/> RIGHT NOW</span><p>{summary.nowText}</p></div><div className="summary-card"><span>WATCH NEXT</span><p>{summary.next}</p></div><button className="primary-btn" onClick={close}>I’m caught up <Check/></button></div></div>;
}
function createSummary(position:number, level="Regular") {
  const now= Math.max(0,Math.floor(position));
  const past=timeline.filter((e)=>e.time<=now);
  const future=timeline.find((e)=>e.time>now);
  const swing=past.slice(-2);
  const facts=[now,...swing.flatMap((e)=>e.facts),...(future?.facts??[])];
  const momentNames=swing.map((e)=>e.title.toLowerCase()).join(" and ");
  const baseHere=swing.length ? level==="Newcomer" ? `Here's the story so far: ${momentNames}.` : level==="Hardcore" ? `Key momentum shifts: ${momentNames}.` : `Big moments so far: ${momentNames}.` : "The innings is getting underway. The opening moments are still unfolding.";
  const here=safeSummary(baseHere, "The innings is getting underway. The opening moments are still unfolding.", facts);
  const current=past.at(-1);
  const baseNow=current?`${current.title}: ${current.detail}`:"The opening phase is underway.";
  const nowText=safeSummary(baseNow,"The match is underway. Follow the live score for the latest.",facts);
  const baseNext=future?`Next up: ${future.title.toLowerCase()} around ${formatTime(future.time)}.`:"Stay with the live action for the next big moment.";
  const next=safeSummary(baseNext,"Stay with the live action for the next big moment.",facts);
  return {now,here,nowText,next};
}
function formatTime(seconds:number){const s=Math.max(0,Math.floor(seconds));return `${Math.floor(s/60)}:${String(s%60).padStart(2,"0")}`;}
function ProfileScreen({name,setName,premium,setPremium,dark,setDark,notify}:{name:string;setName:(s:string)=>void;premium:boolean;setPremium:(v:boolean)=>void;dark:boolean;setDark:(v:boolean)=>void;notify:(s:string)=>void}) {
  return <div className="screen-pad profile-screen"><div className="screen-heading"><span className="eyebrow">YOUR SPACE</span><h1>Profile</h1></div><div className="profile-card"><div className="profile-avatar">{name.slice(0,1).toUpperCase()||"G"}<span/></div><div><h2>{name||"Guest"}</h2><p>Gully regular · since today</p></div><button className="icon-btn" aria-label="Profile settings"><Settings2/></button></div><label className="field-label" htmlFor="display-name">Display name</label><input id="display-name" className="text-field" value={name} maxLength={24} onChange={(e)=>setName(e.target.value.replace(/[<>]/g,""))}/><div className="setting-card"><div className="setting-copy"><span className="setting-icon premium-icon"><Crown/></span><div><b>Premium demo</b><small>Room creation · no payment or billing</small></div></div><button className={`switch ${premium?"enabled":""}`} onClick={()=>setPremium(!premium)} role="switch" aria-checked={premium} aria-label="Toggle Premium demo"><i/></button></div><div className="setting-card"><div className="setting-copy"><span className="setting-icon"><Heart/></span><div><b>Display</b><small>Use a darker match-night palette</small></div></div><button className={`switch ${dark?"enabled":""}`} onClick={()=>setDark(!dark)} role="switch" aria-checked={dark} aria-label="Toggle dark mode"><i/></button></div><div className="privacy-card"><ShieldCheck/><div><b>Your data stays yours.</b><p>Rooms are temporary and stored in memory. No account, payment, or viewing history is sent to a third party. Voice search is processed by your browser.</p></div></div><button className="logout-row" onClick={()=>notify("Gully Live · local demo, no account")}><Info/> About Gully Live <ArrowRight/></button></div>;
}
function EmptyState({title,text}:{title:string;text:string}){return <div className="empty-state"><span><Search/></span><b>{title}</b><p>{text}</p></div>;}
