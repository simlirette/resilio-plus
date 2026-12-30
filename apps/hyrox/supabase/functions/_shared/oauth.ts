// Signing in to Polar and Strava from the app (docs/design/hyrox-ui/scores/phase-4-connections.md, part C). Pure: no
// Deno or Supabase imports (Deno and Vite resolve paths differently), tested under Vitest with fakes.
//
// 1. `connections` → signinUrl: a random one-time `state`; only its SHA-256 is stored, with the athlete, the provider,
//    the app address to come back to and a 10-minute limit. The answer is the provider's sign-in address.
// 2. The provider sends the phone to the `oauth` function (no app login there: the state is what names the athlete).
// 3. oauthCallback uses the state once, swaps the code, stores the token where it lives today (polar_tokens, or
//    strava_tokens through its lock) and sends the phone to `<app>/?signin=<provider>&result=<code>`.
// A code, a token or a client secret never goes into an answer, an address or a log line.

export type Provider = "polar" | "strava";
export const PROVIDERS: readonly Provider[] = ["polar", "strava"];
const NAME: Record<Provider, string> = { polar: "Polar", strava: "Strava" };

/** What the app shows after the sign-in (`?result=`). */
export type SigninResult = "ok" | "cancelled" | "scope" | "expired" | "failed";

export const STATE_TTL_MS = 10 * 60e3;
export const PROD_APP = "https://hyrox-theta.vercel.app";
/** The app's own addresses: production, its Vercel previews, a local dev server. Anything else → production. */
const APP_ORIGINS = [
  /^https:\/\/hyrox-theta\.vercel\.app$/,
  /^https:\/\/hyrox-[a-z0-9-]+-simlirettes-projects\.vercel\.app$/,
  /^http:\/\/(127\.0\.0\.1|localhost):\d{2,5}$/,
];

export const POLAR = {
  auth: "https://flow.polar.com/oauth2/authorization",
  token: "https://polarremote.com/v2/oauth2/token",
  users: "https://www.polaraccesslink.com/v3/users",
  member: "resilio-athlete", // the member id of resilio/core/polar.py
};
export const STRAVA = {
  auth: "https://www.strava.com/oauth/authorize",
  token: "https://www.strava.com/oauth/token",
  scopes: ["activity:read_all", "profile:read_all"], // resilio/core/strava.py
};

export interface Creds { polar: { id: string; secret: string } | null; strava: { id: string; secret: string } | null }
/** From the function secrets (project-wide): POLAR_CLIENT_ID / _SECRET, STRAVA_CLIENT_ID / _SECRET. */
export function credsFrom(env: (k: string) => string | undefined): Creds {
  const pair = (p: string) => {
    const id = env(`${p}_CLIENT_ID`) ?? "", secret = env(`${p}_CLIENT_SECRET`) ?? "";
    return id && secret ? { id, secret } : null;
  };
  return { polar: pair("POLAR"), strava: pair("STRAVA") };
}
export interface StateRow { athlete_id: string; provider: string; expires_at: string; return_to: string }
type Out = { status: number; body: unknown };
type Fetch = (url: string, init?: { method?: string; headers?: Record<string, string>; body?: string }) => Promise<Response>;

export function appOrigin(v: unknown): string {
  return typeof v === "string" && APP_ORIGINS.some((r) => r.test(v)) ? v : PROD_APP;
}
export const callbackUrl = (supabaseUrl: string, p: Provider) => `${supabaseUrl.replace(/\/+$/, "")}/functions/v1/oauth/${p}`;
const isProvider = (v: unknown): v is Provider => typeof v === "string" && (PROVIDERS as readonly string[]).includes(v);

export async function sha256Hex(s: string): Promise<string> {
  const d = new Uint8Array(await crypto.subtle.digest("SHA-256", new TextEncoder().encode(s)));
  return [...d].map((b) => b.toString(16).padStart(2, "0")).join("");
}
function newState(): string {
  const b = crypto.getRandomValues(new Uint8Array(32));
  return btoa(String.fromCharCode(...b)).replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/, "");
}

