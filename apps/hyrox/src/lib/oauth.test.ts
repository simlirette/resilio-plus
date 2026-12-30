// Signing in to Polar and Strava from the app (docs/design/hyrox-ui/scores/phase-4-connections.md, part C): the
// `connections` function hands out a sign-in address with a one-time `state`; the provider calls the `oauth` function
// back, which swaps the code, stores the token and sends the phone to a page of the app. A code, a token or a secret
// never appears in an answer, an address or a log line.
import { describe, expect, it } from "vitest";
import {
  PROD_APP, STATE_TTL_MS, appOrigin, callbackUrl, credsFrom, oauthCallback, providerDisconnect, sha256Hex, signinUrl,
  type CallbackDeps, type Creds, type StateRow,
} from "../../supabase/functions/_shared/oauth";

const SB = "https://proj.supabase.co";
const NOW = new Date("2026-12-30T08:00:00Z");
const CREDS: Creds = {
  polar: { id: "polar-client-id", secret: "POLAR_CLIENT_SECRET_VALUE" },
  strava: { id: "12345", secret: "STRAVA_CLIENT_SECRET_VALUE" },
};
const CODE = "AUTH_CODE_FROM_PROVIDER";
const POLAR_TOKEN = "POLAR_ACCESS_TOKEN_VALUE";
const STRAVA_ACCESS = "STRAVA_ACCESS_TOKEN_VALUE";
const STRAVA_REFRESH = "STRAVA_REFRESH_TOKEN_VALUE";
const SECRETS = [CODE, POLAR_TOKEN, STRAVA_ACCESS, STRAVA_REFRESH, CREDS.polar!.secret, CREDS.strava!.secret];

/** The states table: `use` marks a row used and returns it once, like the UPDATE … WHERE used_at IS NULL. */
function states() {
  const rows = new Map<string, StateRow & { used: boolean }>();
  return {
    rows,
    async save(r: StateRow & { state_hash: string }) { rows.set(r.state_hash, { ...r, used: false }); },
    async use(hash: string) {
      const r = rows.get(hash);
      if (!r || r.used) return null;
      r.used = true;
      return { athlete_id: r.athlete_id, provider: r.provider, expires_at: r.expires_at, return_to: r.return_to };
    },
  };
}

type Call = { url: string; method: string; headers: Record<string, string>; body: string };
function providers(o: { polarToken?: number; register?: number; stravaToken?: number; down?: boolean } = {}) {
  const calls: Call[] = [];
  const fetch = async (url: string, init?: { method?: string; headers?: Record<string, string>; body?: string }) => {
    calls.push({ url, method: init?.method ?? "GET", headers: init?.headers ?? {}, body: String(init?.body ?? "") });
    if (o.down) throw new TypeError("network");
    if (url === "https://polarremote.com/v2/oauth2/token") {
      const s = o.polarToken ?? 200;
      return new Response(s === 200 ? JSON.stringify({ access_token: POLAR_TOKEN, token_type: "bearer", x_user_id: 9876, expires_in: 3600 }) : "{}", { status: s });
    }
    if (url === "https://www.polaraccesslink.com/v3/users") return new Response("{}", { status: o.register ?? 200 });
    if (url === "https://www.strava.com/oauth/token") {
      const s = o.stravaToken ?? 200;
      return new Response(s === 200 ? JSON.stringify({ access_token: STRAVA_ACCESS, refresh_token: STRAVA_REFRESH, expires_at: 1798000000, athlete: { id: 1, firstname: "S" } }) : "{}", { status: s });
    }
    return new Response("not found", { status: 404 });
  };
  return { fetch, calls };
}

