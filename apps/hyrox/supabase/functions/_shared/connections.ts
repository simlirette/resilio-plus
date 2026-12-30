// `connections` Edge Function core (docs/design/hyrox-ui/scores/phase-2-profile.md, phase-4-connections.md): the status
// of the athlete's links to Polar, Strava and Garmin for the Profile tab, and the routing of the actions (Garmin key; Polar and Strava sign-in). Pure: no Deno or Supabase imports, tested under Vitest with fakes.
// The answer never holds a token, a user id or a raw error.

export type ConnState = "connected" | "problem" | "none";
export interface Conn { state: ConnState; last_success_at: string | null }
export interface ConnectionsBody { polar: Conn; strava: Conn; garmin: Conn }

/** The fields of a wellness_sync_state row read here (no import: Deno and Vite resolve paths differently). */
export interface PolarStateRow { last_success_at: string | null; last_error: string | null }

export interface ConnectionDeps {
  hasPolarToken: () => Promise<boolean>;
  hasStravaToken: () => Promise<boolean>;
  /** wellness_sync_state row of Polar, null when it never ran. */
  polarState: () => Promise<PolarStateRow | null>;
  /** provider_keys row of Garmin without its secret; null = not connected. */
  garminKey: () => Promise<{ last_ok_at: string | null; last_error_kind: string | null } | null>;
  now: () => Date;
}

/** Polar is a problem when its last run failed or its last success is more than 36 h old (or never). */
export const POLAR_STALE_MS = 36 * 3600e3;

export async function connectionStatus(req: { action?: unknown } | null, deps: ConnectionDeps): Promise<{ status: number; body: unknown }> {
  if (!req || req.action !== "status") return { status: 400, body: { error: "bad_request", message: "Only action \"status\"." } };
  const [polarToken, stravaToken, st, gk] = await Promise.all([deps.hasPolarToken(), deps.hasStravaToken(), deps.polarState(), deps.garminKey()]);
  const last = st?.last_success_at ?? null;
  const age = last ? deps.now().getTime() - Date.parse(last) : Infinity;
  const polar: Conn = {
    state: !polarToken ? "none" : st?.last_error || age > POLAR_STALE_MS ? "problem" : "connected",
    last_success_at: last,
  };
  const strava: Conn = { state: stravaToken ? "connected" : "none", last_success_at: null };
  // a missed morning (Garmin not answering) is not a problem; a key Garmin now refuses is
  const garmin: Conn = !gk ? { state: "none", last_success_at: null }
    : { state: gk.last_error_kind === "expired" ? "problem" : "connected", last_success_at: gk.last_ok_at };
  const body: ConnectionsBody = { polar, strava, garmin };
  return { status: 200, body };
}

type Out = { status: number; body: unknown };
type Req = { action?: unknown; key?: unknown; provider?: unknown; return_to?: unknown };
/** The function's actions: status, garmin_connect ({ key }), garmin_disconnect, and (part C) signin_url
 *  ({ provider, return_to }) and disconnect ({ provider }) for Polar and Strava. */
export async function handleConnections(
  req: Req | null, deps: ConnectionDeps,
  acts: {
    connect: (req: { key?: unknown }) => Promise<Out>; disconnect: () => Promise<Out>;
    signin?: (req: Req) => Promise<Out>; providerDisconnect?: (req: Req) => Promise<Out>;
  },
): Promise<Out> {
  switch (req?.action) {
    case "status": return connectionStatus(req, deps);
    case "garmin_connect": return acts.connect(req as { key?: unknown });
    case "garmin_disconnect": return acts.disconnect();
    case "signin_url": if (acts.signin) return acts.signin(req!); break;
    case "disconnect": if (acts.providerDisconnect) return acts.providerDisconnect(req!); break;
  }
  return { status: 400, body: { error: "bad_request", message: "Unknown action." } };
}
