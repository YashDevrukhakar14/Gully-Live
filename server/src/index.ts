import "dotenv/config";
import express from "express";
import { createServer } from "node:http";
import { Server } from "socket.io";
import { resolve } from "node:path";
import { randomUUID } from "node:crypto";
import { RoomStore } from "./rooms";
import { callsConfigured, createCallToken } from "./livekit";
import { scores } from "./scores";

const app = express(); const httpServer = createServer(app);
const io = new Server(httpServer, { cors: { origin: process.env.CLIENT_ORIGIN?.split(",") ?? "*" } });
const rooms = new RoomStore(); const createHits = new Map<string, number>();
app.use(express.json({ limit: "16kb" }));
app.get("/api/health", (_req, res) => res.json({ ok: true, callsConfigured }));
app.get("/api/scores", scores);
app.post("/api/call-token", async (req, res) => {
  const { room, participant } = req.body ?? {};
  if (!callsConfigured) { res.status(503).json({ error: "Calls are not configured." }); return; }
  if (typeof room !== "string" || !/^[A-HJ-NP-Z2-9]{6}$/.test(room) || typeof participant !== "string" || !participant.trim() || participant.length > 32) { res.status(400).json({ error: "Invalid call details." }); return; }
  try { res.json({ token: await createCallToken(room, participant), url: process.env.LIVEKIT_URL }); }
  catch (error) { console.error("Could not issue call token:", error); res.status(500).json({ error: "Could not start the call." }); }
});
if (process.env.NODE_ENV === "production") {
  const dist = resolve(process.cwd(), "dist");
  app.use(express.static(dist));
  app.get("*", (_req, res) => res.sendFile(resolve(dist, "index.html")));
}
io.on("connection", (socket) => {
  const joined = new Map<string, string>();
  socket.on("room:create", (raw, ack = () => {}) => {
    const ip = socket.handshake.address; const last = createHits.get(ip) ?? 0;
    if (Date.now() - last < 10_000) { ack({ error: "Please wait a moment before creating another room." }); return; }
    createHits.set(ip, Date.now());
    const name = clean(raw?.name, 24) || "Guest";     const room = rooms.create({ id: socket.id, name, color: validColor(raw?.color), host: true });
    joined.set(room.code, socket.id); socket.join(room.code); ack(payload(room));
  });
  socket.on("room:join", (raw, ack = () => {}) => {
    const code = typeof raw?.code === "string" ? raw.code.toUpperCase() : "";
    if (!/^[A-HJ-NP-Z2-9]{6}$/.test(code)) { ack({ error: "Enter a valid 6-character room code." }); return; }
    const room = rooms.join(code, { id: socket.id, name: clean(raw?.name, 24) || "Guest", color: validColor(raw?.color), host: false });
    if (!room) { ack({ error: "Room not found or full." }); return; }
    joined.set(room.code, socket.id); socket.join(room.code); ack(payload(room)); socket.to(code).emit("room:members", [...room.members.values()]);
  });
  socket.on("sync:update", (raw) => {
    const room = rooms.get(String(raw?.code ?? "")); if (!room) return;
    const state = rooms.update(room.code, socket.id, {
      playing: typeof raw.playing === "boolean" ? raw.playing : room.state.playing,
      positionAtServerTime: Number.isFinite(raw.position) ? Math.max(0, raw.position) : room.state.positionAtServerTime,
      playbackRate: Number.isFinite(raw.playbackRate) ? Math.max(0.5, Math.min(2, raw.playbackRate)) : room.state.playbackRate
    });
    if (state) io.to(room.code).emit("sync:state", state);
  });
  socket.on("room:settings", (raw) => { const room = rooms.get(String(raw?.code ?? "")); if (room?.members.get(socket.id)?.host && typeof raw.everyoneControls === "boolean") { room.everyoneControls = raw.everyoneControls; io.to(room.code).emit("room:settings", { everyoneControls: room.everyoneControls }); } });
  socket.on("sync:drift", (raw) => {
    const room = rooms.get(String(raw?.code ?? "")); const member = room?.members.get(socket.id);
    if (room && member && Number.isFinite(raw?.drift)) {
      member.drift = Math.max(-60, Math.min(60, Number(raw.drift)));
      io.to(room.code).emit("room:members", [...room.members.values()]);
    }
  });
  socket.on("call:mute", (raw) => {
    const room = rooms.get(String(raw?.code ?? "")); const member = room?.members.get(socket.id);
    if (room && member && typeof raw?.muted === "boolean") {
      member.muted = raw.muted;
      io.to(room.code).emit("room:members", [...room.members.values()]);
    }
  });
  socket.on("room:leave", (raw) => {
    const code = String(raw?.code ?? "").toUpperCase();
    if (!joined.has(code)) return;
    rooms.remove(code, socket.id); joined.delete(code); socket.leave(code);
    const room = rooms.get(code); if (room) io.to(code).emit("room:members", [...room.members.values()]);
  });
  socket.on("chat:send", (raw) => {
    const room = rooms.get(String(raw?.code ?? "")); const text = clean(raw?.text, 240); const member = room?.members.get(socket.id);
    if (!room || !member || !text || !allowMessage(socket.id)) return;
    const msg = rooms.message(room.code, member.name, text); if (msg) io.to(room.code).emit("chat:message", msg);
  });
  socket.on("reaction:send", (raw) => { const room = rooms.get(String(raw?.code ?? "")); const emoji = typeof raw?.emoji === "string" && /^[\p{Emoji}\uFE0F]{1,8}$/u.test(raw.emoji) ? raw.emoji : ""; if (room && room.members.has(socket.id) && emoji) io.to(room.code).emit("reaction", { emoji, id: randomUUID() }); });
  socket.on("clock:ping", (_raw, ack = () => {}) => ack({ serverTime: Date.now() }));
  socket.on("disconnect", () => { for (const [code, id] of joined) { rooms.remove(code, id); const room = rooms.get(code); if (room) io.to(code).emit("room:members", [...room.members.values()]); } });
});
function payload(room: ReturnType<RoomStore["create"]>) { return { code: room.code, members: [...room.members.values()], state: room.state, chat: room.chat, everyoneControls: room.everyoneControls }; }
function clean(value: unknown, max: number): string { return typeof value === "string" ? value.replace(/[\u0000-\u001f\u007f<>]/g, "").trim().slice(0, max) : ""; }
function validColor(value: unknown): string { return typeof value === "string" && /^#[\da-f]{6}$/i.test(value) ? value : "#b9f36b"; }
const messageTimes = new Map<string, number[]>();
function allowMessage(id: string): boolean { const now = Date.now(); const recent = (messageTimes.get(id) ?? []).filter((t) => now - t < 10_000); if (recent.length >= 6) return false; recent.push(now); messageTimes.set(id, recent); return true; }
setInterval(() => rooms.expire(), 60_000).unref();
const port = Number(process.env.PORT ?? 3000);
httpServer.listen(port, "0.0.0.0", () => console.log(`Gully Live server listening on ${port}`));
