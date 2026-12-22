// What the workout screen shows: one-line texts, the current exercise / station, progress, the
// "next" label of the rest bar and the "where" of the live bar. Pure; reads logs, never edits them.
import { fmtS, roundKg, shortDate } from "./dates";
import { blocksOf } from "./blocks";
import { exerciseBlocks, isBand } from "./logs";
import type { HyroxItem, LastEntry, LogExercise, LogSet, SessionLog } from "./types";

const kg = (v: number | null | undefined) => String(roundKg(v));
const isWarm = (s: LogSet) => s.type === "warmup";
const timedOnly = (s: Pick<LogSet, "duration_seconds" | "reps">) => !!s.duration_seconds && !s.reps;

// ---- lifting: text ----

/** Hevy titles carry the equipment in brackets: "Bulgarian Split Squat (Dumbbell)" → name + "(Dumbbell)". */
export function splitTitle(title: string): { name: string; equip: string | null } {
  const m = /^(.*\S)\s*(\([^()]+\))\s*$/.exec(title);
  return m ? { name: m[1], equip: m[2] } : { name: title, equip: null };
}

/** "W" for warm-up sets, then 1, 2, … for working sets. */
export function setLabel(e: LogExercise, si: number): string {
  if (isWarm(e.sets[si])) return "W";
  return String(e.sets.slice(0, si + 1).filter((s) => !isWarm(s)).length);
}

/** Planned work, one line: "2 × 8–10 @ 23 kg", "2 × 5–6 · BW", "4:00", "1 × 15" (band). */
/** A session planned ahead: "2 × 10 @ 24 kg", "2 × 1:00", "2 sets", from the first set's typed target, else its placeholder. */
export function planTarget(e: LogExercise): string {
  const s = e.sets[0];
  const n = e.sets.length;
  const reps = s ? s.reps ?? s.ph?.reps ?? null : null, w = s ? s.weight_kg ?? s.ph?.weight_kg ?? null : null;
  const sec = s ? s.duration_seconds ?? s.ph?.duration_seconds ?? null : null;
  if (sec) return `${n} × ${fmtS(sec)}`;
  return reps ? `${n} × ${reps}${w ? ` @ ${kg(w)} kg` : ""}` : `${n} set${n === 1 ? "" : "s"}`;
}

/** A station or block exercise: "6 kg · 100 reps", "1000 m", "0:20 · each side", "12 cal", "max reps · RPE 9".
 *  Typed values first, else the placeholders. The note shows for block items (they have a unit). */
export function itemPlanTarget(x: HyroxItem): string {
  const w = x.weight_kg ?? x.ph.weight_kg, m = x.distance_meters ?? x.ph.distance_meters, r = x.reps ?? x.ph.reps;
  const sec = x.duration_seconds ?? x.ph.duration_seconds ?? null, cal = x.calories ?? x.ph.calories ?? null;
  const amount = x.unit === "seconds" ? (sec ? fmtS(sec) : "") : x.unit === "calories" ? (cal ? `${cal} cal` : "")
    : x.unit === "max" ? "max reps" : x.unit === "distance" ? (m ? `${m} m` : "") : x.unit === "reps" ? (r ? `${r} reps` : "")
    : [m ? `${m} m` : "", r ? `${r} reps` : ""].filter(Boolean).join(" · ");
  return [w ? `${kg(w)} kg` : "", amount, x.each_side ? "each side" : "", x.unit ? x.target_text : ""].filter(Boolean).join(" · ");
}

/** HYROX stations done over a distance (race format); wall balls are reps. */
const DISTANCE_STATIONS = new Set(["skierg", "sled_push", "sled_pull", "burpee_broad_jumps", "rowing", "farmers_carry", "sandbag_lunges"]);

/** METRES or REPS for a station's second box. A run, or a planned distance, is metres. A station the athlete added
 *  (extra or planned ahead: `own`) is metres when the race does it over a distance. */
export function stationUnit(x: HyroxItem, own: boolean): "distance" | "reps" {
  if (x.segment_type === "run" || x.ph.distance_meters != null) return "distance";
  return own && x.station && DISTANCE_STATIONS.has(x.station) ? "distance" : "reps";
}

