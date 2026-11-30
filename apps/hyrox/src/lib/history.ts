// "Last time" numbers and the History list. Hevy imports and app logs are treated the same.
import { fmtS, roundKg, shortDate } from "./dates";
import type { LastEntry, LastIndex, LogMap, LogSet, SessionLog } from "./types";

const newestFirst = (a: SessionLog, b: SessionLog) =>
  (b.date + (b.started_at ?? "")).localeCompare(a.date + (a.started_at ?? ""));

const working = (sets: LogSet[]) => sets.filter((s) => s.done && s.type !== "warmup");

/** Newest done working sets per exercise template. `excludeId` = the log being edited. */
export function buildLastIndex(logs: LogMap, excludeId?: string): LastIndex {
  const idx: LastIndex = {};
  const done = Object.values(logs)
    .filter((l) => !l.deleted && l.status === "done" && l.kind === "strength" && l.id !== excludeId && l.payload.exercises)
    .sort(newestFirst);
  for (const l of done)
    for (const e of l.payload.exercises!) {
      if (!e.template_id || idx[e.template_id]) continue;
      const w = working(e.sets);
      if (w.length) idx[e.template_id] = { date: l.date, title: e.title, sets: w };
    }
  return idx;
}

const setText = (x: LogSet) =>
  x.duration_seconds && !x.reps ? fmtS(x.duration_seconds) : `${x.weight_kg != null ? `${roundKg(x.weight_kg)}×` : ""}${x.reps ?? ""}`;

export function lastText(e: LastEntry | undefined): string {
  if (!e) return "No history";
  return `Last (${shortDate(e.date)}): ${e.sets.map(setText).join(", ")}`;
}

export function exerciseTitles(idx: LastIndex): string[] {
  return [...new Set(Object.values(idx).map((e) => e.title))].sort((a, b) => a.localeCompare(b));
}

export function historyList(logs: LogMap): SessionLog[] {
  return Object.values(logs).filter((l) => !l.deleted).sort(newestFirst);
}

export function logSummary(l: SessionLog): string {
  if (l.status === "missed") return "";
  if (l.payload.exercises) {
    const w = l.payload.exercises.flatMap((e) => working(e.sets));
    const kg = Math.round(w.reduce((a, x) => a + (x.weight_kg ?? 0) * (x.reps ?? 0), 0));
    return `${w.length} set${w.length === 1 ? "" : "s"}${kg ? ` · ${kg} kg moved` : ""}`;
  }
  if (l.payload.items) return `${l.payload.items.filter((x) => x.done).length}/${l.payload.items.length} stations`;
  const p = [l.payload.distance_km != null ? `${l.payload.distance_km} km` : "", l.payload.duration_seconds ? fmtS(l.payload.duration_seconds) : ""];
  return p.filter(Boolean).join(" · ");
}
