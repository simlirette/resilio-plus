// HYROX sessions in blocks (ENDUR format): name, rounds, rest after each round, optional, EMOM / AMRAP, and the
// exercises of a round. Items stay one flat list in payload.items (one copy per round, in order), so "current"
// walks the session; payload.blocks holds the block settings. Old payloads and coach sessions have no blocks:
// blocksOf derives Warm-up / Main / Cool-down, and editing an own session materialises them (withBlocks).
import type { ExercisePick } from "./bank";
import { fmtS } from "./dates";
import type { HyroxBlock, HyroxItem, ItemUnit, LoadUnit, SessionLog } from "./types";

export interface BlockView { block: HyroxBlock; derived: boolean; items: { x: HyroxItem; i: number }[] }

const DISTANCE_STATIONS = new Set(["skierg", "sled_push", "sled_pull", "burpee_broad_jumps", "rowing", "farmers_carry", "sandbag_lunges"]);
/** Bank / typed names of the race stations → station key. */
const STATION_NAMES: [RegExp, string][] = [
  [/^ski\s?erg$/i, "skierg"], [/^sled push$/i, "sled_push"], [/^sled pull$/i, "sled_pull"],
  [/^burpee broad jumps?$/i, "burpee_broad_jumps"], [/^row(ing)?$/i, "rowing"], [/^farmers? carry$/i, "farmers_carry"],
  [/^sandbag lunges?$/i, "sandbag_lunges"], [/^wall balls?$/i, "wall_balls"],
];

const block = (id: string, name: string, section: HyroxBlock["section"], rounds: number, optional = false): HyroxBlock =>
  ({ id, name, section, rounds, rest_seconds: 0, optional, type: "normal" });

/** How an item's amount is given: its unit, else metres for runs and planned distances, else reps. A station the
 *  athlete added (`own`, no unit: older own sessions) is metres when the race does it over a distance; a coach
 *  station planned in reps stays reps. */
export function itemUnit(x: HyroxItem, own = false): ItemUnit {
  if (x.unit) return x.unit;
  if (x.segment_type === "run" || x.ph.distance_meters != null) return "distance";
  return own && x.station && DISTANCE_STATIONS.has(x.station) && x.segment_type !== "prep" ? "distance" : "reps";
}

/** Where an item without a known block goes (written by an older app): the last main block, else the last block. */
const fallbackId = (bs: HyroxBlock[]): string | undefined => [...bs].reverse().find((b) => b.section === "main")?.id ?? bs.at(-1)?.id;
const blockIdOf = (x: HyroxItem, bs: HyroxBlock[]): string | undefined =>
  x.block_id && bs.some((b) => b.id === x.block_id) ? x.block_id : fallbackId(bs);

export function blocksOf(l: SessionLog): BlockView[] {
  const items = l.payload.items ?? [];
  const at = items.map((x, i) => ({ x, i }));
  const bs = l.payload.blocks;
  if (bs) return bs.map((b) => ({ block: b, derived: false, items: at.filter(({ x }) => blockIdOf(x, bs) === b.id) }));
  const warm = at.filter(({ x }) => x.section === "warmup");
  const main = at.filter(({ x }) => !x.section);
  const cool = at.filter(({ x }) => x.section === "cooldown");
  const out: BlockView[] = [];
  if (warm.length) out.push({ block: block("warmup", "Warm-up", "warmup", 1), derived: true, items: warm });
  if (main.length) out.push({ block: block("main", "Workout", "main", Math.max(1, ...main.map(({ x }) => x.round))), derived: true, items: main });
  if (cool.length) out.push({ block: block("cooldown", "Cool-down", "cooldown", 1), derived: true, items: cool });
  return out;
}

