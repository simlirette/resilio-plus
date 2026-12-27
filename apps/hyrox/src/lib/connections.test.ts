import { describe, expect, it } from "vitest";
import { connectionStatus, type ConnectionDeps } from "../../supabase/functions/_shared/connections";
import type { StateRow } from "../../supabase/functions/_shared/wellness";

const NOW = new Date("2026-12-27T09:00:00Z");
const polar = (last_success_at: string | null, last_error: string | null = null): StateRow =>
  ({ source: "polar", last_attempt_at: "2026-12-27T07:00:00Z", last_success_at, last_error });
const deps = (o: Partial<{ polar: boolean; strava: boolean; state: StateRow | null }>): ConnectionDeps => ({
  hasPolarToken: async () => o.polar ?? false,
  hasStravaToken: async () => o.strava ?? false,
  polarState: async () => o.state ?? null,
  now: () => NOW,
});

describe("connections: status", () => {
  it("connected when the token rows exist and Polar ran fine in the last 36 h", async () => {
    const r = await connectionStatus({ action: "status" }, deps({ polar: true, strava: true, state: polar("2026-12-27T07:02:00Z") }));
    expect(r).toEqual({ status: 200, body: {
      polar: { state: "connected", last_success_at: "2026-12-27T07:02:00Z" },
      strava: { state: "connected", last_success_at: null },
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
    expect(r.body).toEqual({ polar: { state: "none", last_success_at: "2026-12-27T07:02:00Z" }, strava: { state: "none", last_success_at: null } });
    expect(JSON.stringify(r.body)).not.toMatch(/secret|auth:/);
  });
  it("only `status`", async () => {
    expect(await connectionStatus({ action: "connect" } as never, deps({}))).toMatchObject({ status: 400 });
    expect(await connectionStatus(null as never, deps({}))).toMatchObject({ status: 400 });
  });
});