/** strava_tokens with its lock: `busy` = claims refused while another client holds it. */
function stravaTable(o: { row?: boolean; busy?: number } = {}) {
  const t = {
    row: o.row ? { refresh_token: "old", access_token: "old", expires_at: 1 } as Record<string, unknown> | null : null,
    busy: o.busy ?? 0,
    owner: null as string | null,
    events: [] as string[],
    async claim(_a: string, owner: string) {
      t.events.push("claim");
      if (!t.row) return false;
      if (t.busy > 0) { t.busy--; return false; }
      t.owner = owner; return true;
    },
    async save(_a: string, owner: string, tok: { refresh_token: string; access_token: string; expires_at: number }) {
      t.events.push("save");
      if (t.owner !== owner) return false;
      t.row = { ...tok }; t.owner = null; return true;
    },
    async put(_a: string, tok: { refresh_token: string; access_token: string; expires_at: number }) {
      t.events.push("put");
      if (t.row) return false;
      t.row = { ...tok }; return true;
    },
    async exists() { return !!t.row; },
  };
  return t;
}

function deps(o: { st?: ReturnType<typeof states>; p?: ReturnType<typeof providers>; strava?: ReturnType<typeof stravaTable>; creds?: Creds } = {}) {
  const st = o.st ?? states();
  const p = o.p ?? providers();
  const strava = o.strava ?? stravaTable();
  const polar = { saved: [] as unknown[], fresh: 0 };
  const logs: string[] = [];
  const d: CallbackDeps = {
    supabaseUrl: SB, creds: o.creds ?? CREDS, fetch: p.fetch, now: () => NOW,
    useState: st.use,
    polar: { async save(_a, rec) { polar.saved.push(rec); }, async fresh() { polar.fresh++; } },
    strava, sleep: async () => {}, log: (l) => logs.push(l),
  };
  return { d, st, p, strava, polar, logs };
}

/** Ask for a sign-in address the way the app does; returns the address and the `state` in it. */
async function begin(st: ReturnType<typeof states>, provider: string, return_to: unknown = "https://hyrox-theta.vercel.app", now = NOW) {
  const r = await signinUrl({ provider, return_to }, { athleteId: "ath-1", supabaseUrl: SB, creds: CREDS, saveState: st.save, now: () => now });
  const url = new URL((r.body as { url: string }).url);
  return { r, url, state: url.searchParams.get("state") ?? "" };
}
const params = (q: Record<string, string>) => new URLSearchParams(q);
const result = (loc: string) => Object.fromEntries(new URL(loc).searchParams);

describe("where the phone comes back to", () => {
  it("the app's own addresses only; anything else goes to the live app", () => {
    expect(appOrigin("https://hyrox-theta.vercel.app")).toBe(PROD_APP);
    expect(appOrigin("https://hyrox-git-feat-oauth-sign-in-simlirettes-projects.vercel.app"))
      .toBe("https://hyrox-git-feat-oauth-sign-in-simlirettes-projects.vercel.app");
    expect(appOrigin("http://127.0.0.1:5173")).toBe("http://127.0.0.1:5173");
    for (const bad of ["https://evil.example", "https://hyrox-x.vercel.app", "https://hyrox-theta.vercel.app.evil.example",
      "https://x-simlirettes-projects.vercel.app", "javascript:alert(1)", "", null, 42, "https://hyrox-theta.vercel.app/path"])
      expect(appOrigin(bad)).toBe(PROD_APP);
  });
  it("the callback address names the provider", () => {
    expect(callbackUrl(SB, "polar")).toBe("https://proj.supabase.co/functions/v1/oauth/polar");
    expect(callbackUrl(SB + "/", "strava")).toBe("https://proj.supabase.co/functions/v1/oauth/strava");
  });
});

describe("client credentials from the function secrets", () => {
  it("a provider counts only with both its id and its secret", () => {
    const env: Record<string, string> = { POLAR_CLIENT_ID: "p", POLAR_CLIENT_SECRET: "ps", STRAVA_CLIENT_ID: "s" };
    expect(credsFrom((k) => env[k])).toEqual({ polar: { id: "p", secret: "ps" }, strava: null });
  });
});