/** The same log with its blocks stored (own sessions, before an edit). Unchanged when they already are. */
export function withBlocks(l: SessionLog): SessionLog {
  const bs = l.payload.blocks;
  if (bs) {
    const items = l.payload.items ?? [];
    if (items.every((x) => x.block_id && bs.some((b) => b.id === x.block_id))) return l;
    const c = structuredClone(l);
    for (const x of c.payload.items!) x.block_id = blockIdOf(x, bs);
    return c;
  }
  const views = blocksOf(l);
  const c = structuredClone(l);
  c.payload.blocks = views.map((v) => v.block);
  for (const v of views) for (const { i } of v.items) c.payload.items![i].block_id = v.block.id;
  return c;
}

/** Edit a materialised copy: blocks stored, updated_at = now. */
function edit(l: SessionLog, now: string, fn: (c: SessionLog) => void): SessionLog {
  const c = structuredClone(withBlocks(l));
  c.payload.items ??= [];
  fn(c);
  c.updated_at = now;
  return c;
}

/** A block's items as rows by round (round 1 first). */
function rows(c: SessionLog, id: string): HyroxItem[][] {
  const mine = (c.payload.items ?? []).filter((x) => x.block_id === id);
  const rounds = [...new Set(mine.map((x) => x.round))].sort((a, b) => a - b);
  return rounds.map((r) => mine.filter((x) => x.round === r));
}

/** Write a block's rows back in block order, renumbered (round, segment_index, section). */
function put(c: SessionLog, id: string, rs: HyroxItem[][]) {
  const b = c.payload.blocks!.find((x) => x.id === id)!;
  b.rounds = Math.max(1, rs.length);
  const section = b.section === "main" ? undefined : b.section;
  const fresh = rs.flatMap((row, r) => row.map((x, k) => ({ ...x, block_id: id, round: r + 1, segment_index: k, section })));
  c.payload.items = c.payload.blocks!.flatMap((bb) => (bb.id === id ? fresh : (c.payload.items ?? []).filter((x) => x.block_id === bb.id)));
}

/** "+ Add block": a block named "Workout" at the end (warm-up and cool-down are ordinary blocks marked optional). */
export function addBlock(l: SessionLog, id: string, now: string): SessionLog {
  return edit(l, now, (c) => { c.payload.blocks!.push(block(id, "Workout", "main", 1)); });
}

export function updateBlock(l: SessionLog, id: string, patch: Partial<Omit<HyroxBlock, "id" | "rounds">>, now: string): SessionLog {
  return edit(l, now, (c) => {
    Object.assign(c.payload.blocks!.find((b) => b.id === id)!, patch);
    if (patch.section) put(c, id, rows(c, id)); // items take the block's section
  });
}

export const MAX_BLOCK_ROUNDS = 20;

/** New rounds copy the last round (targets kept, nothing done: "the last value repeats"); extra rounds are dropped. */
export function setBlockRounds(l: SessionLog, id: string, n: number, now: string): SessionLog {
  const k = Math.min(MAX_BLOCK_ROUNDS, Math.max(1, Math.round(n) || 1));
  return edit(l, now, (c) => {
    const rs = rows(c, id);
    if (!rs.length) { c.payload.blocks!.find((b) => b.id === id)!.rounds = k; return; }
    const out = rs.slice(0, k);
    const lastRow = rs[rs.length - 1];
    while (out.length < k) out.push(structuredClone(lastRow).map((x) => ({ ...x, done: false })));
    put(c, id, out);
  });
}

export function removeBlock(l: SessionLog, id: string, now: string): SessionLog {
  return edit(l, now, (c) => {
    c.payload.blocks = c.payload.blocks!.filter((b) => b.id !== id);
    c.payload.items = (c.payload.items ?? []).filter((x) => x.block_id !== id);
  });
}

/** Run, a race station, or any other exercise; added at the end of every round of the block. Live (`live`): only
 *  to the rounds not done yet (the last round when all are), so done rounds and "current" stay where they are. */