export function plannedMeta(e: LogExercise): string {
  const work = e.sets.filter((s) => !isWarm(s));
  const first = work[0] ?? e.sets[0];
  const n = work.length || e.sets.length;
  const t = first?.ph?.duration_seconds;
  if (t) return n === 1 ? fmtS(t) : `${n} × ${fmtS(t)}`;
  const rr = e.target?.rep_range;
  const reps = rr ? (rr[0] === rr[1] ? `${rr[0]}` : `${rr[0]}–${rr[1]}`) : first?.ph?.reps != null ? `${first.ph.reps}` : null;
  const head = reps ? `${n} × ${reps}` : `${n} set${n === 1 ? "" : "s"}`;
  if (isBand(e)) return head;
  const w = first?.ph?.weight_kg;
  return w != null ? `${head} @ ${kg(w)} kg` : `${head} · BW`;
}

/** Current exercise target: planned work + RIR + rest. */
export function targetLine(e: LogExercise): string {
  const p = [plannedMeta(e)];
  if (e.target?.target_rir != null) p.push(`RIR ${e.target.target_rir}`);
  if (e.target?.rest_seconds) p.push(`rest ${fmtS(e.target.rest_seconds)}`);
  return p.join(" · ");
}

/** "Last 24 Nov: 18 × 10, 18 × 10"; band work: reps only, "Last 4 Nov: 15". Null without history. */
export function lastLine(last: LastEntry | undefined, band = false): string | null {
  if (!last) return null;
  const one = (s: LogSet) =>
    timedOnly(s) ? fmtS(s.duration_seconds)
      : band ? `${s.reps ?? "—"}`
      : `${s.weight_kg != null ? kg(s.weight_kg) : "BW"} × ${s.reps ?? "—"}`;
  return `Last ${shortDate(last.date)}: ${last.sets.map(one).join(", ")}`;
}

/** Folded exercise: what was done. "25 kg × 8, 8", "4:00", "BW × 12, 12", "20 kg × 8, 22.5 kg × 6",
 *  band work "15 reps". */
export function doneSummary(e: LogExercise): string {
  const done = e.sets.filter((s) => s.done);
  const work = done.some((s) => !isWarm(s)) ? done.filter((s) => !isWarm(s)) : done;
  if (!work.length) return "";
  if (work.every(timedOnly)) return work.map((s) => fmtS(s.duration_seconds)).join(", ");
  const ws = new Set(work.map((s) => roundKg(s.weight_kg)));
  const reps = work.map((s) => s.reps ?? "—").join(", ");
  if (isBand(e)) return `${reps} reps`;
  const w = (v: number | null) => (v != null ? `${kg(v)} kg` : "BW");
  if (ws.size === 1) return `${w(work[0].weight_kg)} × ${reps}`;
  return work.map((s) => `${w(s.weight_kg)} × ${s.reps ?? "—"}`).join(", ");
}

// ---- lifting: position ----

const started = (e: LogExercise) => e.sets.some((s) => s.done);
const finished = (e: LogExercise) => e.sets.every((s) => s.done);

/** Exercise indexes in screen order (Warm-up, Workout, Cool-down). */
export const exerciseOrder = (l: SessionLog): number[] => exerciseBlocks(l).flatMap((b) => b.items.map((x) => x.ei));

/** First exercise (screen order) with a set not done; -1 when everything is done. */
export function currentExercise(l: SessionLog): number {
  const ex = l.payload.exercises ?? [];
  return exerciseOrder(l).find((i) => !finished(ex[i])) ?? -1;
}

export const currentSet = (e: LogExercise): number => e.sets.findIndex((s) => !s.done);

export interface Count { done: number; total: number }

/** Exercises with at least one set done / all exercises. */
export function strengthProgress(l: SessionLog): Count {
  const ex = l.payload.exercises ?? [];
  return { done: ex.filter(started).length, total: ex.length };
}

export function sectionStats(l: SessionLog, eis: number[]): Count {
  const ex = l.payload.exercises ?? [];
  return { done: eis.filter((i) => started(ex[i])).length, total: eis.length };
}

const setName = (e: LogExercise, si: number) => (isWarm(e.sets[si]) ? "Warm-up set" : `Set ${setLabel(e, si)}`);

/** Rest bar "next": the next set of this exercise, else the next exercise, else nothing. */
export function nextAfterSet(l: SessionLog, ei: number): string {
  const e = l.payload.exercises?.[ei];
  const si = e ? currentSet(e) : -1;
  if (e && si >= 0) return setName(e, si);
  const ci = currentExercise(l);
  return ci >= 0 ? l.payload.exercises![ci].title : "";
}

