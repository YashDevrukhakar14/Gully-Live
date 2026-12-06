import { spawn, type ChildProcess } from "node:child_process";
import { createServer } from "node:net";
import { setTimeout as delay } from "node:timers/promises";
import { io, type Socket } from "socket.io-client";
import { expectedPosition } from "../shared/sync";
import type { PlaybackState, RoomMember } from "../shared/types";

type RoomPayload = { code: string; members: RoomMember[]; state: PlaybackState };
const reservation = createServer();
await new Promise<void>((resolve, reject) => {
  reservation.once("error", reject);
  reservation.listen(0, "127.0.0.1", resolve);
});
const address = reservation.address();
if (!address || typeof address === "string") throw new Error("Could not reserve a local port");
const port = address.port;
await new Promise<void>((resolve, reject) => reservation.close((error) => error ? reject(error) : resolve()));

let server: ChildProcess | undefined;
const clients: Socket[] = [];
let serverOutput = "";
try {
  server = spawn(process.execPath, ["--import", "tsx", "server/src/index.ts"], {
    cwd: process.cwd(), env: { ...process.env, PORT: String(port), NODE_ENV: "test" }, stdio: ["ignore", "pipe", "pipe"]
  });
  server.stdout?.on("data", (chunk: Buffer) => { serverOutput = `${serverOutput}${chunk.toString()}`.slice(-4000); });
  server.stderr?.on("data", (chunk: Buffer) => { serverOutput = `${serverOutput}${chunk.toString()}`.slice(-4000); });
  let ready = false;
  for (let attempt = 0; attempt < 40; attempt++) {
    if (server.exitCode !== null) throw new Error(`Room server exited early:\n${serverOutput}`);
    try { if ((await fetch(`http://127.0.0.1:${port}/api/health`)).ok) { ready = true; break; } }
    catch { await delay(250); }
  }
  if (!ready) throw new Error(`Room server did not start:\n${serverOutput}`);

  const connectClient = async (): Promise<Socket> => {
    const client = io(`http://127.0.0.1:${port}`, { transports: ["websocket"], reconnection: false, timeout: 5000 });
    clients.push(client);
    await new Promise<void>((resolve, reject) => {
      client.once("connect", resolve);
      client.once("connect_error", reject);
    });
    return client;
  };
  const host = await connectClient();
  const guestA = await connectClient();
  const guestB = await connectClient();
  const create = await new Promise<RoomPayload>((resolve, reject) => {
    host.emit("room:create", { name: "One", color: "lime" }, (result: RoomPayload | { error: string }) => "error" in result ? reject(new Error(result.error)) : resolve(result));
  });
  for (const [client, name] of [[guestA, "Two"], [guestB, "Three"]] as const) {
    await new Promise<void>((resolve, reject) => {
      client.emit("room:join", { code: create.code, name, color: "blue" }, (result: RoomPayload | { error: string }) => "error" in result ? reject(new Error(result.error)) : resolve());
    });
  }

  const snapshots: Array<PlaybackState | undefined> = [undefined, undefined, undefined];
  [host, guestA, guestB].forEach((client, index) => client.on("sync:state", (state: PlaybackState) => { snapshots[index] = state; }));
  host.emit("sync:update", { code: create.code, playing: true, position: 75, playbackRate: 1 });
  for (let attempt = 0; attempt < 40 && snapshots.some((state) => !state); attempt++) await delay(50);
  if (snapshots.some((state) => !state)) throw new Error("Not all three sockets received the authoritative sync state");

  const now = Date.now();
  const positions = snapshots.map((state) => expectedPosition(state!, now));
  const spread = Math.max(...positions) - Math.min(...positions);
  if (spread > 0.15) throw new Error(`Clients diverged by ${spread.toFixed(3)}s`);
  console.log(`3 Socket.IO clients joined ${create.code} and converged at ${positions[0].toFixed(2)}s (spread ${spread.toFixed(3)}s)`);
} finally {
  clients.forEach((client) => client.disconnect());
  if (server && server.exitCode === null) {
    server.kill();
    await new Promise<void>((resolve) => server?.once("exit", () => resolve()));
  }
}
