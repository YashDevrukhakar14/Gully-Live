import type { Request, Response } from "express";
import sampleMatches from "../../client/public/data/matches.json";
import type { Match, MatchStatus } from "../../shared/types";

interface ProviderInnings { r?: number; w?: number; o?: number; inning?: string }
interface ProviderMatch {
  id?: string;
  name?: string;
  matchType?: string;
  status?: string;
  venue?: string;
  date?: string;
  dateTimeGMT?: string;
  teams?: string[];
  score?: ProviderInnings[] | ProviderInnings;
}
interface ProviderResponse { status?: string; reason?: string; data?: ProviderMatch[] }

let cached: { until: number; data: { source: "provider" | "sample"; matches: Match[] } } | undefined;

export async function scores(_req: Request, res: Response): Promise<void> {
  if (cached && cached.until > Date.now()) { res.json(cached.data); return; }
  const fallback = { source: "sample" as const, matches: sampleMatches as Match[] };
  const key = process.env.CRICKETDATA_API_KEY;
  if (!key) {
    cached = { until: Date.now() + 60_000, data: fallback };
    res.json(cached.data);
    return;
  }

  try {
    const url = new URL(process.env.CRICKETDATA_URL ?? "https://api.cricapi.com/v1/currentMatches");
    url.searchParams.set("apikey", key);
    url.searchParams.set("offset", "0");
    const response = await fetch(url, { signal: AbortSignal.timeout(5000) });
    if (!response.ok) throw new Error(`Score provider returned HTTP ${response.status}`);
    const payload = await response.json() as ProviderResponse;
    if (payload.status !== "success" || !Array.isArray(payload.data)) {
      throw new Error(payload.reason ?? "Score provider returned an unsuccessful response");
    }
    cached = { until: Date.now() + 60_000, data: { source: "provider", matches: adaptProviderMatches(payload.data) } };
  } catch (error) {
    console.warn("Live scores unavailable; using local sample data.", error instanceof Error ? error.message : error);
    cached = { until: Date.now() + 60_000, data: fallback };
  }
  res.json(cached.data);
}

export function adaptProviderMatches(items: ProviderMatch[]): Match[] {
  return items.map((item, index) => {
    const suppliedTeams = (item.teams ?? []).filter((team) => typeof team === "string" && team.trim());
    const namedTeams = item.name?.split(/\s+vs\.?\s+/i).map((team) => team.split(",")[0].trim()) ?? [];
    const teams: [string, string] = [
      suppliedTeams[0] ?? namedTeams[0] ?? "Team 1",
      suppliedTeams[1] ?? namedTeams[1] ?? "Team 2"
    ];
    const innings = Array.isArray(item.score) ? item.score : item.score ? [item.score] : [];
    const score = innings.length
      ? innings.map((entry) => `${entry.inning ? `${entry.inning}: ` : ""}${entry.r ?? 0}/${entry.w ?? 0}${entry.o === undefined ? "" : ` (${entry.o} ov)`}`).join(" · ")
      : item.status?.trim() || "Score updating";
    const statusText = item.status?.toLowerCase() ?? "";
    const status: MatchStatus = /not started|scheduled|upcoming|will start/.test(statusText)
      ? "upcoming"
      : /won|lost|draw|no result|abandon|completed|ended/.test(statusText)
        ? "completed"
        : "live";
    const id = item.id?.trim() || `provider-${index}`;
    return {
      id,
      teams,
      shortCodes: [shortCode(teams[0]), shortCode(teams[1])],
      series: item.matchType?.trim().toUpperCase() || "Cricket",
      venue: item.venue?.trim() || "Venue unavailable",
      status,
      score,
      startTime: item.dateTimeGMT ?? item.date
    };
  });
}

function shortCode(team: string): string {
  const words = team.replace(/[^a-z\d ]/gi, " ").trim().split(/\s+/).filter(Boolean);
  return (words.length > 1 ? words.map((word) => word[0]).join("") : words[0]?.slice(0, 3) || "TBD").toUpperCase().slice(0, 4);
}