export function addBlockItem(l: SessionLog, id: string, pick: string | ExercisePick, now: string, opts: { live?: boolean } = {}): SessionLog {
  const title = (typeof pick === "string" ? pick : pick.title).trim();
  if (!title) return l;
  const templateId = typeof pick === "string" ? null : pick.template_id;
  const run = /^run$/i.test(title);
  const station = run ? null : STATION_NAMES.find(([re]) => re.test(title))?.[1] ?? null;
  return edit(l, now, (c) => {
    const b = c.payload.blocks!.find((x) => x.id === id)!;
    const rs = rows(c, id);
    while (rs.length < b.rounds) rs.push([]);
    const base: HyroxItem = {
      round: 1, segment_index: 0, segment_type: run ? "run" : station ? "station" : "exercise", station, label: title,
      template_id: templateId, target_text: "", notes: "", rest_seconds: 0,
      ph: { weight_kg: null, reps: null, distance_meters: null, duration_seconds: null },
      weight_kg: null, reps: null, distance_meters: null, duration_seconds: null, done: false,
    };
    base.unit = itemUnit(base, true);
    const open = opts.live ? rs.map((row, r) => (row.length === 0 || row.some((x) => !x.done) ? r : -1)).filter((r) => r >= 0) : rs.map((_, r) => r);
    for (const r of open.length ? open : [rs.length - 1]) rs[r].push({ ...structuredClone(base), round: r + 1 });
    put(c, id, rs);
  });
}

type ItemPatch = Partial<Pick<HyroxItem, "label" | "template_id" | "unit" | "max_of" | "cap_seconds" | "load_unit" | "each_side" | "target_text" | "rest_seconds" | "notes">>;

/** Same change on the k-th item of every round. A new unit clears the amounts of the old one (no phantom reps);
 *  leaving max drops what it counts and its cap. */
export function updateBlockItem(l: SessionLog, id: string, k: number, patch: ItemPatch, now: string): SessionLog {
  return edit(l, now, (c) => {
    for (const row of rows(c, id)) {
      const x = row[k];
      if (!x) continue;
      if (patch.unit && patch.unit !== itemUnit(x, true)) {
        Object.assign(x, { reps: null, distance_meters: null, duration_seconds: null });
        Object.assign(x.ph, { reps: null, distance_meters: null, duration_seconds: null });
        if (patch.unit !== "max") { delete x.max_of; delete x.cap_seconds; }
      }
      Object.assign(x, patch);
    }
  });
}

export function removeBlockItem(l: SessionLog, id: string, k: number, now: string): SessionLog {
  return edit(l, now, (c) => put(c, id, rows(c, id).map((row) => row.filter((_, j) => j !== k))));
}

const AMOUNT_FIELD: Record<ItemUnit, "reps" | "duration_seconds" | "distance_meters" | null> = {
  reps: "reps", seconds: "duration_seconds", distance: "distance_meters", max: null,
};

/** A typed amount: reps a whole number; a time "1:30", "90" (seconds), "1m30s", "1min30", "2min", "45s"; a distance
 *  "1000", "1000m", "1.5km", "2k". null when it can't be read or is not above 0. */
export function parseAmount(u: Exclude<ItemUnit, "max">, text: string): number | null {
  const t = text.trim().toLowerCase();
  let v: number | null = null;
  if (u === "reps") v = /^\d+$/.test(t) ? Number(t) : null;
  else if (u === "distance") {
    const m = t.match(/^(\d+(?:[.,]\d+)?)\s*(m|km|k)?$/);
    v = m ? Math.round(Number(m[1].replace(",", ".")) * (m[2] && m[2] !== "m" ? 1000 : 1)) : null;
  } else if (/^\d+$/.test(t)) v = Number(t);
  else if (/^\d+:\d{1,2}$/.test(t)) { const [a, b] = t.split(":").map(Number); v = a * 60 + b; }
  else {
    const m = t.match(/^(?:(\d+)\s*m(?:in)?)?\s*(?:(\d+)\s*s?(?:ec)?)?$/);
    v = m && (m[1] || m[2]) ? Number(m[1] ?? 0) * 60 + Number(m[2] ?? 0) : null;
  }
  return v != null && Number.isFinite(v) && v > 0 ? v : null;
}

/** One value for every round, or one per round ("21,15,9"); the last value repeats for later rounds. More values
 *  than rounds add the rounds (ENDUR "21,15,9" = 3 rounds). */
