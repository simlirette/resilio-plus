// Wellness core shared by the `wellness` Edge Function (index.ts wires Deno + Supabase) and the app:
// Polar AccessLink / Intervals.icu rows → raw records, one value per field per day (priority,
// plausibility bounds, provenance), HRV vs the athlete's normal, and the fetch/resolve handler.
// No Deno or Supabase imports here, so it runs under Vitest with fakes.

export type Source = "polar" | "intervals";
export const SOURCES: Source[] = ["polar", "intervals"];
export type Grp = "sleep" | "nightly_recharge" | "activity" | "wellness";
export type Vals = Record<string, number>;

export interface RawRow {
  source: Source; day: string; grp: Grp; vals: Vals;
  provider_id: string | null; device: string | null; fetched_at: string | null;
}
export interface Rejection { value: unknown; source: Source; reason: string }
export interface DayResolved { vals: Vals; src: Record<string, Source>; rejected: Record<string, Rejection[]> }

/** field → unit + origin (measured sensor value or a vendor score). */
export const FIELDS: Record<string, { unit: string; origin: "measured" | "provider_derived" }> = {
  hrv: { unit: "ms", origin: "measured" },
  avgSleepingHR: { unit: "bpm", origin: "measured" },
  restingHR: { unit: "bpm", origin: "measured" },
  sleepSecs: { unit: "s", origin: "measured" },
  lightSecs: { unit: "s", origin: "measured" },
  deepSecs: { unit: "s", origin: "measured" },
  remSecs: { unit: "s", origin: "measured" },
  interruptionSecs: { unit: "s", origin: "measured" },
  sleepScore: { unit: "1-100", origin: "provider_derived" },
  breathingRate: { unit: "breaths/min", origin: "measured" },
  ansCharge: { unit: "-10..10", origin: "provider_derived" },
  rechargeStatus: { unit: "1-6", origin: "provider_derived" },
  steps: { unit: "steps", origin: "measured" },
  activeKcal: { unit: "kcal", origin: "provider_derived" },
  vo2max: { unit: "ml/kg/min", origin: "provider_derived" },
};

const POLAR_FIRST: Source[] = ["polar", "intervals"];
export const DEFAULT_PRIORITY: Record<string, Source[]> = {
  ...Object.fromEntries([
    "hrv", "avgSleepingHR", "sleepSecs", "lightSecs", "deepSecs", "remSecs", "interruptionSecs",
    "sleepScore", "breathingRate", "ansCharge", "rechargeStatus", "steps", "activeKcal",
  ].map((f) => [f, POLAR_FIRST])),
  restingHR: ["intervals"],
  vo2max: ["intervals"],
};

export const BOUNDS: Record<string, [number, number]> = {
  restingHR: [30, 100], avgSleepingHR: [30, 110], hrv: [5, 250], sleepSecs: [3600, 57600],
  breathingRate: [6, 30], sleepScore: [0, 100], steps: [1, 100000], vo2max: [20, 90],
  ansCharge: [-10, 10], rechargeStatus: [1, 6],
};

const SLEEP_FIELDS: Record<string, string> = {
  light_sleep: "lightSecs", deep_sleep: "deepSecs", rem_sleep: "remSecs",
  sleep_score: "sleepScore", total_interruption_duration: "interruptionSecs",
};
const RECHARGE_FIELDS: Record<string, string> = {
  heart_rate_variability_avg: "hrv", heart_rate_avg: "avgSleepingHR", breathing_rate_avg: "breathingRate",
  ans_charge: "ansCharge", nightly_recharge_status: "rechargeStatus",
};
const ACTIVITY_FIELDS: Record<string, string> = { steps: "steps", active_calories: "activeKcal" };
const INTERVALS_FIELDS = ["restingHR", "hrv", "sleepSecs", "sleepScore", "avgSleepingHR", "vo2max", "steps"];

type Obj = Record<string, unknown>;
const isObj = (v: unknown): v is Obj => typeof v === "object" && v !== null && !Array.isArray(v);
const isNum = (v: unknown): v is number => typeof v === "number" && Number.isFinite(v);

/** "YYYY-MM-DD" from the first 10 chars when it is a real calendar date, else null. */
export function day10(v: unknown): string | null {
  const s = String(v ?? "").slice(0, 10);
  if (!/^\d{4}-\d{2}-\d{2}$/.test(s)) return null;
  const t = Date.parse(`${s}T00:00:00Z`);
  return Number.isNaN(t) || new Date(t).toISOString().slice(0, 10) !== s ? null : s;
}

function pick(row: Obj, map: Record<string, string>): Vals {
  const out: Vals = {};
  for (const [src, dst] of Object.entries(map)) {
    const v = row[src];
    if (v !== null && v !== undefined) out[dst] = v as number;
  }
  return out;
}

const record = (source: Source, day: string, grp: Grp, vals: Vals, fetchedAt: string, providerId: string | null,
  device: string | null): RawRow => ({ source, day, grp, vals, provider_id: providerId, device, fetched_at: fetchedAt });

