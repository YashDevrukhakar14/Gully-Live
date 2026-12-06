export type MatchStatus = "live" | "upcoming" | "completed";
export interface Match {
  id: string; teams: [string, string]; shortCodes: [string, string]; series: string;
  venue: string; status: MatchStatus; score: string; startTime?: string; video?: string;
}
export interface TimelineEvent {
  time: number; type: "score" | "wicket" | "boundary" | "milestone" | "probability";
  title: string; detail: string; facts: number[];
}
export interface PlaybackState {
  playing: boolean; positionAtServerTime: number; serverTime: number; playbackRate: number;
}
export interface RoomMember { id: string; name: string; color: string; host: boolean; drift?: number; muted?: boolean }
export interface ChatMessage { id: string; name: string; text: string; time: number }