export function setAmounts(l: SessionLog, id: string, k: number, values: number[], now: string): SessionLog {
  const b = withBlocks(l).payload.blocks?.find((x) => x.id === id);
  if (b && values.length > b.rounds) l = setBlockRounds(l, id, values.length, now);
  return edit(l, now, (c) => {
    rows(c, id).forEach((row, r) => {
      const x = row[k];
      const f = x && AMOUNT_FIELD[itemUnit(x)];
      if (f) x[f] = values.length ? values[Math.min(r, values.length - 1)] : null;
    });
  });
}

/** "21,15,9" (per round) or "20" (same every round); "" when none. */
export function amountsText(l: SessionLog, id: string, k: number): string {
  const vals = rows(withBlocks(l), id).map((row) => {
    const x = row[k];
    const f = x && AMOUNT_FIELD[itemUnit(x)];
    return f ? x[f] ?? x.ph[f] ?? null : null;
  });
  if (vals.every((v) => v == null)) return "";
  return vals.every((v) => v === vals[0]) ? String(vals[0]) : vals.map((v) => v ?? "").join(",");
}

const KG_PER_LB = 0.45359237;
/** A weight typed in kg or lbs → kg; kg → the unit it is shown in. */
export const toKg = (v: number, u: LoadUnit | undefined) => (u === "lbs" ? Math.round(v * KG_PER_LB * 100) / 100 : v);
export const fromKg = (kg: number | null | undefined, u: LoadUnit | undefined): number | null =>
  kg == null ? null : u === "lbs" ? Math.round((kg / KG_PER_LB) * 10) / 10 : kg;

/** The weight (right box) on every round, typed in the item's unit (kg or lbs); stored in kg. */
export function setLoad(l: SessionLog, id: string, k: number, v: number | null, now: string): SessionLog {
  return edit(l, now, (c) => { for (const row of rows(c, id)) if (row[k]) row[k].weight_kg = v == null ? null : toKg(v, row[k].load_unit); });
}

/** The weight in the item's unit (typed, else planned): 9.07 kg in lbs → 20. */
export function loadOf(x: HyroxItem): number | null {
  return fromKg(x.weight_kg ?? x.ph.weight_kg, x.load_unit);
}

/** "6 kg", "20 lbs"; "" when none. */
export function loadText(x: HyroxItem): string {
  const v = loadOf(x);
  return v ? `${v} ${x.load_unit ?? "kg"}` : "";
}

/** "max reps", "max reps in 1:00", "max time", "max distance in 2:00". */
export function maxWord(x: HyroxItem): string {
  const of = x.max_of === "seconds" ? "time" : x.max_of ?? "reps";
  return `max ${of}${x.cap_seconds ? ` in ${fmtS(x.cap_seconds)}` : ""}`;
}

/** Rest after item i: the block's rest when it ends a round of its block, else its own; none after the last item. */
export function restAfter(l: SessionLog, i: number): number {
  const items = l.payload.items ?? [];
  const x = items[i];
  if (!x || i === items.length - 1) return 0;
  const n = items[i + 1];
  const endsRound = n.block_id !== x.block_id || n.round !== x.round || n.section !== x.section;
  if (!endsRound) return x.rest_seconds;
  const b = blocksOf(l).find((v) => v.items.some((it) => it.i === i))?.block;
  return b?.rest_seconds || x.rest_seconds;
}

/** Live: skip an optional block (warm-up, cool-down): its items count as done, with no time. */
export function skipBlock(l: SessionLog, id: string, now: string): SessionLog {
  return edit(l, now, (c) => { for (const x of c.payload.items ?? []) if (x.block_id === id && !x.done) x.done = true; });
}

const UNIT_WORD: Record<ItemUnit, string> = { reps: "reps", seconds: "", distance: "m", max: "" };
/** As ENDUR says it: 300 → "5 min", 90 → "90 s". */
const timeWord = (s: number) => (s >= 60 && s % 60 === 0 ? `${s / 60} min` : `${s} s`);

