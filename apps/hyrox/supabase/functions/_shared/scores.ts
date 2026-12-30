// Today's scores (docs/design/hyrox-ui/scores/phase-1-today.md): Recovery, its muscle part, the labels and the
// readiness sentence, the Recovery and Sleep windows' series, and the Polar line. Sleep = Polar's sleep score.
// Pure: no Deno, Supabase or app imports, same style as wellness.ts. Missing stays missing: null, never 0.
import { normalOf, type FlatDay, type Normal, type StateRow } from "./wellness";

export const SCORES_VERSION = 1;

export type Points = readonly (readonly [number, number])[];

/** Linear between points, clamped at both ends. Not rounded (round only the final score). */
export function interp(value: number, points: Points): number {
  if (value <= points[0][0]) return points[0][1];
  for (let i = 1; i < points.length; i++) {
    const [x0, y0] = points[i - 1], [x1, y1] = points[i];
    if (value <= x1) return y0 + ((value - x0) * (y1 - y0)) / (x1 - x0);
  }
  return points[points.length - 1][1];
}

// ---------------------------------------------------------------- Recovery

export const RECOVERY_WEIGHTS = { hrv: 0.45, hr: 0.25, muscles: 0.3 } as const;
/** HRV % change vs normal → part (the PC dashboard's points). */
export const HRV_POINTS: Points = [[-25, 0], [-10, 34], [0, 67], [10, 100]];
/** Sleeping heart rate bpm vs normal → part (the PC dashboard's points). */
export const HR_POINTS: Points = [[-3, 100], [0, 67], [3, 34], [8, 0]];
/** "Above / Below normal" beyond these. */
export const HRV_WORD_PCT = 5;
export const HR_WORD_BPM = 2;
export const NORMAL_DAYS = 28;
export const NORMAL_NEED = 7;

const pctOf = (v: number, normal: number) => ((v - normal) / normal) * 100;
export const hrvPart = (v: number, normal: number) => interp(pctOf(v, normal), HRV_POINTS);
export const hrPart = (v: number, normal: number) => interp(v - normal, HR_POINTS);
export const recoveryScore = (hrv: number, hr: number, muscles: number) =>
  Math.round(RECOVERY_WEIGHTS.hrv * hrv + RECOVERY_WEIGHTS.hr * hr + RECOVERY_WEIGHTS.muscles * muscles);

const word = (d: number, limit: number) => (d > limit ? "Above normal" : d < -limit ? "Below normal" : "Normal");
export const hrvWord = (pct: number) => word(pct, HRV_WORD_PCT);
export const hrWord = (bpm: number) => word(bpm, HR_WORD_BPM);

// ---------------------------------------------------------------- muscles (PROVISIONAL)

export type Group = "quads" | "hamstrings" | "glutes" | "calves" | "chest" | "back" | "shoulders" | "biceps" | "triceps";
export const GROUPS: Group[] = ["quads", "hamstrings", "glutes", "calves", "chest", "back", "shoulders", "biceps", "triceps"];
export const AREAS: Record<"legs" | "push" | "pull", Group[]> = {
  legs: ["quads", "hamstrings", "glutes", "calves"], push: ["chest", "shoulders", "triceps"], pull: ["back", "biceps"],
};
export const AREA_WEIGHTS = { legs: 0.5, push: 0.25, pull: 0.25 } as const;

/** Exercise bank muscles (Hevy's names) → landmark groups. Same table as HEVY_TO_GROUP in
 *  resilio/core/lifting/catalog.py; "core" is a known muscle with no landmark group here. */
export const HEVY_TO_GROUP: Record<string, Group | "core" | null> = {
  quadriceps: "quads", hamstrings: "hamstrings", glutes: "glutes", abductors: "glutes", calves: "calves", chest: "chest",
  lats: "back", upper_back: "back", shoulders: "shoulders", biceps: "biceps", triceps: "triceps", abdominals: "core",
  adductors: null, lower_back: null, traps: null, forearms: null, neck: null, cardio: null, full_body: null, other: null,
};

/** Station → muscles. Same as resilio/core/hyrox/station_muscles.json (a test keeps them equal); grip and core are ignored. */
export const STATION_MUSCLES: Record<string, { primary: string[]; secondary: string[] }> = {
  sled_push: { primary: ["quads"], secondary: ["glutes", "calves"] },
  sled_pull: { primary: ["back"], secondary: ["hamstrings", "glutes", "grip"] },
  sandbag_lunges: { primary: ["quads", "glutes"], secondary: ["hamstrings", "core"] },
  wall_balls: { primary: ["quads"], secondary: ["glutes", "shoulders"] },
  farmers_carry: { primary: ["grip"], secondary: ["core", "back"] },
};

