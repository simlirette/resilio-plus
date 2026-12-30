// Fitness score (docs/design/hyrox-ui/scores/phase-3-fitness.md): 65 % endurance + 35 % strength, and the Fitness
// window's parts. Endurance = the coach's running estimate (fitness_inputs.vdot, treated as VO2max) vs men of the
// same age; strength = the best recent lift per area vs Strength Level at the athlete's body weight.
// Pure and import-free (safe for Deno and the app). Missing stays missing: null, never 0.

export const FITNESS_VERSION = 1;
export const FITNESS_WEIGHTS = { endurance: 0.65, strength: 0.35 } as const;

type Points = readonly (readonly [number, number])[];

/** Linear between points, clamped at both ends (same as interp() in scores.ts). */
function interp(value: number, points: Points): number {
  if (value <= points[0][0]) return points[0][1];
  for (let i = 1; i < points.length; i++) {
    const [x0, y0] = points[i - 1], [x1, y1] = points[i];
    if (value <= x1) return x1 === x0 ? y1 : y0 + ((value - x0) * (y1 - y0)) / (x1 - x0);
  }
  return points[points.length - 1][1];
}

const addDays = (day: string, n: number) => {
  const [y, m, d] = day.split("-").map(Number);
  return new Date(Date.UTC(y, m - 1, d + n)).toISOString().slice(0, 10);
};

/** Whole years on `day` (same rule as the coach's age_on). */
export function ageOn(birth: string, day: string): number {
  const [by, bm, bd] = birth.split("-").map(Number);
  const [y, m, d] = day.split("-").map(Number);
  return y - by - (m < bm || (m === bm && d < bd) ? 1 : 0);
}

// ---------------------------------------------------------------- endurance

/** Percentiles of the FRIEND columns. */
export const FRIEND_PCTS = [5, 10, 25, 50, 75, 90, 95] as const;
/** FRIEND registry, men, treadmill (Kaminsky et al. 2015, PMC4919021): VO2max (ml/kg/min) at each percentile. */
export const FRIEND_MEN: { from: number; to: number; vo2: number[] }[] = [
  { from: 20, to: 29, vo2: [29.0, 32.1, 40.1, 48.0, 55.2, 61.8, 66.3] },
  { from: 30, to: 39, vo2: [27.2, 30.2, 35.9, 42.4, 49.2, 56.5, 59.8] },
];
/** Newest running estimate older than this → no endurance score. */
export const ENDURANCE_MAX_AGE_DAYS = 60;
/** The endurance part uses the median of this many newest rows. */
export const ENDURANCE_ROWS = 3;

/** VO2max → percentile among men of the same age group, 5–95; null outside the table's ages. */
export function endurancePct(vo2: number, age: number): number | null {
  const band = FRIEND_MEN.find((b) => age >= b.from && age <= b.to);
  if (!band) return null;
  return interp(vo2, band.vo2.map((v, i) => [v, FRIEND_PCTS[i]] as const));
}

/** A fitness_inputs row: the coach's columns (`resilio app fitness`) and/or Garmin's VO2max (phase 4, morning sync). */
export interface FitnessRow {
  day: string;
  vdot: number | null;
  confidence: string | null;
  source: string | null; // coach_estimate
  race_distance: string | null; // 5k | 10k | half_marathon | marathon
  race_time_s: number | null;
  max_hr: number | null;
  max_hr_day: string | null;
  /** Garmin's VO2max of the day (null or absent = none). */
  vo2max?: number | null;
}

export type EnduranceWhy = "no_rows" | "no_age" | "age" | "old" | null;

const median = (v: number[]) => {
  const s = [...v].sort((a, b) => a - b), m = s.length >> 1;
  return s.length % 2 ? s[m] : (s[m - 1] + s[m]) / 2;
};
const upTo = (rows: readonly FitnessRow[], day: string) =>
  rows.filter((r) => r.day <= day).sort((a, b) => (a.day < b.day ? -1 : a.day > b.day ? 1 : 0));