describe("the sign-in address", () => {
  it("Polar: client id, our callback and a fresh state; only the state's hash is stored, for 10 minutes", async () => {
    const st = states();
    const { r, url, state } = await begin(st, "polar");
    expect(r.status).toBe(200);
    expect(url.origin + url.pathname).toBe("https://flow.polar.com/oauth2/authorization");
    expect(url.searchParams.get("response_type")).toBe("code");
    expect(url.searchParams.get("client_id")).toBe("polar-client-id");
    expect(url.searchParams.get("redirect_uri")).toBe("https://proj.supabase.co/functions/v1/oauth/polar");
    expect(state.length).toBeGreaterThanOrEqual(40);
    const [hash, row] = [...st.rows.entries()][0];
    expect(hash).toBe(await sha256Hex(state));
    expect(JSON.stringify(row)).not.toContain(state);
    expect(row).toMatchObject({ athlete_id: "ath-1", provider: "polar", return_to: PROD_APP });
    expect(Date.parse(row.expires_at) - NOW.getTime()).toBe(STATE_TTL_MS);
  });
  it("Strava: the scopes of the PC sign-in, asked every time", async () => {
    const { url } = await begin(states(), "strava");
    expect(url.origin + url.pathname).toBe("https://www.strava.com/oauth/authorize");
    expect(url.searchParams.get("client_id")).toBe("12345");
    expect(url.searchParams.get("scope")).toBe("activity:read_all,profile:read_all");
    expect(url.searchParams.get("approval_prompt")).toBe("force");
    expect(url.searchParams.get("redirect_uri")).toBe("https://proj.supabase.co/functions/v1/oauth/strava");
  });
  it("a new state each time; the address never holds the client secret", async () => {
    const st = states();
    const a = await begin(st, "strava"), b = await begin(st, "strava");
    expect(a.state).not.toBe(b.state);
    expect(a.url.toString()).not.toContain(CREDS.strava!.secret);
  });
  it("an unknown provider or a missing client id: a plain message, nothing stored", async () => {
    const st = states();
    const bad = await signinUrl({ provider: "garmin" }, { athleteId: "a", supabaseUrl: SB, creds: CREDS, saveState: st.save, now: () => NOW });
    expect(bad.status).toBe(400);
    const off = await signinUrl({ provider: "polar" }, { athleteId: "a", supabaseUrl: SB, creds: { polar: null, strava: null }, saveState: st.save, now: () => NOW });
    expect(off).toEqual({ status: 503, body: { error: "not_configured", message: "Polar sign-in is not set up on the server yet." } });
    expect(st.rows.size).toBe(0);
  });
});

describe("the state: works once, for its provider, for 10 minutes", () => {
  it("unknown state: nothing swapped, the phone is told to start again", async () => {
    const x = deps();
    const loc = await oauthCallback("polar", params({ code: CODE, state: "made-up" }), x.d);
    expect(result(loc)).toEqual({ signin: "polar", result: "expired" });
    expect(new URL(loc).origin).toBe(PROD_APP);
    expect(x.p.calls).toHaveLength(0);
  });
  it("used twice: the second time does nothing", async () => {
    const x = deps();
    const { state } = await begin(x.st, "polar");
    expect(result(await oauthCallback("polar", params({ code: CODE, state }), x.d)).result).toBe("ok");
    const n = x.p.calls.length;
    expect(result(await oauthCallback("polar", params({ code: CODE, state }), x.d)).result).toBe("expired");
    expect(x.p.calls).toHaveLength(n);
    expect(x.polar.saved).toHaveLength(1);
  });
  it("expired after 10 minutes", async () => {
    const x = deps();
    const { state } = await begin(x.st, "polar", PROD_APP, new Date(NOW.getTime() - STATE_TTL_MS - 1000));
    expect(result(await oauthCallback("polar", params({ code: CODE, state }), x.d)).result).toBe("expired");
    expect(x.p.calls).toHaveLength(0);
  });
  it("a Strava state on the Polar callback is refused", async () => {
    const x = deps();
    const { state } = await begin(x.st, "strava");
    expect(result(await oauthCallback("polar", params({ code: CODE, state }), x.d)).result).toBe("expired");
    expect(x.p.calls).toHaveLength(0);
  });
  it("no state at all, or an unknown provider in the address", async () => {
    const x = deps();
    expect(result(await oauthCallback("polar", params({ code: CODE }), x.d)).result).toBe("expired");
    const loc = await oauthCallback("garmin", params({ code: CODE, state: "s" }), x.d);
    expect(result(loc)).toEqual({ signin: "app", result: "failed" });
  });
  it("the phone goes back to the app that asked (a preview stays on its preview)", async () => {
    const x = deps();
    const prev = "https://hyrox-git-feat-oauth-sign-in-simlirettes-projects.vercel.app";
    const { state } = await begin(x.st, "polar", prev);
    expect(new URL(await oauthCallback("polar", params({ code: CODE, state }), x.d)).origin).toBe(prev);
  });
});

