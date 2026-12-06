import type { Match } from "./types";

export const aliases: Record<string, string[]> = {
  "india": ["ind", "men in blue", "bharat"],
  "australia": ["aus", "aussies"],
  "ipl": ["indian premier league", "premier league"],
  "rcb": ["royal challengers bengaluru", "royal challengers bangalore"],
  "mi": ["mumbai indians"]
};
export function searchMatches(query: string, matches: Match[]): Match[] {
  const q = query.trim().toLowerCase();
  if (!q) return [];
  const aliasGroup = Object.entries(aliases).find(([key, values]) => key === q || values.some((value) => value === q));
  const expanded = [q, ...(aliasGroup ? [aliasGroup[0], ...aliasGroup[1]] : aliases[q] ?? [])];
  return matches.map((match, index) => {
    const fields = [match.series, ...match.teams, ...match.shortCodes, match.venue].map((x) => x.toLowerCase());
    const score = Math.max(...expanded.map((term) => fields.reduce((n, field) => n + (field === term ? 4 : field.includes(term) ? 2 : 0), 0)));
    return { match, score, index };
  }).filter((x) => x.score > 0).sort((a, b) => b.score - a.score || a.index - b.index).map((x) => x.match);
}
