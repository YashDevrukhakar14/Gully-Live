import { writeFile } from "node:fs/promises";
import { resolve } from "node:path";
import type { TimelineEvent } from "../shared/types";

const duration = Math.max(30, Number(process.argv[2] ?? 420));
const outPath = resolve(process.argv[3] ?? "client/public/data/timeline.json");
const templates: Array<Pick<TimelineEvent, "type" | "title" | "detail" | "facts">> = [
  { type: "score", title: "A steady start", detail: "The opening stand gets the board moving.", facts: [0] },
  { type: "boundary", title: "Into the gap!", detail: "A crisp shot races away for four.", facts: [4] },
  { type: "wicket", title: "A breakthrough", detail: "A sharp moment changes the partnership.", facts: [1] },
  { type: "milestone", title: "A useful stand", detail: "The pair bring up a valuable partnership.", facts: [50] },
  { type: "probability", title: "Momentum swings", detail: "The win chance shifts to 64%.", facts: [64] }
];
const events: TimelineEvent[] = templates.map((event, index) => {
  const time = Math.round(duration * (index + 1) / (templates.length + 1));
  return { ...event, time, facts: [...event.facts, time] };
});
await writeFile(outPath, `${JSON.stringify(events, null, 2)}\n`, "utf8");
console.log(`Wrote ${events.length} synthetic events for ${duration}s to ${outPath}`);