/** PROVISIONAL: first guesses, tuned after a few weeks of use. */
export const PRIMARY_SET = 1;
export const OTHER_SET = 0.5;
export const RUN_SETS_PER_KM = 0.5;
export const HARD_RUN_SETS_PER_KM = 0.75;
export const HARD_RPE = 7;
export const FADE_HOURS = 24; // half every 24 h
export const WINDOW_DAYS = 7;
export const STATE_HOUR = 6; // the score is the state at 06:00 local
/** Faded hard sets in a group → freshness. PROVISIONAL. */
export const FRESH_POINTS: Points = [[0, 100], [3, 80], [6, 50], [12, 0]];
export const freshness = (sets: number) => interp(sets, FRESH_POINTS);

/** The fields of a log that the scores read (a SessionLog fits). */
export interface ScoreLog {
  id: string;
  date: string;
  kind: string;
  status: string;
  deleted: boolean;
  ended_at: string | null;
  rpe: number | null;
  payload: {
    exercises?: { template_id: string | null; title: string; section?: string | null; sets: { type: string; done: boolean }[] }[];
    items?: {
      segment_type: string; section?: string; block_id?: string; template_id?: string | null; station: string | null; label: string;
      done: boolean; distance_meters: number | null; ph?: { distance_meters: number | null };
    }[];
    blocks?: { id: string; name: string; section?: string }[];
    distance_km?: number | null;
    feel?: string;
    mark?: string | null;
  };
}
export interface ScoreBankRow { id: string; name: string; primary_muscle: string | null; other_muscles: string[]; kind: string }
/** Bank row of an exercise: by id, else by name. */
export type Lookup = (templateId: string | null | undefined, title: string) => ScoreBankRow | null;

export interface MuscleState {
  sets: Record<Group, number>;
  fresh: Record<Group, number>;
  legs: number;
  push: number;
  pull: number;
  part: number;
  /** Exercises with no muscle in the bank (skipped), once each by name. */
  notCounted: string[];
}

/** Warm-up / cool-down blocks never count: marked so, or named so (same rule as the coach's lift sync). */
const WARM_COOL = /\b(warm[\s-]*up|cool[\s-]*down)\b/i;
const isPrep = (section: string | null | undefined) => section === "warmup" || section === "cooldown";

const localAt = (day: string, hour: number) => { const [y, m, d] = day.split("-").map(Number); return new Date(y, m - 1, d, hour).getTime(); };
const isNum = (v: unknown): v is number => typeof v === "number" && Number.isFinite(v);

type Muscles = { groups: [Group, number][] } | "unknown";

/** Strength rows only (other kinds add no muscle, like the coach's volume). Unknown = no row, or a primary muscle with no group. */
function musclesOf(row: ScoreBankRow | null): Muscles {
  if (!row) return "unknown";
  if (row.kind !== "strength") return { groups: [] };
  const primary = row.primary_muscle ? HEVY_TO_GROUP[row.primary_muscle] : undefined;
  if (!primary) return "unknown";
  const out: [Group, number][] = primary === "core" ? [] : [[primary, PRIMARY_SET]];
  for (const m of row.other_muscles) {
    const g = HEVY_TO_GROUP[m];
    if (g && g !== "core" && g !== primary && !out.some(([x]) => x === g)) out.push([g, OTHER_SET]);
  }
  return { groups: out };
}

function stationMuscles(station: string | null): [Group, number][] {
  const s = station ? STATION_MUSCLES[station] : undefined;
  if (!s) return [];
  const keep = (list: string[], w: number) => list.filter((m): m is Group => (GROUPS as string[]).includes(m)).map((g) => [g, w] as [Group, number]);
  return [...keep(s.primary, PRIMARY_SET), ...keep(s.secondary, OTHER_SET)];
}

const isHard = (l: ScoreLog) => (isNum(l.rpe) && l.rpe >= HARD_RPE) || l.payload.feel === "hard";
const runMuscles = (km: number, hard: boolean): [Group, number][] =>
  AREAS.legs.map((g) => [g, km * (hard ? HARD_RUN_SETS_PER_KM : RUN_SETS_PER_KM)]);