const hasGarmin = (r: FitnessRow) => r.vo2max !== null && r.vo2max !== undefined;
const hasCoach = (r: FitnessRow) => r.vdot !== null && r.vdot !== undefined;
/** The day Fitness switched to Garmin (its first VO2max), or null. One source, one switch: from then on Garmin's
 *  values are used and kept, never the coach's estimate again. */
export const garminSince = (rows: readonly FitnessRow[]) =>
  rows.filter(hasGarmin).reduce<string | null>((a, r) => (a === null || r.day < a ? r.day : a), null);

/** The endurance part on `day`: the median of the last 3 values, vs men of the athlete's age on that day. The values
 *  are Garmin's once it has sent one by that day (kept however old), else the coach's estimates (none past 60 days). */
export function endurance(rows: readonly FitnessRow[], birth: string | null, day: string): { score: number | null; vo2: number | null; why: EnduranceWhy } {
  const garmin = upTo(rows, day).filter(hasGarmin);
  const past = garmin.length ? garmin : upTo(rows, day).filter(hasCoach);
  if (!past.length) return { score: null, vo2: null, why: "no_rows" };
  if (!garmin.length && past[past.length - 1].day < addDays(day, -ENDURANCE_MAX_AGE_DAYS)) return { score: null, vo2: null, why: "old" };
  const vo2 = median(past.slice(-ENDURANCE_ROWS).map((r) => Number(garmin.length ? r.vo2max : r.vdot)));
  if (!birth) return { score: null, vo2, why: "no_age" };
  const score = endurancePct(vo2, ageOn(birth, day));
  return score === null ? { score: null, vo2, why: "age" } : { score, vo2, why: null };
}

// ---------------------------------------------------------------- strength

export type Area = "leg" | "press" | "pull";
export const AREA_LIST: Area[] = ["leg", "press", "pull"];
export type LiftKey = "back_squat" | "deadlift" | "romanian_deadlift" | "leg_press" | "bench" | "shoulder_press" | "row" | "lat_pulldown";

/** Body weights (kg) of the Strength Level columns, and the percentiles of each cell's five levels. */
export const STRENGTH_BODY_KG = [60, 70, 80, 90, 100] as const;
export const STRENGTH_PCTS = [5, 20, 50, 80, 95] as const;

/** One-rep max (kg) at the 5th/20th/50th/80th/95th percentile of people who log lifts on Strength Level,
 *  one row per body weight of STRENGTH_BODY_KG (strengthlevel.com, read 2026-12-24). */
export const STRENGTH_TABLE: Record<LiftKey, number[][]> = {
  back_squat: [[49, 71, 98, 129, 162], [62, 86, 116, 149, 185], [75, 101, 132, 168, 206], [87, 115, 148, 186, 226], [98, 128, 163, 203, 244]],
  deadlift: [[61, 86, 117, 153, 191], [75, 103, 137, 175, 216], [89, 119, 155, 196, 239], [102, 134, 172, 215, 260], [114, 148, 188, 232, 279]],
  romanian_deadlift: [[43, 65, 93, 127, 163], [54, 79, 110, 145, 184], [65, 92, 125, 163, 203], [75, 104, 139, 179, 221], [85, 115, 152, 194, 238]],
  leg_press: [[71, 115, 173, 242, 319], [90, 139, 202, 277, 359], [109, 162, 230, 309, 395], [127, 184, 255, 338, 429], [144, 205, 280, 366, 460]],
  bench: [[37, 53, 72, 95, 119], [47, 64, 85, 110, 136], [56, 75, 98, 124, 151], [65, 85, 109, 137, 165], [73, 95, 120, 149, 179]],
  shoulder_press: [[21, 32, 45, 62, 79], [27, 39, 54, 72, 90], [33, 46, 62, 81, 101], [38, 53, 70, 90, 111], [44, 59, 77, 98, 120]],
  row: [[31, 46, 65, 87, 111], [40, 56, 77, 101, 127], [48, 66, 88, 114, 141], [56, 75, 99, 125, 154], [63, 84, 108, 136, 166]],
  lat_pulldown: [[35, 50, 69, 90, 113], [42, 57, 77, 99, 123], [47, 64, 85, 108, 133], [52, 70, 92, 116, 142], [57, 76, 98, 123, 150]],
};