describe("Polar", () => {
  it("swaps the code with the client's basic auth and our callback, registers the user, stores the token", async () => {
    const x = deps();
    const { state } = await begin(x.st, "polar");
    const loc = await oauthCallback("polar", params({ code: CODE, state }), x.d);
    expect(result(loc)).toEqual({ signin: "polar", result: "ok" });
    const [tok, reg] = x.p.calls;
    expect(tok.method).toBe("POST");
    expect(tok.headers.Authorization).toBe(`Basic ${btoa("polar-client-id:POLAR_CLIENT_SECRET_VALUE")}`);
    expect(Object.fromEntries(new URLSearchParams(tok.body))).toEqual({
      grant_type: "authorization_code", code: CODE, redirect_uri: "https://proj.supabase.co/functions/v1/oauth/polar",
    });
    expect(reg.url).toBe("https://www.polaraccesslink.com/v3/users");
    expect(reg.headers.Authorization).toBe(`Bearer ${POLAR_TOKEN}`);
    expect(JSON.parse(reg.body)).toEqual({ "member-id": "resilio-athlete" });
    expect(x.polar.saved).toEqual([{
      access_token: POLAR_TOKEN, polar_user_id: "9876", obtained_at: NOW.toISOString(),
      expires_at: new Date(NOW.getTime() + 3600e3).toISOString(),
    }]);
    expect(x.polar.fresh).toBe(1); // the old token's error no longer counts
  });
  it("409 = already registered, which is fine", async () => {
    const x = deps({ p: providers({ register: 409 }) });
    const { state } = await begin(x.st, "polar");
    expect(result(await oauthCallback("polar", params({ code: CODE, state }), x.d)).result).toBe("ok");
    expect(x.polar.saved).toHaveLength(1);
  });
  it("a refused code or registration: nothing stored", async () => {
    for (const p of [providers({ polarToken: 400 }), providers({ register: 403 }), providers({ register: 500 }), providers({ down: true })]) {
      const x = deps({ p });
      const { state } = await begin(x.st, "polar");
      expect(result(await oauthCallback("polar", params({ code: CODE, state }), x.d)).result).toBe("failed");
      expect(x.polar.saved).toHaveLength(0);
    }
  });
  it("declined on Polar's page: nothing changes", async () => {
    const x = deps();
    const { state } = await begin(x.st, "polar");
    expect(result(await oauthCallback("polar", params({ error: "access_denied", state }), x.d)).result).toBe("cancelled");
    expect(x.p.calls).toHaveLength(0);
    expect(x.polar.saved).toHaveLength(0);
  });
});

