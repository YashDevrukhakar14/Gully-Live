import { randomUUID } from "node:crypto";
import type { ChatMessage, PlaybackState, RoomMember } from "../../shared/types";
import { generateRoomCode } from "../../shared/sync";
import { snapshot } from "./sync";

export interface Room {
  code: string; members: Map<string, RoomMember>; state: PlaybackState;
  everyoneControls: boolean; chat: ChatMessage[]; touched: number;
}
export class RoomStore {
  private rooms = new Map<string, Room>();
  create(host: RoomMember): Room {
    let code = generateRoomCode();
    while (this.rooms.has(code)) code = generateRoomCode();
    const room: Room = { code, members: new Map([[host.id, { ...host, host: true, muted: true }]]), state: { playing: false, positionAtServerTime: 0, serverTime: Date.now(), playbackRate: 1 }, everyoneControls: false, chat: [], touched: Date.now() };
    this.rooms.set(code, room); return room;
  }
  get(code: string): Room | undefined { return this.rooms.get(code.toUpperCase()); }
  join(code: string, member: RoomMember): Room | undefined {
    const room = this.get(code);
    if (!room || room.members.size >= 8) return undefined;
    room.members.set(member.id, { ...member, host: room.members.size === 0, muted: true }); room.touched = Date.now(); return room;
  }
  remove(code: string, id: string): void {
    const room = this.get(code); if (!room) return;
    const wasHost = room.members.get(id)?.host; room.members.delete(id); room.touched = Date.now();
    if (room.members.size === 0) { this.rooms.delete(room.code); return; }
    if (wasHost) { const next = room.members.values().next().value as RoomMember; next.host = true; }
  }
  canControl(room: Room, id: string): boolean { return room.everyoneControls || room.members.get(id)?.host === true; }
  update(code: string, id: string, update: Partial<PlaybackState>): PlaybackState | undefined {
    const room = this.get(code); if (!room || !this.canControl(room, id)) return undefined;
    room.state = snapshot({ ...room.state, ...update }, Date.now()); room.touched = Date.now(); return room.state;
  }
  message(code: string, name: string, text: string): ChatMessage | undefined {
    const room = this.get(code); if (!room) return undefined;
    const item = { id: randomUUID(), name, text, time: Date.now() }; room.chat.push(item); room.chat = room.chat.slice(-100); return item;
  }
  expire(now = Date.now()): void { for (const [code, room] of this.rooms) if (now - room.touched > 4 * 60 * 60 * 1000) this.rooms.delete(code); }
}
