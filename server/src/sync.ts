import type { PlaybackState } from "../../shared/types";
import { expectedPosition } from "../../shared/sync";

export function snapshot(state: PlaybackState, now = Date.now()): PlaybackState {
  return { ...state, positionAtServerTime: expectedPosition(state, now), serverTime: now };
}
