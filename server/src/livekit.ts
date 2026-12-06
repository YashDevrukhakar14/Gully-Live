import { AccessToken } from "livekit-server-sdk";

export const callsConfigured = Boolean(process.env.LIVEKIT_URL && process.env.LIVEKIT_API_KEY && process.env.LIVEKIT_API_SECRET);
export async function createCallToken(room: string, participant: string): Promise<string> {
  if (!callsConfigured) throw new Error("Calls are not configured");
  const token = new AccessToken(process.env.LIVEKIT_API_KEY!, process.env.LIVEKIT_API_SECRET!, { identity: participant, ttl: "15m" });
  token.addGrant({ roomJoin: true, room, canPublish: true, canSubscribe: true });
  return token.toJwt();
}