/** `connections` action `signin_url` { provider, return_to } → { url }. */
export async function signinUrl(
  req: { provider?: unknown; return_to?: unknown } | null,
  deps: { athleteId: string; supabaseUrl: string; creds: Creds; saveState: (r: StateRow & { state_hash: string }) => Promise<void>; now: () => Date },
): Promise<Out> {
  const p = req?.provider;
  if (!isProvider(p)) return { status: 400, body: { error: "bad_request", message: "Unknown provider." } };
  const c = deps.creds[p];
  if (!c?.id) return { status: 503, body: { error: "not_configured", message: `${NAME[p]} sign-in is not set up on the server yet.` } };
  const state = newState();
  await deps.saveState({
    state_hash: await sha256Hex(state), athlete_id: deps.athleteId, provider: p,
    expires_at: new Date(deps.now().getTime() + STATE_TTL_MS).toISOString(), return_to: appOrigin(req?.return_to),
  });
  const q = new URLSearchParams(p === "polar"
    ? { response_type: "code", client_id: c.id, redirect_uri: callbackUrl(deps.supabaseUrl, p), state }
    : { client_id: c.id, response_type: "code", redirect_uri: callbackUrl(deps.supabaseUrl, p), approval_prompt: "force",
        scope: STRAVA.scopes.join(","), state });
  return { status: 200, body: { url: `${p === "polar" ? POLAR.auth : STRAVA.auth}?${q}` } };
}

/** `connections` action `disconnect` { provider }: deletes the token only; saved nights and runs stay. */
export async function providerDisconnect(req: { provider?: unknown } | null, deleteToken: (p: Provider) => Promise<void>): Promise<Out> {
  const p = req?.provider;
  if (!isProvider(p)) return { status: 400, body: { error: "bad_request", message: "Unknown provider." } };
  await deleteToken(p);
  return { status: 200, body: { [p]: { state: "none", last_success_at: null } } };
}

export interface StravaTokens { refresh_token: string; access_token: string; expires_at: number }
export interface CallbackDeps {
  supabaseUrl: string;
  creds: Creds;
  fetch: Fetch;
  now: () => Date;
  /** Marks the state used and returns it, once: null when unknown or already used. */
  useState: (hash: string) => Promise<StateRow | null>;
  polar: {
    save: (athleteId: string, rec: { access_token: string; polar_user_id: string; obtained_at: string; expires_at: string | null }) => Promise<void>;
    /** The old token's error and throttle no longer count: wellness fetches with the new one at its next call. */
    fresh: (athleteId: string) => Promise<void>;
  };
  strava: {
    claim: (athleteId: string, owner: string) => Promise<boolean>;
    save: (athleteId: string, owner: string, t: StravaTokens) => Promise<boolean>;
    /** Insert only when the athlete has no row (strava_token_put, p_only_if_missing). */
    put: (athleteId: string, t: StravaTokens) => Promise<boolean>;
    exists: (athleteId: string) => Promise<boolean>;
  };
  sleep: (ms: number) => Promise<void>;
  /** One short line, never a value from the provider. */
  log?: (line: string) => void;
}

class Fail extends Error {}

async function polarSignin(code: string, athleteId: string, d: CallbackDeps, c: { id: string; secret: string }): Promise<void> {
  const tok = await d.fetch(POLAR.token, {
    method: "POST",
    headers: { Authorization: `Basic ${btoa(`${c.id}:${c.secret}`)}`, "Content-Type": "application/x-www-form-urlencoded", Accept: "application/json" },
    body: new URLSearchParams({ grant_type: "authorization_code", code, redirect_uri: callbackUrl(d.supabaseUrl, "polar") }).toString(),
  });
  if (tok.status !== 200) throw new Fail(`polar token ${tok.status}`);
  const b = (await tok.json().catch(() => null)) as { access_token?: unknown; x_user_id?: unknown; expires_in?: unknown } | null;
  if (typeof b?.access_token !== "string" || !b.access_token || b.x_user_id == null) throw new Fail("polar token shape");
  const reg = await d.fetch(POLAR.users, {
    method: "POST",
    headers: { Authorization: `Bearer ${b.access_token}`, "Content-Type": "application/json", Accept: "application/json" },
    body: JSON.stringify({ "member-id": POLAR.member }),
  });
  if (![200, 201, 409].includes(reg.status)) throw new Fail(`polar register ${reg.status}`); // 409 = already registered
  const now = d.now();
  await d.polar.save(athleteId, {
    access_token: b.access_token, polar_user_id: String(b.x_user_id), obtained_at: now.toISOString(),
    expires_at: typeof b.expires_in === "number" ? new Date(now.getTime() + b.expires_in * 1000).toISOString() : null,
  });
  await d.polar.fresh(athleteId);
}

