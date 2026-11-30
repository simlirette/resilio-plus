// What the in-workout log shows: which exercise is current, one-line summaries, progress.
// Read-only views over a log; nothing here edits it.
import { fmtS, roundKg } from "./dates";
import { exerciseBlocks } from "./logs";
import { exerciseTarget } from "./plan";
import type { HyroxItem, LogExercise, LogSet, SessionLog } from "./types";

export const exerciseDone = (e: LogExercise): boolean => e.sets.length > 0 && e.sets.every((s) => s.done);

export const firstOpenSet = (e: LogExercise): number => e.sets.findIndex((s) => !s.done);

/** Current = the first exercise, in block order (Warm-up → Workout → Cool-down), with an unfinished set. */
export function currentExercise(log: SessionLog): number | null {
  for (const b of exerciseBlocks(log))
    for (const { e, ei } of b.items) if (firstOpenSet(e) >= 0) return ei;
  return null;
}

const kgText = (v: number | null) => String(roundKg(v));

/** Folded done exercise: "25 kg × 8, 8", "20×8, 22.5×6", "BW × 10, 9", "4:00". Warm-ups left out. */
export function doneSummary(e: LogExercise): string {
  const done = e.sets.filter((s) => s.done);
  const work = done.some((s) => s.type !== "warmup") ? done.filter((s) => s.type !== "warmup") : done;
  if (!work.length) return "";
  if (work.every((s) => !s.reps && s.duration_seconds)) return work.map((s) => fmtS(s.duration_seconds)).join(", ");
  const reps = (s: LogSet) => String(s.reps ?? "–");
  const kgs = new Set(work.map((s) => (s.weight_kg == null ? null : roundKg(s.weight_kg))));
  if (kgs.size === 1) {
    const [kg] = [...kgs];
    return `${kg == null ? "BW" : `${kg} kg`} × ${work.map(reps).join(", ")}`;
  }
  return work.map((s) => `${s.weight_kg == null ? "BW" : kgText(s.weight_kg)}×${reps(s)}`).join(", ");
}

/** Folded upcoming exercise: the coach's target, else the set count. */
export function upcomingText(e: LogExercise): string {
  return exerciseTarget(e.target) || `${e.sets.length} set${e.sets.length === 1 ? "" : "s"}`;
}

export function sectionProgress(items: { e: LogExercise }[]): { done: number; total: number } {
  return { done: items.filter(({ e }) => exerciseDone(e)).length, total: items.length };
}

/** Whole log, for the slim bar under the top bar: sets (or HYROX parts) done / total. */
export function logProgress(log: SessionLog): { done: number; total: number } {
  const units: { done: boolean }[] = log.payload.items ?? (log.payload.exercises ?? []).flatMap((e) => e.sets);
  return { done: units.filter((u) => u.done).length, total: units.length };
}

// ---- HYROX: rounds are the sections, stations / runs the exercises ----

export interface RoundBlock { round: number; items: { x: HyroxItem; i: number }[] }

export function roundBlocks(log: SessionLog): RoundBlock[] {
  const out: RoundBlock[] = [];
  (log.payload.items ?? []).forEach((x, i) => {
    const b = out.find((r) => r.round === x.round) ?? (out.push({ round: x.round, items: [] }), out[out.length - 1]);
    b.items.push({ x, i });
  });
  return out;
}

export function currentItem(log: SessionLog): number | null {
  const i = (log.payload.items ?? []).findIndex((x) => !x.done);
  return i < 0 ? null : i;
}

/** Folded done station: "50 m @ 24 kg · 0:42". */
export function itemSummary(x: HyroxItem): string {
  const p: string[] = [];
  if (x.distance_meters != null) p.push(`${x.distance_meters} m`);
  if (x.reps != null) p.push(`${x.reps} reps`);
  if (x.weight_kg != null) p.push(`@ ${kgText(x.weight_kg)} kg`);
  const a = p.join(" ");
  return [a, x.duration_seconds ? fmtS(x.duration_seconds) : ""].filter(Boolean).join(" · ");
}