/** The only exercises that count, by exercise bank id (shown to the athlete 2026-12-27). Dumbbell, Smith, seated and
 *  plate-machine variants need their own tables: never scored with these. */
export const STRENGTH_LIFTS: Record<string, { name: string; area: Area; lift: LiftKey }> = {
  D04AC939: { name: "Back Squat (Barbell)", area: "leg", lift: "back_squat" },
  C6272009: { name: "Deadlift (Barbell)", area: "leg", lift: "deadlift" },
  "2B4B7310": { name: "Romanian Deadlift (Barbell)", area: "leg", lift: "romanian_deadlift" },
  C7973E0E: { name: "Leg Press (Machine)", area: "leg", lift: "leg_press" },
  "79D0BB3A": { name: "Bench Press (Barbell)", area: "press", lift: "bench" },
  "7B8D84E8": { name: "Overhead Press (Barbell)", area: "press", lift: "shoulder_press" },
  "073032BB": { name: "Standing Military Press (Barbell)", area: "press", lift: "shoulder_press" },
  "55E6546F": { name: "Bent Over Row (Barbell)", area: "pull", lift: "row" },
  "6A6C31A5": { name: "Lat Pulldown (Cable)", area: "pull", lift: "lat_pulldown" },
};

/** Days of lifts the strength part looks at (8 weeks, the day included). */
export const STRENGTH_WINDOW_DAYS = 56;
export const MIN_REPS = 1;
export const MAX_REPS = 12;

/** One-rep max estimate, as e1rm() in resilio/core/lifting/analysis.py. */
export const oneRm = (weightKg: number, reps: number) => weightKg * (1 + reps / 30);

/** One-rep max → percentile 5–95 for a lift at a body weight (both linear, body weight clamped to 60–100 kg). */
export function liftScore(lift: LiftKey, oneRmKg: number, bodyKg: number): number {
  const t = STRENGTH_TABLE[lift];
  const levels = STRENGTH_PCTS.map((_, j) => interp(bodyKg, STRENGTH_BODY_KG.map((bw, i) => [bw, t[i][j]] as const)));
  return interp(oneRmKg, levels.map((kg, j) => [kg, STRENGTH_PCTS[j]] as const));
}

/** The fields of a log the strength part reads (a SessionLog fits). */
export interface FitLog {
  id: string;
  date: string;
  status: string;
  deleted: boolean;
  payload: {
    exercises?: {
      template_id: string | null; title: string; section?: string | null;
      sets: { type?: string; done?: boolean; weight_kg?: number | null; reps?: number | null }[];
    }[];
  };
}
/** Exercise → bank id (by id, else by name or alias), or null. */
export type Resolve = (templateId: string | null | undefined, title: string) => string | null;

interface Lift { day: string; area: Area; lift: LiftKey; oneRm: number }

/** Every counted lift: finished working sets of 1–12 reps with a weight, outside warm-up and cool-down. */
function lifts(logs: readonly FitLog[], resolve: Resolve): Lift[] {
  const out: Lift[] = [];
  for (const l of logs) {
    if (l.deleted || l.status !== "done") continue;
    for (const e of l.payload?.exercises ?? []) {
      if (e.section === "warmup" || e.section === "cooldown") continue;
      const def = STRENGTH_LIFTS[resolve(e.template_id, e.title) ?? ""];
      if (!def) continue;
      for (const s of e.sets ?? []) {
        const w = s.weight_kg ?? 0, r = s.reps ?? 0;
        if (!s.done || s.type === "warmup" || w <= 0 || r < MIN_REPS || r > MAX_REPS) continue;
        out.push({ day: l.date, area: def.area, lift: def.lift, oneRm: oneRm(w, r) });
      }
    }
  }
  return out;
}

