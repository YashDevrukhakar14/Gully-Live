import { describe, expect, it } from "vitest";
import { correctionForDrift, estimateClockOffset, expectedPosition, generateRoomCode } from "../shared/sync";
import { searchMatches } from "../shared/search";
import { safeSummary, validateNumbers } from "../shared/validate";
import { RoomStore } from "../server/src/rooms";
import { adaptProviderMatches } from "../server/src/scores";
import matchesSeed from "../client/public/data/matches.json";
import type { Match } from "../shared/types";
const matches = matchesSeed as Match[];

describe("shared sync math", () => {
  it("uses the median clock offset, including an even sample set", () => {
    expect(estimateClockOffset([30, 10, 20, 100, 40])).toBe(30);
    expect(estimateClockOffset([1, 3])).toBe(2);
  });
  it("projects playing state forward but keeps paused state fixed", () => {
    expect(expectedPosition({ playing: true, positionAtServerTime: 12, serverTime: 1000, playbackRate: 2 }, 3000)).toBe(16);
    expect(expectedPosition({ playing: false, positionAtServerTime: 12, serverTime: 1000, playbackRate: 1 }, 9000)).toBe(12);
  });
  it("selects hard seek, gentle rate correction, or no correction", () => {
    expect(correctionForDrift(1.01, 20)).toEqual({ kind: "seek", position: 20 });
    expect(correctionForDrift(.3, 20)).toEqual({ kind: "rate", playbackRate: .95 });
    expect(correctionForDrift(-.3, 20)).toEqual({ kind: "rate", playbackRate: 1.05 });
    expect(correctionForDrift(.1, 20)).toEqual({ kind: "none" });
  });
  it("generates six-character unambiguous room codes and avoids collisions", () => {
    const code = generateRoomCode(() => 0);
    expect(code).toHaveLength(6);
    expect(code).not.toMatch(/[01IO]/);
    const store = new RoomStore(); const first = store.create({ id: "host", name: "Host", color: "green", host: true });
    expect(first.code).toHaveLength(6);
    expect(store.get(first.code)).toBe(first);
    expect(store.join(first.code, { id: "guest", name: "Guest", color: "blue", host: false })).toBeDefined();
    expect(store.canControl(first, "host")).toBe(true);
    expect(store.canControl(first, "guest")).toBe(false);
    store.remove(first.code, "host");
    expect(first.members.get("guest")?.host).toBe(true);
  });
});
describe("search and generated text", () => {
  it("expands aliases and ranks exact short-code matches above partial matches", () => {
    const found = searchMatches("rcb", matches);
    expect(found[0].id).toBe("m2");
    expect(searchMatches("ind", matches).length).toBeGreaterThan(0);
    expect(searchMatches("bharat", matches).length).toBeGreaterThan(0);
  });
  it("rejects invented numbers and uses the supplied safe template", () => {
    expect(validateNumbers("India have 64% chance.", [64])).toBe(true);
    expect(validateNumbers("India have 70% chance.", [64])).toBe(false);
    expect(safeSummary("India have 70% chance.", "Follow the live score.", [64])).toBe("Follow the live score.");
  });
});
describe("Cricket Data score adapter", () => {
  it("maps provider names, scores, timestamps, and match status to app matches", () => {
    const [completed, upcoming] = adaptProviderMatches([
      {
        id: "provider-1",
        name: "India vs Australia, 1st ODI",
        teams: ["India", "Australia"],
        matchType: "odi",
        status: "India won by 5 wickets",
        venue: "Mumbai",
        dateTimeGMT: "2025-01-01T10:00:00Z",
        score: [{ r: 120, w: 3, o: 14.2, inning: "Australia" }]
      },
      { name: "England vs Pakistan, 2nd T20", status: "Match not started" }
    ]);

    expect(completed).toMatchObject({
      id: "provider-1",
      teams: ["India", "Australia"],
      shortCodes: ["IND", "AUS"],
      series: "ODI",
      venue: "Mumbai",
      status: "completed",
      score: "Australia: 120/3 (14.2 ov)",
      startTime: "2025-01-01T10:00:00Z"
    });
    expect(upcoming).toMatchObject({
      teams: ["England", "Pakistan"],
      status: "upcoming"
    });
  });
});
