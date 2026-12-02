// Live PR badge. A set is a PR when it beats my best on this exercise: heavier at the same or more reps, or
// more reps at the same weight. Compared with every earlier working set (other sessions, Hevy imports included,
// and the sets already done in this session). No history = no badge (the first time is not a record).
import type { LogMap, LogSet } from "./types";

export interface PriorSet { w: number; reps: number }

const usable = (s: Pick<LogSet, "weight_kg" | "reps">): s is { weight_kg: number; reps: number } =>
  (s.weight_kg ?? 0) > 0 && (s.reps ?? 0) > 0;

/** Done working sets of this exercise in other sessions. */
export function priorSets(logs: LogMap, templateId: string | null, excludeLogId: string): PriorSet[] {
  if (!templateId) return [];
  const out: PriorSet[] = [];
  for (const l of Object.values(logs)) {
    if (l.deleted || l.status !== "done" || l.id === excludeLogId) continue;
    for (const e of l.payload.exercises ?? [])
      if (e.template_id === templateId)
        for (const s of e.sets) if (s.done && s.type !== "warmup" && usable(s)) out.push({ w: s.weight_kg, reps: s.reps });
  }
  return out;
}

export function isPr(set: Pick<LogSet, "weight_kg" | "reps" | "type">, history: PriorSet[], earlier: PriorSet[] = []): boolean {
  if (set.type === "warmup" || !usable(set) || history.length === 0) return false;
  const prior = [...history, ...earlier];
  const w = set.weight_kg, reps = set.reps;
  const atReps = prior.filter((p) => p.reps >= reps);
  const heavier = w > Math.max(...(atReps.length ? atReps : prior).map((p) => p.w));
  const sameW = prior.filter((p) => Math.abs(p.w - w) < 0.01);
  const moreReps = sameW.length > 0 && reps > Math.max(...prior.filter((p) => p.w >= w - 0.01).map((p) => p.reps));
  return heavier || moreReps;
}

/** Earlier done working sets of the same exercise in this session, before set `si`. */
export const earlierSets = (sets: LogSet[], si: number): PriorSet[] =>
  sets.slice(0, si).filter((s) => s.done && s.type !== "warmup" && usable(s)).map((s) => ({ w: s.weight_kg!, reps: s.reps! }));