export interface AreaScore { score: number; old: boolean; day: string }
export type Areas = Record<Area, AreaScore | null>;

function areaScores(all: Lift[], bodyKg: number | null, day: string): Areas {
  const out: Areas = { leg: null, press: null, pull: null };
  if (bodyKg === null) return out;
  for (const area of AREA_LIST) {
    const mine = all.filter((x) => x.area === area && x.day <= day);
    if (!mine.length) continue;
    const from = addDays(day, -STRENGTH_WINDOW_DAYS);
    const recent = mine.filter((x) => x.day > from);
    // nothing in the last 8 weeks: the score of the 8 weeks ending on the area's last lift, marked old
    const last = mine.reduce((a, x) => (x.day > a ? x.day : a), mine[0].day);
    const use = recent.length ? recent : mine.filter((x) => x.day > addDays(last, -STRENGTH_WINDOW_DAYS));
    out[area] = {
      score: Math.max(...use.map((x) => liftScore(x.lift, x.oneRm, bodyKg))),
      old: !recent.length,
      day: use.reduce((a, x) => (x.day > a ? x.day : a), use[0].day),
    };
  }
  return out;
}

/** Leg, press and pull on `day` at a body weight (null weight → nothing can be scored). */
export function strengthAreas(logs: readonly FitLog[], resolve: Resolve, bodyKg: number | null, day: string): Areas {
  return areaScores(lifts(logs, resolve), bodyKg, day);
}

/** The average of leg, press and pull; null when one was never done. */
export function strengthScore(a: Areas): number | null {
  if (!a.leg || !a.press || !a.pull) return null;
  return (a.leg.score + a.press.score + a.pull.score) / 3;
}

/** Newest body weight on or before `day`; before the first one, the first one. */
export function weightOn(weights: readonly { day: string; kg: number }[], day: string): number | null {
  if (!weights.length) return null;
  const s = [...weights].sort((a, b) => (a.day < b.day ? -1 : 1));
  const past = s.filter((w) => w.day <= day);
  return Number((past.length ? past[past.length - 1] : s[0]).kg);
}

// ---------------------------------------------------------------- score and window

export const fitnessScore = (endurance: number | null, strength: number | null) =>
  endurance === null || strength === null ? null
    : Math.round(FITNESS_WEIGHTS.endurance * endurance + FITNESS_WEIGHTS.strength * strength);

export interface FitnessInput {
  rows: FitnessRow[];
  birth: string | null;
  weights: { day: string; kg: number }[];
  logs: FitLog[];
  resolve: Resolve;
}

export const TREND_WEEKS = 12;
export const TREND_MIN_POINTS = 3;
export const CHANGE_DAYS = 28;
export const BALANCED_POINTS = 5;

export interface FitnessView {
  score: number | null;
  endurance: number | null;
  strength: number | null;
  areas: Areas;
  /** What stops a score, in the handoff's order. */
  missing: string[];
  sentence: string | null;
  /** Score minus the score 28 days earlier; null when either is missing. */
  change: number | null;
  /** One point a week over 12 weeks, from the first fitness_inputs row on. */
  trend: { day: string; score: number | null }[];
  trendNote: string | null;
  now: {
    race: { label: string; time: string; day: string } | null;
    vo2: { value: number; day: string; estimated: boolean } | null;
    maxHr: { bpm: number; day: string } | null;
  };
}

const MSG = {
  age: "Add your age in Profile.",
  weight: "Add your body weight in Profile.",
  lifts: "Log a leg, a press and a pull lift.",
  rows: "Your coach hasn't sent a running estimate yet.",
  noComparison: "No comparison for your age yet.",
  old: `Your coach's running estimate is more than ${ENDURANCE_MAX_AGE_DAYS} days old.`,
};