/** Muscle state at 06:00 local on `day`: done logs of the 7 days before, faded by half every 24 h. */
export function muscleState(logs: readonly ScoreLog[], lookup: Lookup, day: string): MuscleState {
  const ref = localAt(day, STATE_HOUR), from = ref - WINDOW_DAYS * 864e5;
  const sets = Object.fromEntries(GROUPS.map((g) => [g, 0])) as Record<Group, number>;
  const notCounted: string[] = [];
  const unknown = (title: string) => { if (!notCounted.includes(title)) notCounted.push(title); };
  const add = (list: [Group, number][], n: number, fade: number) => { for (const [g, w] of list) sets[g] += w * n * fade; };
  const exercise = (id: string | null | undefined, title: string, n: number, fade: number) => {
    const m = musclesOf(lookup(id, title));
    if (m === "unknown") unknown(title);
    else add(m.groups, n, fade);
  };

  for (const l of logs) {
    if (l.deleted || l.status !== "done" || l.payload.mark === "test") continue;
    const t = l.ended_at ? Date.parse(l.ended_at) : localAt(l.date, 12);
    if (!(t >= from && t < ref)) continue;
    const fade = 0.5 ** ((ref - t) / 3600e3 / FADE_HOURS);
    if (l.kind === "run") {
      if (isNum(l.payload.distance_km)) add(runMuscles(l.payload.distance_km, isHard(l)), 1, fade);
    } else if (l.kind === "strength") {
      for (const e of l.payload.exercises ?? []) {
        if (isPrep(e.section)) continue;
        const n = e.sets.filter((s) => s.done && s.type !== "warmup").length;
        if (n) exercise(e.template_id, e.title, n, fade);
      }
    } else if (l.kind === "hyrox") {
      const skip = new Set((l.payload.blocks ?? []).filter((b) => isPrep(b.section) || WARM_COOL.test(b.name ?? "")).map((b) => b.id));
      for (const it of l.payload.items ?? []) {
        if (!it.done || isPrep(it.section) || (it.block_id && skip.has(it.block_id))) continue;
        if (it.segment_type === "exercise") exercise(it.template_id, it.label, 1, fade);
        else if (it.segment_type === "station") add(stationMuscles(it.station), 1, fade);
        else if (it.segment_type === "run") {
          const m = it.distance_meters ?? it.ph?.distance_meters;
          if (isNum(m)) add(runMuscles(m / 1000, isHard(l)), 1, fade);
        }
      }
    }
  }
  const fresh = Object.fromEntries(GROUPS.map((g) => [g, freshness(sets[g])])) as Record<Group, number>;
  const area = (k: keyof typeof AREAS) => Math.min(...AREAS[k].map((g) => fresh[g]));
  const legs = area("legs"), push = area("push"), pull = area("pull");
  return { sets, fresh, legs, push, pull, part: musclesPart({ legs, push, pull }), notCounted };
}

export const musclesPart = (a: { legs: number; push: number; pull: number }) =>
  AREA_WEIGHTS.legs * a.legs + AREA_WEIGHTS.push * a.push + AREA_WEIGHTS.pull * a.pull;

// ---------------------------------------------------------------- labels

export const areaLabel = (v: number) => (v >= 70 ? "Fresh" : v >= 40 ? "A bit tired" : "Tired");
export const musclesLabel = (v: number) => (v >= 80 ? "Fresh" : v >= 60 ? "Mostly fresh" : v >= 40 ? "A bit tired" : "Tired");
export const recoveryHeadline = (s: number) =>
  s >= 80 ? "Well recovered" : s >= 67 ? "Recovered" : s >= 34 ? "Partly recovered" : "Not recovered";
export const sleepHeadline = (s: number) => (s >= 80 ? "Good night" : s >= 60 ? "OK night" : "Poor night");
export function recoverySentence(s: number): string {
  if (s >= 80) return "Your body handled the last few days well. A hard session is fine today.";
  if (s >= 67) return "Your body is close to its usual shape. A normal session is fine today.";
  if (s >= 34) return "Your body is still catching up on the last few days.";
  return "Your body hasn't caught up on the last few days yet.";
}

// ---------------------------------------------------------------- recovery for a day

export interface Reading { value: number; normal: number; part: number }
export type Recovery =
  | { state: "ready"; score: number; hrv: Reading & { pct: number }; hr: Reading & { delta: number }; muscles: MuscleState }
  | { state: "building"; score: null; nights: number; need: number; text: string }
  | { state: "missing"; score: null };

