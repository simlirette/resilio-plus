// Session builder edits (design handoff 2026-12-23): sets of an exercise, reps ladder, moves. Pure functions on an
// own session; items stay one flat list in walking order block → round → exercise → set (see blocks.ts).
// Rule: set k of an exercise has the same values in every round, except a ladder's reps (one number per round).
import type { ExercisePick } from "./bank";
import { AMOUNT_FIELD, edit, exercisesOf, itemUnit, MAX_BLOCK_ROUNDS, newItem, put, rows, toKg, withBlocks } from "./blocks";
import { fmtS } from "./dates";
import type { HyroxItem, SessionLog } from "./types";

const mine = (row: HyroxItem[], ex: string) => row.filter((x) => x.ex_id === ex);
const isLadder = (c: SessionLog, id: string, ex: string) => rows(c, id).flat().some((x) => x.ex_id === ex && x.ladder);

/** + SET: a copy of the exercise's last set (values, weight, rest; not done) right after it, in every round. Not on a
 *  ladder (one set per round). */
export function addSet(l: SessionLog, id: string, ex: string, now: string): SessionLog {
  if (isLadder(withBlocks(l), id, ex)) return l;
  return edit(l, now, (c) => put(c, id, rows(c, id).map((row) => {
    const sets = mine(row, ex);
    if (!sets.length) return row;
    const at = row.indexOf(sets[sets.length - 1]);
    return [...row.slice(0, at + 1), { ...structuredClone(row[at]), done: false }, ...row.slice(at + 1)];
  })));
}

/** Remove set k (1-based) in every round; an exercise keeps at least one set (remove the exercise instead). */
export function removeSet(l: SessionLog, id: string, ex: string, k: number, now: string): SessionLog {
  return edit(l, now, (c) => put(c, id, rows(c, id).map((row) => {
    const sets = mine(row, ex);
    return sets.length > 1 && sets[k - 1] ? row.filter((x) => x !== sets[k - 1]) : row;
  })));
}

/** Set k's amount (in the exercise's unit: reps, seconds, metres) in every round. */
export function setSetAmount(l: SessionLog, id: string, ex: string, k: number, v: number | null, now: string): SessionLog {
  return edit(l, now, (c) => {
    for (const row of rows(c, id)) {
      const x = mine(row, ex)[k - 1];
      if (x) x[AMOUNT_FIELD[itemUnit(x, true)]] = v;
    }
  });
}

/** Set k's weight, typed in the exercise's unit (kg or lbs), stored in kg, in every round. */
export function setSetLoad(l: SessionLog, id: string, ex: string, k: number, v: number | null, now: string): SessionLog {
  return edit(l, now, (c) => {
    for (const row of rows(c, id)) {
      const x = mine(row, ex)[k - 1];
      if (x) x.weight_kg = v == null ? null : toKg(v, x.load_unit);
    }
  });
}

/** Rest between sets: the same on every set (the last set's is not used: the next rest is the block's). */
export function setRestBetweenSets(l: SessionLog, id: string, ex: string, s: number, now: string): SessionLog {
  return edit(l, now, (c) => { for (const x of rows(c, id).flat()) if (x.ex_id === ex) x.rest_seconds = s; });
}

/** "21-15-9", "21,15,9", "21 15 9" → [21, 15, 9]: positive whole numbers, at most MAX_BLOCK_ROUNDS; else null. */
export function parseLadder(text: string): number[] | null {
  const parts = text.trim().split(/[\s,-]+/).filter(Boolean);
  if (!parts.length || parts.length > MAX_BLOCK_ROUNDS || !parts.every((p) => /^\d+$/.test(p) && Number(p) > 0)) return null;
  return parts.map(Number);
}

/** The block's ladder: the exercise marked ladder, else (older sessions, read only) a reps exercise with one set per
 *  round whose reps differ by round. null when none. */
export function ladderOf(l: SessionLog, id: string): { ex_id: string; values: (number | null)[]; stored: boolean } | null {
  const c = withBlocks(l);
  const rs = rows(c, id);
  const valuesOf = (ex: string) => rs.map((row) => { const x = mine(row, ex)[0]; return x ? x.reps ?? x.ph.reps ?? null : null; });
  const flagged = rs.flat().find((x) => x.ladder && x.ex_id);
  if (flagged) return { ex_id: flagged.ex_id!, values: valuesOf(flagged.ex_id!), stored: true };
  if (rs.length < 2) return null;
  for (const e of exercisesOf(c, id)) {
    if (itemUnit(e.sets[0], true) !== "reps" || rs.some((row) => mine(row, e.ex_id).length !== 1)) continue;
    const v = valuesOf(e.ex_id);
    if (v.every((n): n is number => n != null) && v.some((n) => n !== v[0])) return { ex_id: e.ex_id, values: v, stored: false };
  }
  return null;
}

/** Make the exercise a reps ladder: one set per round, round r = values[r] (null: not typed yet), the block's rounds = the ladder's length
 *  (new rounds copy the last one, extra rounds are dropped). Unchanged when not reps or another exercise of the
 *  block is the ladder. */
