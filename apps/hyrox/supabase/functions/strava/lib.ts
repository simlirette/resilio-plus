// Strava proxy core: token refresh, run list, one run with laps / km splits. No Deno or Supabase here
// (index.ts wires them), so it runs under Vitest with fakes. The Strava secrets never leave the function.

export const STRAVA_API = "https://www.strava.com/api/v3";
export const STRAVA_TOKEN_URL = "https://www.strava.com/oauth/token";

export interface StravaLapIn {
  lap_index?: number; split?: number; distance: number; moving_time: number; elapsed_time?: number;
  average_heartrate?: number | null; max_heartrate?: number | null;
}
export interface StravaActivity {
  id: number; name: string; type?: string; sport_type?: string; start_date: string; start_date_local: string;
  distance: number; moving_time: number; elapsed_time: number;
  average_heartrate?: number | null; max_heartrate?: number | null;
  laps?: StravaLapIn[]; splits_metric?: StravaLapIn[];
}

export interface RunLap { n: number; distance_km: number; moving_s: number; pace_s_per_km: number | null; avg_hr: number | null; max_hr: number | null }
export interface RunSummary {
  id: string; name: string;
  start: string; // UTC ISO
  local: string; // athlete-local "YYYY-MM-DDTHH:MM:SS"
  distance_km: number; moving_s: number; elapsed_s: number; pace_s_per_km: number | null;
  avg_hr: number | null; max_hr: number | null;
  attached_log_id: string | null; // already attached to this log (a run attaches once)
}
export interface RunDetail extends RunSummary { laps: RunLap[]; splits: RunLap[] }

export interface TokenRow { refresh_token: string; access_token: string | null; expires_at: number | null }

/** The shared token row (public.strava_tokens), also used by the coach CLI (`resilio sync`).
 *  A refresh takes the row's lock: claim → refresh → save (or release on failure). */
export interface TokenStore {
  read: () => Promise<TokenRow | null>;
  /** The row when this caller now holds the lock; null when another client holds it. */
  claim: (owner: string, seconds: number) => Promise<TokenRow | null>;
  /** Writes the tokens and drops the lock; false when the lock was lost. */
  save: (owner: string, t: TokenRow) => Promise<boolean>;
  release: (owner: string) => Promise<void>;
}

export interface Deps {
  fetch: typeof fetch;
  nowS: () => number;
  sleep?: (ms: number) => Promise<void>;
  owner?: string;
  clientId: string;
  clientSecret: string;
  tokens: TokenStore;
  /** Strava id → log id of every non-deleted log attached from Strava. */
  attached: () => Promise<Record<string, string>>;
}

export type Request = { action: "runs"; days?: number } | { action: "run"; id: string; log_id?: string };
export interface Response { status: number; body: unknown }

export const isRun = (a: Pick<StravaActivity, "type" | "sport_type">): boolean => /run/i.test(a.sport_type ?? a.type ?? "");

const hr = (v: number | null | undefined) => (v ? Math.round(v) : null);
const pace = (m: number, s: number) => (m > 0 ? Math.round(s / (m / 1000)) : null);

export function summarize(a: StravaActivity, attached: string | null = null): RunSummary {
  return {
    id: String(a.id), name: a.name, start: a.start_date, local: a.start_date_local.replace(/Z$/, ""),
    distance_km: Math.round(a.distance / 10) / 100, moving_s: a.moving_time, elapsed_s: a.elapsed_time,
    pace_s_per_km: pace(a.distance, a.moving_time), avg_hr: hr(a.average_heartrate), max_hr: hr(a.max_heartrate),
    attached_log_id: attached,
  };
}

export function lapsOf(list: StravaLapIn[] | undefined): RunLap[] {
  return (list ?? []).filter((l) => l.distance > 0).map((l, i) => ({
    n: l.split ?? l.lap_index ?? i + 1, distance_km: Math.round(l.distance / 10) / 100, moving_s: l.moving_time,
    pace_s_per_km: pace(l.distance, l.moving_time), avg_hr: hr(l.average_heartrate), max_hr: hr(l.max_heartrate),
  }));
}

export class StravaFail extends Error {
  constructor(public status: number, public code: string, message: string) { super(message); }
}

export const REFRESH_MARGIN_S = 300;
export const LOCK_SECONDS = 60;
const valid = (t: TokenRow | null, now: number): t is TokenRow & { access_token: string } =>
  !!t?.access_token && !!t.expires_at && t.expires_at - REFRESH_MARGIN_S > now;

