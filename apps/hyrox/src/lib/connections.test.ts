import { describe, expect, it } from "vitest";
import { connectionStatus, handleConnections, type ConnectionDeps } from "../../supabase/functions/_shared/connections";
import type { StateRow } from "../../supabase/functions/_shared/wellness";

const NOW = new Date("2026-12-27T09:00:00Z");
const polar = (last_success_at: string | null, last_error: string | null = null): StateRow =>
  ({ source: "polar", last_attempt_at: "2026-12-27T07:00:00Z", last_success_at, last_error });
type GKey = { last_ok_at: string | null; last_error_kind: string | null } | null;
const deps = (o: Partial<{ polar: boolean; strava: boolean; state: StateRow | null; garmin: GKey }>): ConnectionDeps => ({
  hasPolarToken: async () => o.polar ?? false,
  hasStravaToken: async () => o.strava ?? false,
  polarState: async () => o.state ?? null,
  garminKey: async () => o.garmin ?? null,
  now: () => NOW,
});
const NONE = { state: "none", last_success_at: null };

describe("connections: status", () => {
  it("connected when the token rows exist and Polar ran fine in the last 36 h", async () => {
    const r = await connectionStatus({ action: "status" }, deps({ polar: true, strava: true, state: polar("2026-12-27T07:02:00Z") }));
    expect(r).toEqual({ status: 200, body: {
      polar: { state: "connected", last_success_at: "2026-12-27T07:02:00Z" },
      strava: { state: "connected", last_success_at: null },
      garmin: NONE,
    } });
  });
  it("Polar problem: last run failed, or no success for more than 36 h, or never", async () => {
    const failed = await connectionStatus({ action: "status" }, deps({ polar: true, state: polar("2026-12-27T07:02:00Z", "auth: token rejected") }));
    expect((failed.body as { polar: unknown }).polar).toEqual({ state: "problem", last_success_at: "2026-12-27T07:02:00Z" });
    const stale = await connectionStatus({ action: "status" }, deps({ polar: true, state: polar("2026-12-25T20:59:00Z") }));
    expect((stale.body as { polar: { state: string } }).polar.state).toBe("problem");
    const edge = await connectionStatus({ action: "status" }, deps({ polar: true, state: polar("2026-12-25T21:00:00Z") }));
    expect((edge.body as { polar: { state: string } }).polar.state).toBe("connected"); // exactly 36 h is fine
    const never = await connectionStatus({ action: "status" }, deps({ polar: true, state: null }));
    expect((never.body as { polar: unknown }).polar).toEqual({ state: "problem", last_success_at: null });
  });
  it("none without a token row; never a token, user id or raw error in the answer", async () => {
    const r = await connectionStatus({ action: "status" }, deps({ state: polar("2026-12-27T07:02:00Z", "auth: secret detail") }));
    expect(r.body).toEqual({ polar: { state: "none", last_success_at: "2026-12-27T07:02:00Z" }, strava: { state: "none", last_success_at: null }, garmin: NONE });
    expect(JSON.stringify(r.body)).not.toMatch(/secret|auth:/);
  });
  it("Garmin: connected with a key, problem once the key has expired, a missed morning is not a problem", async () => {
    const g = async (garmin: GKey) => ((await connectionStatus({ action: "status" }, deps({ garmin }))).body as { garmin: unknown }).garmin;
    expect(await g({ last_ok_at: "2026-12-27T06:00:00Z", last_error_kind: null })).toEqual({ state: "connected", last_success_at: "2026-12-27T06:00:00Z" });
    expect(await g({ last_ok_at: "2026-12-26T06:00:00Z", last_error_kind: "no_answer" })).toEqual({ state: "connected", last_success_at: "2026-12-26T06:00:00Z" });
    expect(await g({ last_ok_at: "2026-12-26T06:00:00Z", last_error_kind: "expired" })).toEqual({ state: "problem", last_success_at: "2026-12-26T06:00:00Z" });
  });
  it("only `status` here; the actions go through handleConnections", async () => {
    expect(await connectionStatus({ action: "connect" } as never, deps({}))).toMatchObject({ status: 400 });
    expect(await connectionStatus(null as never, deps({}))).toMatchObject({ status: 400 });
  });
});

describe("connections: actions", () => {
  const garmin = {
    connect: async (b: unknown) => ({ status: 200, body: { garmin: { state: "connected", got: b } } }),
    disconnect: async () => ({ status: 200, body: { garmin: { state: "none", last_success_at: null } } }),
  };
  it("routes status, garmin_connect and garmin_disconnect; anything else is a bad request", async () => {
    expect((await handleConnections({ action: "status" }, deps({}), garmin)).status).toBe(200);
    expect(await handleConnections({ action: "garmin_connect", key: "k" }, deps({}), garmin))
      .toEqual({ status: 200, body: { garmin: { state: "connected", got: { action: "garmin_connect", key: "k" } } } });
    expect((await handleConnections({ action: "garmin_disconnect" }, deps({}), garmin)).body).toEqual({ garmin: NONE });
    expect((await handleConnections({ action: "strava_disconnect" }, deps({}), garmin)).status).toBe(400);
    expect((await handleConnections(null, deps({}), garmin)).status).toBe(400);
  });
  it("routes signin_url and disconnect (Polar and Strava sign-in, part C) with the whole request", async () => {
    const acts = {
      ...garmin,
      signin: async (b: unknown) => ({ status: 200, body: { url: "https://x", got: b } }),
      providerDisconnect: async (b: unknown) => ({ status: 200, body: { got: b } }),
    };
    expect(await handleConnections({ action: "signin_url", provider: "polar", return_to: "o" } as never, deps({}), acts))
      .toEqual({ status: 200, body: { url: "https://x", got: { action: "signin_url", provider: "polar", return_to: "o" } } });
    expect(await handleConnections({ action: "disconnect", provider: "strava" } as never, deps({}), acts))
      .toEqual({ status: 200, body: { got: { action: "disconnect", provider: "strava" } } });
  });
});
