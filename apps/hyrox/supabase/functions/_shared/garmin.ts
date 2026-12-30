// Garmin Personal API for the `connections` and `wellness` Edge Functions (docs/design/hyrox-ui/scores/
// phase-4-connections.md, part B). Addresses from Garmin's own reference client (github.com/garmin/
// connect-personal-api-python): the Personal API key is swapped for a 24-hour token (POST TOKEN_PATH,
// `Authorization: ApiKey <key>`, the answer is the token as text); VO2max = GET VO2_PATH with `Bearer <token>`.
// Pure and import-free (Deno and Vitest). A key or a token is never returned, logged or put in an error.

export const GARMIN_BASE = "https://personal.connectapi.garmin.com";
export const TOKEN_PATH = "/personalapitoken-service/personal-api/personal-api-key/token";
export const VO2_PATH = "/metrics-service/metrics/maxmet/daily";
/** Days asked per request (Garmin documents no limit; 30 worked in the part A probe). */
export const CHUNK_DAYS = 30;
/** History brought in when connecting, and the window re-read every morning. */
export const CONNECT_DAYS = 90;
export const SYNC_DAYS = 14;
export const KEY_MAX_LENGTH = 2000;

export const GARMIN_MSG = {
  bad_key: "This key doesn't work. Create a new one and try again.",
  no_answer: "Garmin didn't answer. Try again later.",
  rate_limited: "Garmin asks to slow down. Try again in a few minutes.",
  expired: "Your Garmin key has expired. Create a new one.",
} as const;
type Fail = "bad_key" | "no_answer" | "rate_limited";

type FetchLike = (url: string, init?: { method?: string; headers?: Record<string, string> }) => Promise<Response>;

/** The provider_keys row of Garmin, as the function reads it. */
export interface GarminKeyRow { secret: string; last_ok_at: string | null; last_error_kind: string | null }
export interface GarminStore {
  getKey(): Promise<GarminKeyRow | null>;
  saveKey(secret: string, now: string): Promise<void>;
  markOk(now: string): Promise<void>;
  markError(kind: string): Promise<void>;
  deleteKey(): Promise<void>;
  /** fitness_inputs (athlete_id, day) → vo2max only; the coach's columns of the day stay. */
  upsertVo2(rows: { day: string; vo2max: number }[]): Promise<void>;
}
export interface GarminDeps { fetch: FetchLike; store: GarminStore; now: () => Date }

const iso = (d: Date) => d.toISOString().slice(0, 10);
const addDays = (day: string, n: number) => {
  const [y, m, d] = day.split("-").map(Number);
  return new Date(Date.UTC(y, m - 1, d + n)).toISOString().slice(0, 10);
};

async function call(fetch: FetchLike, url: string, init: { method?: string; headers: Record<string, string> }): Promise<Response | Fail> {
  try { return await fetch(url, init); } catch { return "no_answer"; } // the error text is dropped: it may carry request details
}
const failOf = (status: number, auth: boolean): Fail | null =>
  status === 429 ? "rate_limited" : auth && (status === 400 || status === 401 || status === 403) ? "bad_key"
    : status === 401 ? "bad_key" : status >= 400 ? "no_answer" : null;

export async function garminToken(fetch: FetchLike, key: string): Promise<{ token: string } | { fail: Fail }> {
  const r = await call(fetch, GARMIN_BASE + TOKEN_PATH, { method: "POST", headers: { Accept: "*/*", Authorization: `ApiKey ${key}` } });
  if (typeof r === "string") return { fail: r };
  const f = failOf(r.status, true);
  if (f) return { fail: f };
  const token = (await r.text()).trim();
  return token ? { token } : { fail: "no_answer" };
}

