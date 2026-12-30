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

/** One row per day (each normaliser emits a single grp): the last row wins, sorted by day. */
const lastPerDay = (rows: RawRow[]): RawRow[] =>
  [...new Map(rows.map((r) => [r.day, r] as const)).values()].sort((a, b) => (a.day < b.day ? -1 : a.day > b.day ? 1 : 0));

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
  return lastPerDay(out);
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
  return lastPerDay(out);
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
  return lastPerDay(out);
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
  return lastPerDay(out);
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

/** A day as a flat record: `{ day, hrv: 58, ... }` (missing fields absent). */
export type FlatDay = { day: string; [field: string]: unknown };

export type Normal =
  | { state: "building"; nights: number; need: number; today: number | null }
  | { state: "ready"; nights: number; median: number; today: number | null; delta: number | null };
export type HrvNormal = Normal;

/** `field` on `onDay` vs the median of its values in the `window` calendar days before; "ready" from `need`
 *  values. Missing days are skipped, never 0. Replaced by slice-3 baselines. */
export function normalOf(days: readonly FlatDay[], field: string, onDay: string, window = 28, need = 7): Normal {
  const start = new Date(Date.parse(`${onDay}T00:00:00Z`) - window * 864e5).toISOString().slice(0, 10);
  const prior = days.filter((d) => d.day >= start && d.day < onDay && isNum(d[field])).map((d) => d[field] as number).sort((a, b) => a - b);
  const t = days.find((d) => d.day === onDay)?.[field];
  const today = isNum(t) ? t : null;
  if (prior.length < need) return { state: "building", nights: prior.length, need, today };
  const mid = Math.floor(prior.length / 2);
  const median = prior.length % 2 ? prior[mid] : (prior[mid - 1] + prior[mid]) / 2;
  return { state: "ready", nights: prior.length, median, today, delta: today === null ? null : Math.round((today - median) * 10) / 10 };
}

/** Last night's HRV vs its normal (see normalOf). */
export function hrvNormal(days: readonly { day: string; hrv?: number | null }[], onDay: string, window = 28, need = 7): HrvNormal {
  return normalOf(days as readonly FlatDay[], "hrv", onDay, window, need);
}

// ---------------------------------------------------------------- handler

export const POLAR_API = "https://www.polaraccesslink.com/v3";
export const INTERVALS_API = "https://intervals.icu/api/v1";
export const THROTTLE_MS = 15 * 60e3;
const INTERVALS_DAYS = 15;
const RECONNECT = "sign in again in the app (Profile → Polar) or with `resilio polar auth url`";

export interface StateRow { source: Source; last_attempt_at: string | null; last_success_at: string | null; last_error: string | null }
export interface DayRow { day: string; vals: Vals; src: Record<string, Source>; rejected: Record<string, Rejection[]>; resolved_at: string }
export interface WellnessStore {
  polarToken: () => Promise<string | null>;
  state: () => Promise<StateRow[]>;
  upsertRaw: (rows: RawRow[]) => Promise<void>;
  rawFor: (days: string[] | "all") => Promise<RawRow[]>;
  upsertDays: (rows: DayRow[]) => Promise<void>;
  saveState: (row: StateRow) => Promise<void>;
}
export interface WellnessDeps {
  fetch: typeof fetch;
  now: () => Date;
  store: WellnessStore;
  /** Intervals.icu API key + athlete id (function secrets); null when not set up. */
  intervals: { key: string; athleteId: string } | null;
}
export interface WellnessRequest { force?: boolean; rebuild?: "all" }
export interface SourceResult { ok: boolean; days: number; error?: string }

class SourceError extends Error {
  constructor(readonly kind: string, message: string) { super(message); }
}

async function getJson(deps: WellnessDeps, url: string, headers: Record<string, string>): Promise<unknown | null> {
  let res: Response;
  try {
    res = await deps.fetch(url, { headers: { Accept: "application/json", ...headers } });
  } catch {
    throw new SourceError("network", "provider unreachable");
  }
  if (res.status === 204 || res.status === 404) return null;
  if (res.status === 401 || res.status === 403) throw new SourceError("auth", "token rejected");
  if (res.status === 429) throw new SourceError("rate_limit", "rate limited, retry later");
  if (res.status !== 200) throw new SourceError("network", `provider returned ${res.status}`);
  try { return await res.json(); } catch { throw new SourceError("schema", "response is not JSON"); }
}

function listOf(data: unknown, key: string | null): unknown[] {
  if (data === null) return [];
  const rows = key === null ? data : isObj(data) ? data[key] : undefined;
  if (!Array.isArray(rows)) throw new SourceError("schema", `unexpected shape${key ? ` (${key})` : ""}`);
  return rows;
}

