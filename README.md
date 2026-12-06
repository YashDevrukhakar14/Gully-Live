# Gully Live

A mobile-first sports companion prototype built around **The Huddle**: every friend plays the same match video directly on their own device, while small Socket.IO messages synchronize playback. Voice and video calls, when configured, use a separate LiveKit connection. There is no screen sharing or video re-encoding.

All match and scorecard data in this project is illustrative sample data. Add only footage you own or are licensed to use.

## Requirements and setup

- Node.js 20+ and npm
- Copy `.env.example` to `.env` only if you want to configure optional providers/calls.
- The supplied MI–RCB fixture uses `client/public/media/IPL 2026 M20 MI vs RCB - Match H.mp4`. For another file, update that fixture's `video` path in `client/public/data/matches.json`. Use only footage you own or are licensed to use.

From the project root:

```sh
npm install
npm run dev
```

The client runs at `http://localhost:5173` and the API/socket server at port `3000`. To use the one-port production server:

```sh
npm run start:prod
```

Then open `http://localhost:3000`. The Express server serves the Vite build, API, and Socket.IO endpoint from the same port.

`start-gully.bat` is a Windows launcher: it installs dependencies if needed and starts the development app. It does not configure provider keys or install Node.js.

## Deploy on Render

This app requires a long-running Node web service for Socket.IO rooms; do not deploy it to a static-only host or short-lived function platform. The included [`render.yaml`](./render.yaml) is a single-instance Render Web Service blueprint with the production build, health check, and optional provider secrets.

1. Before uploading the repository, exclude `node_modules`, `.env`, and all MP4s. The supplied 554 MB local video is ignored for future Git additions, but it is already present in this checkout's Git history. **Do not push this history as-is**: create a clean repository/export without the video or deliberately remove the large blob from history before publishing. Keep the local MP4; configure a small licensed video in external object storage/CDN and point the relevant `video` field in `client/public/data/matches.json` at its HTTPS URL, or add an optimized clip to a clean repository.
2. Push the cleaned project to a GitHub repository, create a Render **Web Service** from it (or use Render Blueprint and `render.yaml`), and use build command `npm install && npm run build` and start command `npm run start:prod`.
3. Configure `LIVEKIT_URL`, `LIVEKIT_API_KEY`, and `LIVEKIT_API_SECRET` in Render's environment settings. Add `CRICKETDATA_API_KEY` only when using live provider scores. Do not commit credentials.
4. Open the Render HTTPS URL. The app displays **Waking up the server...** while the API is starting and retries its health check. HTTPS allows browser camera/microphone permissions when LiveKit is configured.
5. Keep exactly one instance: Huddle room state is in memory and will not be shared between instances or survive a service restart. Test a Huddle session longer than ten minutes to verify WebSocket stability on the selected Render plan.

Free-tier sleep, startup delay, service limits, and pricing can change; confirm Render's current [Web Services](https://render.com/docs/web-services) and [WebSocket](https://render.com/docs/websocket) documentation. The sample media is 554 MB and must not be sent to GitHub; compress it or host it externally before deployment.

## Try a Huddle on your laptop

1. Run `npm run dev`, open `http://localhost:5173` in two browser tabs, and turn on **Premium demo** in Profile in the first tab. This is a local demo toggle only; it does not charge or process a payment.
2. In the first tab, go to **The Huddle** and create a room. In the second tab, join with the displayed six-character code.
3. If the configured match video is present, start playback and try pause/seek. The room host controls playback by default. Share, chat and emoji reactions are available in the room.

## Phone and remote testing

1. For a phone on the same Wi-Fi, run `npm run start:prod` and open `http://<laptop-ip>:3000`. Find the laptop's LAN address using `ipconfig` on Windows. **Camera and microphone will not work over plain HTTP on a LAN IP**: mobile browsers require a secure context for those permissions. Playback rooms and sync do not require the camera or microphone.
2. For HTTPS and friends on mobile data, expose the single production port with `cloudflared tunnel --url http://localhost:3000` (or use ngrok) and open the resulting HTTPS URL on the phone. Keep the laptop on: the app and video are served through its tunnel.
3. Calls through a tunnel require a reachable LiveKit server. Use LiveKit Cloud credentials in `.env`; self-hosting LiveKit only behind this web tunnel will not carry WebRTC media. Allow the browser to request mic/camera only after tapping the call controls.

## Optional configuration

See `.env.example`. The LiveKit call dock is hidden behind a “Calls not configured” note when any required LiveKit setting is missing. Microphone and camera are off until a participant enables them.

Optional scores use a server-side adapter in `server/src/scores.ts`. It follows Cricket Data's documented `v1/currentMatches?apikey=...&offset=0` endpoint and `status`/`data` response format. Set `CRICKETDATA_API_KEY` and, if needed, `CRICKETDATA_URL`; the API key is never sent to the browser. Check the [provider documentation](https://cricketdata.org/how-to-use-cricket-data-api.aspx) for plan-specific quotas and current fields. Responses are cached for at least 60 seconds; unsuccessful/unconfigured requests return the app's sample fallback.

The default timeline is clearly synthetic and matched to the sample video. Generate another plausible timeline based on a duration in seconds:

```sh
npm run generate:timeline -- 900
```

Optionally pass an output path after the duration. Replace the generated events with your own annotations for a real match. Catch-up text is composed locally from timeline facts and checked by `shared/validate.ts`; no AI key is required. `ANTHROPIC_API_KEY` is documented for future optional rewriting but is not currently used.

## Tests and checks

```sh
npm test
npm run build
npm run simulate
```

The simulation starts the actual Socket.IO server, connects three clients, creates and joins a room, sends a host sync update, and verifies all clients receive and converge on the authoritative position. Room membership and playback state live in server memory only; there are no accounts or database.

## Compressing a sample video

With ffmpeg installed, run:

```sh
ffmpeg -i "client/public/media/IPL 2026 M20 MI vs RCB - Match H.mp4" -vf "scale=-2:720" -c:v libx264 -preset medium -crf 23 -c:a aac -b:a 128k -movflags +faststart "client/public/media/IPL 2026 M20 MI vs RCB - Match H-720p.mp4"
```

This writes a separate compressed file; update the match's `video` path in `client/public/data/matches.json` to use it. The Express static server supports HTTP byte-range requests by default, which allows the browser to seek in the MP4.

## Optional later: package as an app

Capacitor can wrap the built frontend for your own Android package later. Serve the production app from a reachable HTTPS origin (or configure Capacitor's local asset build), add Android with `npx cap add android`, sync with `npx cap sync`, and open the project with `npx cap open android`. This repository does not run Capacitor or generate an APK.