/** The exercise line of a block, ENDUR style: "21, 15, 9 reps · 6 kg · Pro weight", "5 min", "1000 m", "max reps in 1:00". */
export function amountLine(l: SessionLog, id: string, k: number): string {
  const x = rows(withBlocks(l), id)[0]?.[k];
  if (!x) return "";
  const u = itemUnit(x, true);
  const vals = amountsText(l, id, k).split(",").filter(Boolean).map(Number);
  const amount = u === "max" ? maxWord(x) : !vals.length ? "" : u === "seconds" ? vals.map(timeWord).join(", ")
    : `${vals.join(", ")} ${UNIT_WORD[u]}`;
  return [amount, loadText(x), x.target_text].filter(Boolean).join(" · ");
}

/** Without a weight, the second box is what is recorded live: the time (timer) for a set distance or reps, the
 *  distance for a set time ("Bike 5 min" → metres done). */
export function itemUnit2(x: HyroxItem): "seconds" | "distance" {
  const u = itemUnit(x, true);
  const base = u === "max" ? x.max_of ?? "reps" : u;
  return base === "seconds" ? "distance" : "seconds";
}

/** Block time in minutes, as ENDUR shows it: EMOM = interval × rounds, AMRAP = the cap, else the time amounts (a
 *  max: its cap) of every round + the rests between rounds; null when an exercise has no time. */
export function blockMinutes(l: SessionLog, id: string): number | null {
  const c = withBlocks(l);
  const b = c.payload.blocks?.find((x) => x.id === id);
  if (!b) return null;
  if (b.type === "emom") return Math.round(((b.interval_seconds ?? 60) * b.rounds) / 60);
  if (b.type === "amrap") return b.cap_seconds ? Math.round(b.cap_seconds / 60) : null;
  const rs = rows(c, id);
  if (!rs.length || !rs[0].length) return null;
  let secs = 0;
  for (const row of rs) for (const x of row) {
    const u = itemUnit(x, true);
    const t = u === "seconds" ? x.duration_seconds ?? x.ph.duration_seconds ?? null : u === "max" ? x.cap_seconds ?? null : null;
    if (!t) return null;
    secs += t;
  }
  return Math.max(1, Math.round((secs + b.rest_seconds * (rs.length - 1)) / 60)); // a 20 s warm-up reads "1 min"
}

const NO_LOAD_STATIONS = new Set(["skierg", "rowing", "burpee_broad_jumps"]);
/** Ergs, bikes, treadmill by name (a custom name or a bank name): "Tempo Bike", "BikeErg", "Row". Not "Bent Over Row". */
const NO_LOAD_NAME = /^(row(ing)?|ski\s?erg|bike\s?erg|treadmill|(assault|echo|air)\s+bike)\b|\b(bike|erg)$/i;

/** Does the exercise take a load (a KG box)? Not a run, an erg / bike, burpee broad jumps or a cardio exercise of
 *  the bank (`bankKind`), unless a weight was already planned or typed. */
export function hasLoad(x: HyroxItem, bankKind?: string | null): boolean {
  if (x.weight_kg != null || x.ph.weight_kg != null) return true;
  if (x.segment_type === "run" || x.segment_type === "prep") return false;
  if (x.station && NO_LOAD_STATIONS.has(x.station)) return false;
  if (bankKind === "cardio") return false;
  return !NO_LOAD_NAME.test(x.label.trim());
}

/** One item's line (one round, live): "21 reps · 6 kg", "1000 m · @2k+10\"", "5 min", "max reps in 1:00". */
export function itemLine(x: HyroxItem): string {
  const u = itemUnit(x, true);
  const f = AMOUNT_FIELD[u];
  const v = f ? x[f] ?? x.ph[f] ?? null : null;
  const amount = u === "max" ? maxWord(x) : v == null ? "" : u === "seconds" ? timeWord(v) : `${v} ${UNIT_WORD[u]}`;
  return [amount, loadText(x), x.target_text].filter(Boolean).join(" · ");
}