export const buildingText = (nights: number, need = NORMAL_NEED) => `Your score shows after ${need} nights. ${nights} of ${need} so far.`;

/** Recovery on `day`. HRV or sleeping HR missing → missing (never re-weighted); a normal with under 7 nights → building. */
export function recovery(days: readonly FlatDay[], logs: readonly ScoreLog[], lookup: Lookup, day: string): Recovery {
  const h = normalOf(days, "hrv", day, NORMAL_DAYS, NORMAL_NEED);
  const r = normalOf(days, "avgSleepingHR", day, NORMAL_DAYS, NORMAL_NEED);
  if (h.today === null || r.today === null) return { state: "missing", score: null };
  if (h.state !== "ready" || r.state !== "ready") {
    const nights = Math.min(h.nights, r.nights);
    return { state: "building", score: null, nights, need: NORMAL_NEED, text: buildingText(nights) };
  }
  const muscles = muscleState(logs, lookup, day);
  const hp = hrvPart(h.today, h.median), rp = hrPart(r.today, r.median);
  return {
    state: "ready", score: recoveryScore(hp, rp, muscles.part), muscles,
    hrv: { value: h.today, normal: h.median, part: hp, pct: pctOf(h.today, h.median) },
    hr: { value: r.today, normal: r.median, part: rp, delta: r.today - r.median },
  };
}

// ---------------------------------------------------------------- readiness (informs only; never changes the plan)

export const SLEEP_REASON_SECS = 30 * 60;
export const LEGS_TIRED = 40;

export interface Readiness { title: string; line: string }

/** Title: first match of the handoff's table. Line: at most two reasons, the furthest past their limit first. */
export function readiness(r: Pick<Recovery, "state" | "score"> & Partial<Recovery>, sleep: { score: number | null; deltaSecs: number | null }): Readiness {
  if (r.state === "missing") return { title: "No data last night", line: "Go by how you feel." };
  if (r.state === "building") return { title: "No score yet", line: (r as { text: string }).text };
  const x = r as Extract<Recovery, { state: "ready" }>;
  const legs = x.muscles.legs;
  const title = x.score < 34 ? "Rest or keep it very easy"
    : x.score >= 67 && (sleep.score === null || sleep.score >= 60) && legs >= LEGS_TIRED ? "Ready to train hard"
    : x.score >= 67 && legs < LEGS_TIRED ? "Ready, but your legs are tired"
    : "Go easy today";

  const why: { d: number; text: string }[] = [];
  if (x.score >= 80) why.push({ d: Infinity, text: "well recovered" });
  else {
    if (Math.abs(x.hrv.pct) > HRV_WORD_PCT)
      why.push({ d: Math.abs(x.hrv.pct) / HRV_WORD_PCT, text: `your HRV is ${x.hrv.pct > 0 ? "higher" : "lower"} than normal` });
    if (Math.abs(x.hr.delta) > HR_WORD_BPM)
      why.push({ d: Math.abs(x.hr.delta) / HR_WORD_BPM, text: `your sleeping heart rate is ${x.hr.delta > 0 ? "higher" : "lower"} than normal` });
  }
  if (sleep.deltaSecs !== null && Math.abs(sleep.deltaSecs) > SLEEP_REASON_SECS)
    why.push({ d: Math.abs(sleep.deltaSecs) / SLEEP_REASON_SECS, text: `you slept ${sleep.deltaSecs > 0 ? "longer" : "less"} than usual` });
  if (legs < LEGS_TIRED) why.push({ d: 1 + (LEGS_TIRED - legs) / 20, text: "your legs are still tired" });
  const top = why.sort((a, b) => b.d - a.d).slice(0, 2).map((w) => w.text);
  if (!top.length) return { title, line: "Your numbers are close to normal." };
  const s = top.join(", and ");
  return { title, line: `${s.charAt(0).toUpperCase()}${s.slice(1)}.` };
}

// ---------------------------------------------------------------- Recovery window

const shift = (day: string, n: number) => {
  const [y, m, d] = day.split("-").map(Number);
  return new Date(Date.UTC(y, m - 1, d + n)).toISOString().slice(0, 10);
};

/** `n` daily Recovery scores ending on `end`, null where a day has no score (a gap). */
export function recoverySeries(days: readonly FlatDay[], logs: readonly ScoreLog[], lookup: Lookup, end: string, n = 14): (number | null)[] {
  return Array.from({ length: n }, (_, i) => recovery(days, logs, lookup, shift(end, i - n + 1)).score);
}