/** VO2max per day from one answer: `generic.vo2MaxValue` (the rounded value Garmin shows) next to `calendarDate`. */
export function vo2Days(payload: unknown): { day: string; vo2max: number }[] {
  const out = new Map<string, number>();
  for (const x of Array.isArray(payload) ? payload : []) {
    const g = (x as { generic?: { calendarDate?: unknown; vo2MaxValue?: unknown } } | null)?.generic;
    const day = typeof g?.calendarDate === "string" ? g.calendarDate.slice(0, 10) : null;
    const v = typeof g?.vo2MaxValue === "number" ? g.vo2MaxValue : null;
    if (day && /^\d{4}-\d{2}-\d{2}$/.test(day) && v !== null && v >= 10 && v <= 100) out.set(day, v);
  }
  return [...out].sort(([a], [b]) => (a < b ? -1 : 1)).map(([day, vo2max]) => ({ day, vo2max }));
}

/** VO2max over `days` days ending today, `CHUNK_DAYS` per request. */
export async function garminVo2(fetch: FetchLike, token: string, today: string, days: number): Promise<{ rows: { day: string; vo2max: number }[] } | { fail: Fail }> {
  const rows: { day: string; vo2max: number }[] = [];
  for (let a = addDays(today, 1 - days); a <= today; a = addDays(a, CHUNK_DAYS)) {
    const b = addDays(a, CHUNK_DAYS - 1) < today ? addDays(a, CHUNK_DAYS - 1) : today;
    const r = await call(fetch, `${GARMIN_BASE}${VO2_PATH}/${a}/${b}`, { headers: { Accept: "application/json", Authorization: `Bearer ${token}` } });
    if (typeof r === "string") return { fail: r };
    const f = failOf(r.status, false);
    if (f) return { fail: f };
    let payload: unknown = null;
    try { payload = await r.json(); } catch { return { fail: "no_answer" }; }
    rows.push(...vo2Days(payload));
  }
  return { rows };
}

const failBody = (f: Fail) => ({ status: f === "bad_key" ? 400 : f === "rate_limited" ? 429 : 502, body: { error: f, message: GARMIN_MSG[f] } });

/** "Test and connect": the key is tried (token + 90 days of VO2max) and stored only when that works. */
export async function garminConnect(req: { key?: unknown } | null, deps: GarminDeps): Promise<{ status: number; body: unknown }> {
  const key = typeof req?.key === "string" ? req.key.trim() : "";
  if (!key || key.length > KEY_MAX_LENGTH || /\s/.test(key)) return failBody("bad_key");
  const t = await garminToken(deps.fetch, key);
  if ("fail" in t) return failBody(t.fail);
  const now = deps.now();
  const v = await garminVo2(deps.fetch, t.token, iso(now), CONNECT_DAYS);
  if ("fail" in v) return failBody(v.fail === "bad_key" ? "bad_key" : v.fail);
  await deps.store.saveKey(key, now.toISOString());
  if (v.rows.length) await deps.store.upsertVo2(v.rows);
  return { status: 200, body: { garmin: { state: "connected", last_success_at: now.toISOString() } } };
}

/** Morning schedule: the last 14 days of VO2max. A key Garmin now refuses is marked expired (kept until replaced). */
export async function garminSync(deps: GarminDeps): Promise<{ ok: true; days: number; skipped?: true } | { ok: false; kind: string }> {
  const row = await deps.store.getKey();
  if (!row) return { ok: true, days: 0, skipped: true };
  const t = await garminToken(deps.fetch, row.secret);
  const kindOf = (f: Fail) => (f === "bad_key" ? "expired" : f);
  if ("fail" in t) { await deps.store.markError(kindOf(t.fail)); return { ok: false, kind: kindOf(t.fail) }; }
  const now = deps.now();
  const v = await garminVo2(deps.fetch, t.token, iso(now), SYNC_DAYS);
  if ("fail" in v) { await deps.store.markError(kindOf(v.fail)); return { ok: false, kind: kindOf(v.fail) }; }
  if (v.rows.length) await deps.store.upsertVo2(v.rows);
  await deps.store.markOk(now.toISOString());
  return { ok: true, days: v.rows.length };
}

/** Delete the key. Saved VO2max values stay (Fitness keeps the last one with its date). */
export async function garminDisconnect(store: Pick<GarminStore, "deleteKey">): Promise<{ status: number; body: unknown }> {
  await store.deleteKey();
  return { status: 200, body: { garmin: { state: "none", last_success_at: null } } };
}