async function fetchPolar(deps: WellnessDeps, fetchedAt: string): Promise<RawRow[]> {
  const token = await deps.store.polarToken();
  if (!token) throw new SourceError("config", `Polar isn't connected: ${RECONNECT}`);
  const h = { Authorization: `Bearer ${token}` };
  try {
    const nights = listOf(await getJson(deps, `${POLAR_API}/users/sleep`, h), "nights");
    const recharges = listOf(await getJson(deps, `${POLAR_API}/users/nightly-recharge`, h), "recharges");
    const acts = listOf(await getJson(deps, `${POLAR_API}/users/activities`, h), null);
    return [...normalizePolarNights(nights, fetchedAt), ...normalizePolarRecharges(recharges, fetchedAt),
      ...normalizePolarActivities(acts, fetchedAt)];
  } catch (e) {
    if (e instanceof SourceError && e.kind === "auth") throw new SourceError("auth", `Polar token rejected: ${RECONNECT}`);
    throw e;
  }
}

async function fetchIntervals(deps: WellnessDeps, fetchedAt: string): Promise<RawRow[]> {
  if (!deps.intervals) throw new SourceError("config", "Intervals.icu is not set up on the server");
  // newest = UTC today + 1: athletes ahead of UTC still get their local "today" (a future `newest` is accepted).
  const newest = new Date(Date.parse(`${fetchedAt.slice(0, 10)}T00:00:00Z`) + 864e5).toISOString().slice(0, 10);
  const oldest = new Date(Date.parse(`${newest}T00:00:00Z`) - INTERVALS_DAYS * 864e5).toISOString().slice(0, 10);
  const auth = `Basic ${btoa(`API_KEY:${deps.intervals.key}`)}`;
  const url = `${INTERVALS_API}/athlete/${encodeURIComponent(deps.intervals.athleteId)}/wellness?oldest=${oldest}&newest=${newest}`;
  return normalizeIntervals(listOf(await getJson(deps, url, { Authorization: auth }), null), fetchedAt);
}

/** Fetch + resolve. `privileged`: cron secret or service role (no throttle, may rebuild all); `force` does not lift the throttle for others. */
export async function runWellness(req: WellnessRequest, deps: WellnessDeps, opts: { privileged: boolean }): Promise<{ status: number; body: unknown }> {
  if (req.rebuild === "all" && !opts.privileged) return { status: 403, body: { error: "forbidden", message: "Rebuild is server-only." } };
  const now = deps.now();
  const stamp = now.toISOString();
  if (!opts.privileged) {
    const state = await deps.store.state();
    const fresh = SOURCES.every((s) => {
      const at = state.find((x) => x.source === s)?.last_attempt_at;
      return at ? now.getTime() - Date.parse(at) < THROTTLE_MS : false;
    });
    if (fresh) return { status: 200, body: { throttled: true, state } };
  }
  const sources: Record<string, SourceResult> = {};
  const touched = new Set<string>();
  for (const [name, fetcher] of [["polar", fetchPolar], ["intervals", fetchIntervals]] as const) {
    let row: StateRow;
    try {
      const rows = await fetcher(deps, stamp);
      if (rows.length) await deps.store.upsertRaw(rows);
      rows.forEach((r) => touched.add(r.day));
      sources[name] = { ok: true, days: new Set(rows.map((r) => r.day)).size };
      row = { source: name, last_attempt_at: stamp, last_success_at: stamp, last_error: null };
    } catch (e) {
      const kind = e instanceof SourceError ? e.kind : "internal";
      const msg = e instanceof SourceError ? e.message : (e as Error)?.constructor?.name ?? "Error";
      sources[name] = { ok: false, days: 0, error: `${kind}: ${msg}` };
      const prev = (await deps.store.state()).find((x) => x.source === name);
      row = { source: name, last_attempt_at: stamp, last_success_at: prev?.last_success_at ?? null, last_error: `${kind}: ${msg}` };
    }
    await deps.store.saveState(row);
  }
  const raw = await deps.store.rawFor(req.rebuild === "all" ? "all" : [...touched]);
  const byDay = new Map<string, RawRow[]>();
  for (const r of raw) byDay.set(r.day, [...(byDay.get(r.day) ?? []), r]);
  const dayRows: DayRow[] = [];
  for (const [day, rows] of byDay) {
    const res = resolveDay(rows);
    if (res) dayRows.push({ day, ...res, resolved_at: stamp });
  }
  if (dayRows.length) await deps.store.upsertDays(dayRows);
  return { status: 200, body: { sources, resolved_days: dayRows.length, synced_at: stamp } };
}