export function setLadder(l: SessionLog, id: string, ex: string, values: (number | null)[], now: string): SessionLog {
  const c0 = withBlocks(l);
  const first = rows(c0, id).flat().find((x) => x.ex_id === ex);
  const other = ladderOf(c0, id);
  if (!first || !values.length || itemUnit(first, true) !== "reps" || (other && other.ex_id !== ex)) return l;
  const k = Math.min(values.length, MAX_BLOCK_ROUNDS);
  return edit(l, now, (c) => {
    let rs = rows(c, id).map((row) => { const sets = mine(row, ex); return row.filter((x) => x.ex_id !== ex || x === sets[0]); });
    const lastRow = rs[rs.length - 1];
    rs = rs.slice(0, k);
    while (rs.length < k) rs.push(structuredClone(lastRow).map((x) => ({ ...x, done: false })));
    rs.forEach((row, r) => { for (const x of mine(row, ex)) { x.reps = values[r]; x.ladder = true; } });
    put(c, id, rs);
  });
}

/** Ladder off: the rounds stay, every round gets the first number. */
export function clearLadder(l: SessionLog, id: string, ex: string, now: string): SessionLog {
  return edit(l, now, (c) => {
    const its = rows(c, id).flat().filter((x) => x.ex_id === ex);
    const first = its[0]?.reps ?? its[0]?.ph.reps ?? null;
    for (const x of its) { x.reps = first; delete x.ladder; }
  });
}

/** Replace the exercise: name, bank id, kind and station change; the sets (amounts, weight, rests) stay when the
 *  unit still fits, else the new unit starts empty. */
export function replaceExercise(l: SessionLog, id: string, ex: string, pick: string | ExercisePick, now: string): SessionLog {
  const fresh = newItem(pick);
  if (!fresh) return l;
  return edit(l, now, (c) => {
    for (const x of rows(c, id).flat()) {
      if (x.ex_id !== ex) continue;
      const fits = itemUnit(x, true) === fresh.unit;
      Object.assign(x, { label: fresh.label, template_id: fresh.template_id, segment_type: fresh.segment_type, station: fresh.station });
      if (!fits) {
        Object.assign(x, { unit: fresh.unit, reps: null, distance_meters: null, duration_seconds: null });
        Object.assign(x.ph, { reps: null, distance_meters: null, duration_seconds: null });
        delete x.ladder;
      }
    }
  });
}

/** Move block `from` to position `to`; its items follow. */
export function moveBlock(l: SessionLog, from: number, to: number, now: string): SessionLog {
  const n = withBlocks(l).payload.blocks?.length ?? 0;
  if (from === to || from < 0 || to < 0 || from >= n || to >= n) return l;
  return edit(l, now, (c) => {
    const bs = c.payload.blocks!;
    bs.splice(to, 0, ...bs.splice(from, 1));
    const items = c.payload.items ?? [];
    c.payload.items = bs.flatMap((b) => items.filter((x) => x.block_id === b.id));
  });
}

/** Move exercise `from` to position `to` inside its block, in every round; its sets go with it. */
export function moveExercise(l: SessionLog, id: string, from: number, to: number, now: string): SessionLog {
  const order = exercisesOf(l, id).map((e) => e.ex_id);
  if (from === to || from < 0 || to < 0 || from >= order.length || to >= order.length) return l;
  order.splice(to, 0, ...order.splice(from, 1));
  return edit(l, now, (c) => put(c, id, rows(c, id).map((row) => order.flatMap((ex) => mine(row, ex)))));
}

/** The amount of an exercise's first set, short: "250 m", "5:00", "20". */
function shortAmount(x: HyroxItem): string {
  const u = itemUnit(x, true);
  const v = x[AMOUNT_FIELD[u]] ?? x.ph[AMOUNT_FIELD[u]] ?? null;
  if (v == null) return "";
  return u === "distance" ? `${v} m` : u === "seconds" ? fmtS(v) : String(v);
}

/** The line under a block's name: "3 rounds · Wall Balls 21-15-9, Row 250 m", "Every 1:00 · Sandbag Lunges 20". */
export function blockSummary(l: SessionLog, id: string): string {
  const c = withBlocks(l);
  const b = c.payload.blocks?.find((x) => x.id === id);
  if (!b) return "";
  const lad = ladderOf(c, id);
  const names = exercisesOf(c, id).map((e) => {
    const a = lad?.ex_id === e.ex_id ? lad.values.filter((v) => v != null).join("-") : shortAmount(e.sets[0]);
    return a ? `${e.sets[0].label} ${a}` : e.sets[0].label;
  });
  const head = b.type === "emom" ? `Every ${fmtS(b.interval_seconds ?? 60)}`
    : b.type === "amrap" ? `AMRAP${b.cap_seconds ? ` ${fmtS(b.cap_seconds)}` : ""}`
    : b.rounds > 1 ? `${b.rounds} rounds` : "";
  return [head, names.join(", ")].filter(Boolean).join(" · ");
}