/** Linear between the two nearest values of the sorted list (the common method). */
export function percentile(values: readonly number[], q: number): number {
  const v = [...values].sort((a, b) => a - b);
  const pos = (v.length - 1) * q, lo = Math.floor(pos), hi = Math.ceil(pos);
  return v[lo] + (v[hi] - v[lo]) * (pos - lo);
}

/** Usual range = 25th to 75th percentile of the Recovery scores of the 28 days before `day`; null with fewer than 7. */
export function usualRange(days: readonly FlatDay[], logs: readonly ScoreLog[], lookup: Lookup, day: string): [number, number] | null {
  const scores = recoverySeries(days, logs, lookup, shift(day, -1), NORMAL_DAYS).filter(isNum);
  if (scores.length < NORMAL_NEED) return null;
  return [percentile(scores, 0.25), percentile(scores, 0.75)];
}

// ---------------------------------------------------------------- Sleep window

const pad2 = (n: number) => String(n).padStart(2, "0");
/** "8 h 10", "31 min"; "—" when missing. */
export function fmtHm(secs: number | null | undefined): string {
  if (!isNum(secs)) return "—";
  const m = Math.round(secs / 60);
  return m < 60 ? `${m} min` : `${Math.floor(m / 60)} h ${pad2(m % 60)}`;
}

export function sleepNights(days: readonly FlatDay[], end: string, n = 7): { day: string; secs: number | null }[] {
  const idx = new Map(days.map((d) => [d.day, d]));
  return Array.from({ length: n }, (_, i) => {
    const day = shift(end, i - n + 1), v = idx.get(day)?.sleepSecs;
    return { day, secs: isNum(v) ? v : null };
  });
}

/** "You slept 8 h 10, about 45 minutes more than usual." (to 5 minutes; within 15 = about the same). */
export function sleepSentence(secs: number | null, normal: Normal): string {
  if (secs === null) return "No sleep recorded last night.";
  const base = `You slept ${fmtHm(secs)}`;
  if (normal.state !== "ready") return `${base}.`;
  const diff = Math.round((secs - normal.median) / 300) * 5;
  if (Math.abs(diff) < 15) return `${base}, about the same as usual.`;
  const amount = Math.abs(diff) < 60 ? `${Math.abs(diff)} minutes` : fmtHm(Math.abs(diff) * 60);
  return `${base}, about ${amount} ${diff > 0 ? "more" : "less"} than usual.`;
}

const WEEKDAY = ["Sunday", "Monday", "Tuesday", "Wednesday", "Thursday", "Friday", "Saturday"];
const weekday = (day: string) => { const [y, m, d] = day.split("-").map(Number); return WEEKDAY[new Date(y, m - 1, d).getDay()]; };

/** "Dashed line: your normal, 7 h 23. Wednesday has no data." */
export function sleepCaption(nights: readonly { day: string; secs: number | null }[], normal: Normal): string {
  const parts: string[] = [];
  if (normal.state === "ready") parts.push(`Dashed line: your normal, ${fmtHm(normal.median)}.`);
  const missing = nights.filter((n) => n.secs === null).map((n) => weekday(n.day));
  if (missing.length) {
    const names = missing.length === 1 ? missing[0] : `${missing.slice(0, -1).join(", ")} and ${missing.at(-1)}`;
    parts.push(`${names} ${missing.length === 1 ? "has" : "have"} no data.`);
  }
  return parts.join(" ");
}

// ---------------------------------------------------------------- Polar line

export const STALE_HOURS = 36;

/** One line when Polar failed or its last success is over 36 h old; null when fine. Never the raw error. */
export function polarLine(states: readonly StateRow[], now: Date): string | null {
  const s = states.find((x) => x.source === "polar");
  if (!s) return null;
  const age = s.last_success_at ? now.getTime() - Date.parse(s.last_success_at) : Infinity;
  if (!s.last_error && age <= STALE_HOURS * 3600e3) return null;
  if (!s.last_success_at) return "Polar hasn't sent any data yet.";
  const h = Math.floor(age / 3600e3), d = Math.floor(h / 24);
  const when = h < 1 ? "less than an hour" : h < 24 ? `${h} hour${h === 1 ? "" : "s"}` : `${d} day${d === 1 ? "" : "s"}`;
  return `Polar's last update was ${when} ago.`;
}