function scoreOn(input: FitnessInput, all: Lift[], day: string) {
  const e = endurance(input.rows, input.birth, day);
  const areas = areaScores(all, weightOn(input.weights, day), day);
  const s = strengthScore(areas);
  return { e, areas, s, score: fitnessScore(e.score, s) };
}

export const raceLabel = (distance: string) =>
  ({ "5k": "5 km time", "10k": "10 km time", half_marathon: "Half marathon time", marathon: "Marathon time" }[distance] ?? "Race time");

export function fmtRaceTime(secs: number): string {
  const s = Math.round(secs), h = Math.floor(s / 3600), m = Math.floor((s % 3600) / 60), r = s % 60;
  const p = (n: number) => String(n).padStart(2, "0");
  return h ? `${h}:${p(m)}:${p(r)}` : `${m}:${p(r)}`;
}

export function fitnessView(input: FitnessInput, today: string): FitnessView {
  const all = lifts(input.logs, input.resolve);
  const t = scoreOn(input, all, today);

  const missing: string[] = [];
  if (!input.birth) missing.push(MSG.age);
  if (!input.weights.length) missing.push(MSG.weight);
  const done = new Set(all.filter((x) => x.day <= today).map((x) => x.area));
  if (AREA_LIST.some((a) => !done.has(a))) missing.push(MSG.lifts);
  if (t.e.why === "no_rows") missing.push(MSG.rows);
  else if (t.e.why === "old") missing.push(MSG.old);
  else if (t.e.why === "age") missing.push(MSG.noComparison);

  let sentence: string | null = null;
  if (t.e.score !== null && t.s !== null) {
    const e = Math.round(t.e.score), s = Math.round(t.s);
    sentence = Math.abs(e - s) <= BALANCED_POINTS ? "Endurance and strength are balanced."
      : e < s ? "Your endurance has the most room to grow." : "Your strength has the most room to grow.";
  }

  // the trend and the change start again on the day of the switch to Garmin
  const since = garminSince(upTo(input.rows, today));
  const back = addDays(today, -CHANGE_DAYS);
  const before = t.score === null || (since !== null && back < since) ? null : scoreOn(input, all, back).score;
  const first = since ?? upTo(input.rows, today).filter(hasCoach)[0]?.day ?? null;
  const trend: FitnessView["trend"] = [];
  if (first) {
    for (let k = TREND_WEEKS - 1; k >= 0; k--) {
      const day = addDays(today, -7 * k);
      if (day >= first) trend.push({ day, score: k === 0 ? t.score : scoreOn(input, all, day).score });
    }
  }
  const points = trend.filter((p) => p.score !== null).length;

  const past = upTo(input.rows, today);
  const newest = <K extends keyof FitnessRow>(k: K) => [...past].reverse().find((r) => r[k] !== null && r[k] !== undefined);
  const raceRow = newest("race_time_s"), hrRow = newest("max_hr");
  const vo2Row = since !== null ? newest("vo2max") : newest("vdot");

  return {
    score: t.score,
    endurance: t.e.score,
    strength: t.s,
    areas: t.areas,
    missing,
    sentence,
    change: t.score !== null && before !== null ? t.score - before : null,
    trend,
    trendNote: points < TREND_MIN_POINTS ? "Your trend shows after 3 weeks." : null,
    now: {
      race: raceRow ? { label: raceLabel(raceRow.race_distance ?? "10k"), time: fmtRaceTime(Number(raceRow.race_time_s)), day: raceRow.day } : null,
      vo2: vo2Row ? since !== null
        ? { value: Math.round(Number(vo2Row.vo2max)), day: vo2Row.day, estimated: false }
        : { value: Math.round(Number(vo2Row.vdot)), day: vo2Row.day, estimated: true } : null,
      maxHr: hrRow ? { bpm: Number(hrRow.max_hr), day: hrRow.max_hr_day ?? hrRow.day } : null,
    },
  };
}