describe("Strava", () => {
  const ok = { code: CODE, scope: "read,activity:read_all,profile:read_all" };
  it("first sign-in: no row yet, the tokens are put in", async () => {
    const x = deps();
    const { state } = await begin(x.st, "strava");
    expect(result(await oauthCallback("strava", params({ ...ok, state }), x.d))).toEqual({ signin: "strava", result: "ok" });
    const [tok] = x.p.calls;
    expect(Object.fromEntries(new URLSearchParams(tok.body))).toEqual({
      client_id: "12345", client_secret: "STRAVA_CLIENT_SECRET_VALUE", code: CODE, grant_type: "authorization_code",
    });
    expect(x.strava.row).toEqual({ refresh_token: STRAVA_REFRESH, access_token: STRAVA_ACCESS, expires_at: 1798000000 });
  });
  it("a row already there: saved through the lock (claim then save)", async () => {
    const x = deps({ strava: stravaTable({ row: true }) });
    const { state } = await begin(x.st, "strava");
    expect(result(await oauthCallback("strava", params({ ...ok, state }), x.d)).result).toBe("ok");
    expect(x.strava.events).toEqual(["claim", "save"]);
    expect(x.strava.row?.refresh_token).toBe(STRAVA_REFRESH);
  });
  it("the lock busy for a moment: waits and saves", async () => {
    const x = deps({ strava: stravaTable({ row: true, busy: 2 }) });
    const { state } = await begin(x.st, "strava");
    expect(result(await oauthCallback("strava", params({ ...ok, state }), x.d)).result).toBe("ok");
    expect(x.strava.row?.refresh_token).toBe(STRAVA_REFRESH);
  });
  it("the lock never frees: nothing written, the phone is told it failed", async () => {
    const x = deps({ strava: stravaTable({ row: true, busy: 99 }) });
    const { state } = await begin(x.st, "strava");
    expect(result(await oauthCallback("strava", params({ ...ok, state }), x.d)).result).toBe("failed");
    expect(x.strava.row?.refresh_token).toBe("old");
  });
  it("an unticked box: 'Strava needs access', the code is not even swapped", async () => {
    for (const scope of ["read,profile:read_all", "read,activity:read_all", "read", ""]) {
      const x = deps();
      const { state } = await begin(x.st, "strava");
      expect(result(await oauthCallback("strava", params({ code: CODE, scope, state }), x.d)).result).toBe("scope");
      expect(x.p.calls).toHaveLength(0);
      expect(x.strava.row).toBeNull();
    }
  });
  it("Strava refuses the code: nothing stored", async () => {
    const x = deps({ p: providers({ stravaToken: 400 }) });
    const { state } = await begin(x.st, "strava");
    expect(result(await oauthCallback("strava", params({ ...ok, state }), x.d)).result).toBe("failed");
    expect(x.strava.row).toBeNull();
  });
});

describe("nothing leaks", () => {
  it("no code, token or secret in the address the phone is sent to or in a log line, whatever happens", async () => {
    const cases: [string, ReturnType<typeof providers>, Record<string, string>][] = [
      ["polar", providers(), { code: CODE }], ["polar", providers({ polarToken: 401 }), { code: CODE }],
      ["polar", providers({ down: true }), { code: CODE }], ["strava", providers(), { code: CODE, scope: "activity:read_all,profile:read_all" }],
      ["strava", providers({ stravaToken: 500 }), { code: CODE, scope: "activity:read_all,profile:read_all" }],
    ];
    for (const [prov, p, q] of cases) {
      const x = deps({ p });
      const { state } = await begin(x.st, prov);
      const loc = await oauthCallback(prov, params({ ...q, state }), x.d);
      for (const s of [...SECRETS, state]) {
        expect(loc).not.toContain(s);
        for (const l of x.logs) expect(l).not.toContain(s);
      }
    }
  });
});

describe("disconnect", () => {
  it("deletes only the token and answers the new status", async () => {
    const gone: string[] = [];
    const r = await providerDisconnect({ provider: "strava" }, async (p) => { gone.push(p); });
    expect(r).toEqual({ status: 200, body: { strava: { state: "none", last_success_at: null } } });
    expect(gone).toEqual(["strava"]);
    expect((await providerDisconnect({ provider: "nope" }, async () => {})).status).toBe(400);
  });
});
