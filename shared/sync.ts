import type { PlaybackState } from "./types";

export function estimateClockOffset(samples: number[]): number {
  if (!samples.length) return 0;
  const sorted = [...samples].sort((a, b) => a - b);
  const mid = Math.floor(sorted.length / 2);
  return sorted.length % 2 ? sorted[mid] : (sorted[mid - 1] + sorted[mid]) / 2;
}

export function expectedPosition(state: PlaybackState, estimatedServerNow: number): number {
  return Math.max(0, state.positionAtServerTime + (state.playing ? (estimatedServerNow - state.serverTime) / 1000 * state.playbackRate : 0));
}

export type DriftDecision = { kind: "seek"; position: number } | { kind: "rate"; playbackRate: number } | { kind: "none" };
export function correctionForDrift(driftSeconds: number, targetPosition: number): DriftDecision {
  const absolute = Math.abs(driftSeconds);
  if (absolute > 1) return { kind: "seek", position: targetPosition };
  if (absolute >= 0.15) return { kind: "rate", playbackRate: driftSeconds > 0 ? 0.95 : 1.05 };
  return { kind: "none" };
}

const CODE_ALPHABET = "ABCDEFGHJKLMNPQRSTUVWXYZ23456789";
export function generateRoomCode(random: () => number = Math.random): string {
  return Array.from({ length: 6 }, () => CODE_ALPHABET[Math.floor(random() * CODE_ALPHABET.length)]).join("");
}
