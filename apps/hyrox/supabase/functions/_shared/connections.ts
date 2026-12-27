// `connections` Edge Function core (docs/design/hyrox-ui/scores/phase-2-profile.md): the status of the athlete's
// links to Polar and Strava, for the Profile tab. Pure: no Deno or Supabase imports, tested under Vitest with fakes.
// The answer never holds a token, a user id or a raw error.

export type ConnState = "connected" | "problem" | "none";
export interface Conn { state: ConnState; last_success_at: string | null }
export interface ConnectionsBody { polar: Conn; strava: Conn }

/** The fields of a wellness_sync_state row read here (no import: Deno and Vite resolve paths differently). */
export interface PolarStateRow { last_success_at: string | null; last_error: string | null }

export interface ConnectionDeps {
  hasPolarToken: () => Promise<boolean>;
  hasStravaToken: () => Promise<boolean>;
  /** wellness_sync_state row of Polar, null when it never ran. */
  polarState: () => Promise<PolarStateRow | null>;
  now: () => Date;
}

/** Polar is a problem when its last run failed or its last success is more than 36 h old (or never). */
export const POLAR_STALE_MS = 36 * 3600e3;

export async function connectionStatus(req: { action?: unknown } | null, deps: ConnectionDeps): Promise<{ status: number; body: unknown }> {
  if (!req || req.action !== "status") return { status: 400, body: { error: "bad_request", message: "Only action \"status\"." } };
  const [polarToken, stravaToken, st] = await Promise.all([deps.hasPolarToken(), deps.hasStravaToken(), deps.polarState()]);
  const last = st?.last_success_at ?? null;
  const age = last ? deps.now().getTime() - Date.parse(last) : Infinity;
  const polar: Conn = {
    state: !polarToken ? "none" : st?.last_error || age > POLAR_STALE_MS ? "problem" : "connected",
    last_success_at: last,
  };
  const strava: Conn = { state: stravaToken ? "connected" : "none", last_success_at: null };
  const body: ConnectionsBody = { polar, strava };
  return { status: 200, body };
}