/** A valid access token from the shared row. When it is about to expire: take the lock, refresh with
 *  Strava, write back what Strava returns. When another client holds the lock, wait for its token. */
export async function accessToken(d: Deps, waitS = 20): Promise<string> {
  const t = await d.tokens.read();
  if (!t) throw new StravaFail(503, "strava_not_configured", "Strava is not connected (no shared token).");
  if (valid(t, d.nowS())) return t.access_token;
  const owner = d.owner ?? `edge-${crypto.randomUUID()}`;
  const sleep = d.sleep ?? ((ms: number) => new Promise<void>((r) => setTimeout(r, ms)));
  const deadline = d.nowS() + waitS;
  for (;;) {
    const got = await d.tokens.claim(owner, LOCK_SECONDS);
    if (got) {
      if (valid(got, d.nowS())) { await d.tokens.release(owner); return got.access_token; }
      let res: globalThis.Response;
      try {
        res = await d.fetch(STRAVA_TOKEN_URL, {
          method: "POST", headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ client_id: d.clientId, client_secret: d.clientSecret, grant_type: "refresh_token", refresh_token: got.refresh_token }),
        });
      } catch (e) { await d.tokens.release(owner); throw e; }
      if (!res.ok) {
        await d.tokens.release(owner);
        throw new StravaFail(502, "strava_auth", `Strava refused the token refresh (${res.status}). Reconnect Strava.`);
      }
      const j = await res.json() as { access_token: string; refresh_token?: string; expires_at: number };
      const next = { refresh_token: j.refresh_token || got.refresh_token, access_token: j.access_token, expires_at: j.expires_at };
      await d.tokens.save(owner, next); // false = lock lost meanwhile: this token still works
      return next.access_token;
    }
    if (d.nowS() >= deadline) throw new StravaFail(503, "strava_busy", "Strava token refresh in progress. Try again in a minute.");
    await sleep(1000);
    const again = await d.tokens.read();
    if (valid(again, d.nowS())) return again.access_token;
  }
}

async function api<T>(d: Deps, token: string, path: string): Promise<T> {
  const res = await d.fetch(`${STRAVA_API}${path}`, { headers: { Authorization: `Bearer ${token}` } });
  if (res.status === 429) throw new StravaFail(429, "strava_rate_limit", "Strava rate limit reached. Try again in a few minutes.");
  if (res.status === 404) throw new StravaFail(404, "strava_not_found", "This run is no longer on Strava.");
  if (!res.ok) throw new StravaFail(502, "strava_error", `Strava answered ${res.status}.`);
  return await res.json() as T;
}

export async function handle(req: Request, d: Deps): Promise<Response> {
  try {
    if (req.action === "runs") {
      const days = Math.min(Math.max(Number(req.days ?? 3), 1), 14);
      const token = await accessToken(d);
      const after = d.nowS() - days * 86400;
      const list = await api<StravaActivity[]>(d, token, `/athlete/activities?after=${after}&per_page=50`);
      const att = await d.attached();
      const runs = list.filter(isRun).map((a) => summarize(a, att[String(a.id)] ?? null))
        .sort((a, b) => b.start.localeCompare(a.start));
      return { status: 200, body: { runs } };
    }
    if (req.action === "run") {
      if (!/^\d+$/.test(String(req.id ?? ""))) throw new StravaFail(400, "bad_request", "Missing Strava run id.");
      const att = await d.attached();
      const other = att[req.id];
      if (other && other !== req.log_id) throw new StravaFail(409, "already_attached", "This Strava run is already attached to another session.");
      const token = await accessToken(d);
      const a = await api<StravaActivity>(d, token, `/activities/${req.id}?include_all_efforts=false`);
      if (!isRun(a)) throw new StravaFail(400, "not_a_run", "This Strava activity is not a run.");
      const run: RunDetail = { ...summarize(a, other ?? null), laps: lapsOf(a.laps), splits: lapsOf(a.splits_metric) };
      return { status: 200, body: { run } };
    }
    throw new StravaFail(400, "bad_request", "Unknown action.");
  } catch (e) {
    if (e instanceof StravaFail) return { status: e.status, body: { error: e.code, message: e.message } };
    return { status: 500, body: { error: "internal", message: "Something went wrong talking to Strava." } };
  }
}