/** Polar `date` is the local wake-up date (verified 2026-12-07 against Intervals.icu). */
export function normalizePolarNights(rows: unknown[], fetchedAt: string): RawRow[] {
  const out: RawRow[] = [];
  for (const row of rows) {
    if (!isObj(row)) continue;
    const day = day10(row.date);
    if (!day) continue;
    const vals = pick(row, SLEEP_FIELDS);
    const stages = [row.light_sleep, row.deep_sleep, row.rem_sleep];
    if (stages.every(isNum)) vals.sleepSecs = (stages as number[]).reduce((a, b) => a + b, 0);
    if (Object.keys(vals).length) {
      out.push(record("polar", day, "sleep", vals, fetchedAt, `sleep:${row.date}`, typeof row.device_id === "string" ? row.device_id : null));
    }
  }
  return out;
}

export function normalizePolarRecharges(rows: unknown[], fetchedAt: string): RawRow[] {
  const out: RawRow[] = [];
  for (const row of rows) {
    if (!isObj(row)) continue;
    const day = day10(row.date);
    if (!day) continue;
    const vals = pick(row, RECHARGE_FIELDS);
    if (Object.keys(vals).length) out.push(record("polar", day, "nightly_recharge", vals, fetchedAt, `recharge:${row.date}`, null));
  }
  return out;
}

/** /users/activities is a bare list with no `date`: the day is the local date of `start_time`. */
export function normalizePolarActivities(rows: unknown[], fetchedAt: string): RawRow[] {
  const out: RawRow[] = [];
  for (const row of rows) {
    if (!isObj(row)) continue;
    const day = day10(row.start_time);
    if (!day) continue;
    const vals = pick(row, ACTIVITY_FIELDS);
    if (Object.keys(vals).length) out.push(record("polar", day, "activity", vals, fetchedAt, `activity:${day}`, null));
  }
  return out;
}

export function normalizeIntervals(rows: unknown[], fetchedAt: string): RawRow[] {
  const out: RawRow[] = [];
  for (const row of rows) {
    if (!isObj(row)) continue;
    const day = day10(row.id);
    if (!day) continue;
    const vals: Vals = {};
    for (const f of INTERVALS_FIELDS) if (row[f] !== null && row[f] !== undefined) vals[f] = row[f] as number;
    if (Object.keys(vals).length) out.push(record("intervals", day, "wellness", vals, fetchedAt, null, null));
  }
  return out;
}

export function reason(field: string, value: unknown, bounds: Record<string, [number, number]> = BOUNDS): string | null {
  if (typeof value !== "number" || Number.isNaN(value)) return "not a number";
  const b = bounds[field];
  if (b && !(value >= b[0] && value <= b[1])) return `outside ${b[0]}-${b[1]}`;
  return null;
}

/** One day: the first plausible value per field in priority order. Null when nothing at all. */
export function resolveDay(rows: Pick<RawRow, "source" | "vals">[], priority: Record<string, Source[]> = DEFAULT_PRIORITY,
  bounds: Record<string, [number, number]> = BOUNDS): DayResolved | null {
  const flat: Partial<Record<Source, Obj>> = {};
  for (const r of rows) {
    const f = (flat[r.source] ??= {});
    for (const [k, v] of Object.entries(r.vals ?? {})) if (v !== null && v !== undefined && !(k in f)) f[k] = v;
  }
  const out: DayResolved = { vals: {}, src: {}, rejected: {} };
  for (const [field, order] of Object.entries(priority)) {
    for (const source of order) {
      const value = flat[source]?.[field];
      if (value === null || value === undefined) continue;
      const why = reason(field, value, bounds);
      if (why) { (out.rejected[field] ??= []).push({ value, source, reason: why }); continue; }
      out.vals[field] = value as number;
      out.src[field] = source;
      break;
    }
  }
  return Object.keys(out.src).length || Object.keys(out.rejected).length ? out : null;
}

export type HrvNormal =
  | { state: "building"; nights: number; need: number; today: number | null }
  | { state: "ready"; nights: number; median: number; today: number | null; delta: number | null };

/** Last night vs the median of the 28 nights before it; "ready" from 7 nights. Replaced by slice-3 baselines. */
export function hrvNormal(days: { day: string; hrv?: number | null }[], onDay: string, window = 28, need = 7): HrvNormal {
  const start = new Date(Date.parse(`${onDay}T00:00:00Z`) - window * 864e5).toISOString().slice(0, 10);
  const prior = days.filter((d) => d.day >= start && d.day < onDay && isNum(d.hrv)).map((d) => d.hrv as number).sort((a, b) => a - b);
  const t = days.find((d) => d.day === onDay)?.hrv;
  const today = isNum(t) ? t : null;
  if (prior.length < need) return { state: "building", nights: prior.length, need, today };
  const mid = Math.floor(prior.length / 2);
  const median = prior.length % 2 ? prior[mid] : (prior[mid - 1] + prior[mid]) / 2;
  return { state: "ready", nights: prior.length, median, today, delta: today === null ? null : Math.round((today - median) * 10) / 10 };
}