export interface FinishStats { sets: number; done: number; total: number; skipped: string[] }

export function finishStats(l: SessionLog): FinishStats {
  const ex = l.payload.exercises ?? [];
  return {
    sets: ex.reduce((a, e) => a + e.sets.filter((s) => s.done && !isWarm(s)).length, 0),
    done: ex.filter(started).length,
    total: ex.length,
    skipped: exerciseOrder(l).map((i) => ex[i]).filter((e) => !started(e)).map((e) => e.title),
  };
}

// ---- HYROX ----

const SHORT: Record<string, string> = {
  farmers_carry: "Farmers", sandbag_lunges: "Lunges", burpee_broad_jump: "Burpee BJ", burpee_broad_jumps: "Burpee BJ",
  wall_balls: "Wall balls", skierg: "SkiErg", ski_erg: "SkiErg", sled_push: "Sled push", sled_pull: "Sled pull",
  rowing: "Row", row: "Row",
};

/** Short name for the folded round strip. */
export const shortStation = (x: HyroxItem): string =>
  x.segment_type === "run" ? "Run" : SHORT[x.station ?? ""] ?? x.label;

/** A round's run or station (not a warm-up / cool-down item). */
export const inRound = (x: HyroxItem): boolean => !x.section;

/** "50 m @ 24 kg", "10 reps @ 6 kg", "5 reps": typed values, else the plan's. */
export function itemSummary(x: HyroxItem): string {
  const d = x.distance_meters ?? x.ph.distance_meters, r = x.reps ?? x.ph.reps, w = x.weight_kg ?? x.ph.weight_kg;
  const p = [d != null ? `${d} m` : r != null ? `${r} reps` : "", w != null ? `@ ${kg(w)} kg` : ""].filter(Boolean);
  return p.join(" ") || x.target_text;
}

export const currentItem = (l: SessionLog): number => (l.payload.items ?? []).findIndex((x) => !x.done);

/** Same station in the previous round, when it has a time. */
export function prevRoundTime(items: HyroxItem[], i: number): { round: number; seconds: number } | null {
  const x = items[i];
  if (!inRound(x)) return null;
  const p = items.find((y) => inRound(y) && y.block_id === x.block_id && y.round === x.round - 1 && y.segment_index === x.segment_index);
  return p?.done && p.duration_seconds ? { round: p.round, seconds: p.duration_seconds } : null;
}

export function roundStats(items: HyroxItem[], round: number): Count & { seconds: number } {
  const r = items.filter((x) => inRound(x) && x.round === round);
  return {
    done: r.filter((x) => x.done).length, total: r.length,
    seconds: r.reduce((a, x) => a + (x.duration_seconds ?? 0), 0),
  };
}

export function hyroxProgress(l: SessionLog): Count {
  const items = l.payload.items ?? [];
  return { done: items.filter((x) => x.done).length, total: items.length };
}

/** Rest bar "next" after station i: the next station not done. */
export function nextAfterItem(l: SessionLog, i: number): string {
  const items = l.payload.items ?? [];
  const n = items.findIndex((x, j) => j > i && !x.done);
  const k = n >= 0 ? n : items.findIndex((x) => !x.done);
  return k >= 0 ? items[k].label : "";
}

// ---- live bar ----

/** "Legs + abs · goblet squat, set 1", "HYROX technique #1 · round 2, farmers carry". */
export function whereText(l: SessionLog): string {
  if (l.kind === "hyrox") {
    const items = l.payload.items ?? [];
    const i = currentItem(l);
    if (i < 0) return `${l.title} · ${items.length ? "all done" : "no station yet"}`;
    const rounds = blocksOf(l).find((v) => v.items.some((it) => it.i === i))?.block.rounds ?? 1;
    const x = items[i];
    const where = x.section === "warmup" ? "warm-up, " : x.section === "cooldown" ? "cool-down, " : rounds > 1 ? `round ${x.round}, ` : "";
    return `${l.title} · ${where}${x.label.toLowerCase()}`;
  }
  const ci = currentExercise(l);
  if (ci < 0) return `${l.title} · ${(l.payload.exercises ?? []).length ? "all done" : "no exercise yet"}`;
  const e = l.payload.exercises![ci];
  return `${l.title} · ${e.title.toLowerCase()}, ${setName(e, currentSet(e)).toLowerCase()}`;
}