/** A new authorization replaces the tokens, through the lock the coach and the `strava` function share. */
async function saveStrava(athleteId: string, t: StravaTokens, d: CallbackDeps): Promise<void> {
  for (let i = 0; i < 6; i++) {
    const owner = `oauth-${newState().slice(0, 12)}`;
    if (await d.strava.claim(athleteId, owner)) {
      if (await d.strava.save(athleteId, owner, t)) return;
      continue;
    }
    if (!(await d.strava.exists(athleteId))) {
      if (await d.strava.put(athleteId, t)) return;
      continue;
    }
    await d.sleep(1000); // another client is refreshing: its lock lasts seconds
  }
  throw new Fail("strava lock busy");
}

async function stravaSignin(code: string, athleteId: string, d: CallbackDeps, c: { id: string; secret: string }): Promise<void> {
  const tok = await d.fetch(STRAVA.token, {
    method: "POST",
    headers: { "Content-Type": "application/x-www-form-urlencoded", Accept: "application/json" },
    body: new URLSearchParams({ client_id: c.id, client_secret: c.secret, code, grant_type: "authorization_code" }).toString(),
  });
  if (tok.status !== 200) throw new Fail(`strava token ${tok.status}`);
  const b = (await tok.json().catch(() => null)) as Record<string, unknown> | null;
  const refresh = b?.refresh_token, access = b?.access_token, exp = b?.expires_at;
  if (typeof refresh !== "string" || !refresh || typeof access !== "string" || typeof exp !== "number") throw new Fail("strava token shape");
  await saveStrava(athleteId, { refresh_token: refresh, access_token: access, expires_at: exp }, d);
}

/** The `oauth` function: GET /oauth/<provider>?code&state[&scope|&error] → the app address to send the phone to. */
export async function oauthCallback(provider: string, q: URLSearchParams, d: CallbackDeps): Promise<string> {
  const to = (origin: string, p: string, r: SigninResult) => `${origin}/?${new URLSearchParams({ signin: p, result: r })}`;
  if (!isProvider(provider)) return to(PROD_APP, "app", "failed");
  const state = q.get("state");
  const row = state ? await d.useState(await sha256Hex(state)) : null;
  if (!row || row.provider !== provider || Date.parse(row.expires_at) <= d.now().getTime()) {
    d.log?.(`oauth ${provider}: state refused`);
    return to(row ? appOrigin(row.return_to) : PROD_APP, provider, "expired");
  }
  const back = (r: SigninResult) => to(appOrigin(row.return_to), provider, r);
  const code = q.get("code");
  if (q.get("error") || !code) return back("cancelled");
  if (provider === "strava") {
    const granted = new Set((q.get("scope") ?? "").split(","));
    if (!STRAVA.scopes.every((s) => granted.has(s))) return back("scope"); // nothing swapped, nothing stored
  }
  const c = d.creds[provider];
  if (!c?.id || !c.secret) { d.log?.(`oauth ${provider}: not configured`); return back("failed"); }
  try {
    await (provider === "polar" ? polarSignin : stravaSignin)(code, row.athlete_id, d, c);
    return back("ok");
  } catch (e) {
    d.log?.(`oauth ${provider}: ${e instanceof Fail ? e.message : "unreachable"}`);
    return back("failed");
  }
}
