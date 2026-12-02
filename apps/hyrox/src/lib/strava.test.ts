import { describe, expect, it, vi } from "vitest";
import { handle, isRun, lapsOf, summarize, type Deps, type StravaActivity, type TokenRow, type TokenStore } from "../../supabase/functions/strava/lib";
import { PLAN, log } from "./fixtures";
import { stravaLog } from "./logs";
import { runSplits, runStats } from "./logview";
import { sessionsOn } from "./plan";
import { stravaRow, takenBy } from "./stravaview";

const NOW = 1_764_576_000; // 2025-12-01T08:00:00Z, any fixed second
const act = (over: Partial<StravaActivity> = {}): StravaActivity => ({
  id: 111, name: "Morning Run", type: "Run", sport_type: "Run", start_date: "2026-12-01T12:10:00Z", start_date_local: "2026-12-01T07:10:00Z",
  distance: 5120, moving_time: 1880, elapsed_time: 1950, average_heartrate: 142.4, max_heartrate: 158.6, ...over,
});
const res = (status: number, body: unknown) => new Response(JSON.stringify(body), { status });

/** Same lock rules as the SQL functions (claim when free or own; save only with the lock). */
function memTokens(row: TokenRow | null, lockedBy: string | null = null) {
  const st = { row, lock: lockedBy, saved: [] as TokenRow[], released: 0 };
  const store: TokenStore = {
    read: async () => (st.row ? { ...st.row } : null),
    claim: async (owner) => { if (!st.row || (st.lock && st.lock !== owner)) return null; st.lock = owner; return { ...st.row }; },
    save: async (owner, t) => { if (st.lock !== owner) return false; st.row = { ...t }; st.saved.push(t); st.lock = null; return true; },
    release: async (owner) => { if (st.lock === owner) { st.lock = null; st.released++; } },
  };
  return { st, store };
}

function deps(over: Partial<Deps> = {}, token: TokenRow | null = { refresh_token: "r1", access_token: "a1", expires_at: NOW + 3600 }) {
  const mem = memTokens(token);
  const saved = mem.st.saved;
  const calls: string[] = [];
  const d: Deps = {
    fetch: vi.fn(async (url: string | URL | Request) => {
      const u = String(url);
      calls.push(u);
      if (u.includes("/oauth/token")) return res(200, { access_token: "a2", refresh_token: "r2", expires_at: NOW + 21600 });
      if (u.includes("/athlete/activities")) return res(200, [act(), act({ id: 222, type: "Ride", sport_type: "Ride" }),
        act({ id: 333, sport_type: "TrailRun", start_date: "2026-11-30T12:00:00Z", start_date_local: "2026-11-30T07:00:00Z" })]);
      if (u.includes("/activities/111")) return res(200, act({
        laps: [{ lap_index: 1, distance: 1000, moving_time: 370, average_heartrate: 138, max_heartrate: 145 },
          { lap_index: 2, distance: 1000, moving_time: 365, average_heartrate: 144, max_heartrate: 150 }],
        splits_metric: [{ split: 1, distance: 1000, moving_time: 370, average_heartrate: 138 }],
      }));
      return res(404, {});
    }) as unknown as typeof fetch,
    nowS: () => NOW, clientId: "id", clientSecret: "secret",
    tokens: mem.store, owner: "edge", sleep: async () => {}, attached: async () => ({}),
    ...over,
  };
  return { d, saved, calls, mem };
}

describe("strava function core", () => {
  it("lists runs only (Run, TrailRun), newest first, with the time window", async () => {
    const { d, calls } = deps();
    const out = await handle({ action: "runs", days: 3 }, d);
    expect(out.status).toBe(200);
    const runs = (out.body as { runs: { id: string }[] }).runs;
    expect(runs.map((r) => r.id)).toEqual(["111", "333"]);
    expect(calls[0]).toContain(`after=${NOW - 3 * 86400}`);
    expect(isRun({ sport_type: "Ride" })).toBe(false);
  });

  it("refreshes an expired token and saves the rotated refresh token", async () => {
    const { d, saved, calls } = deps({}, { refresh_token: "r1", access_token: "old", expires_at: NOW + 60 });
    await handle({ action: "runs" }, d);
    expect(calls[0]).toContain("/oauth/token");
    expect(saved).toEqual([{ refresh_token: "r2", access_token: "a2", expires_at: NOW + 21600 }]);
  });

  it("waits for the CLI's refresh instead of refreshing too (one refresh at a time)", async () => {
    const mem = memTokens({ refresh_token: "r1", access_token: "old", expires_at: NOW - 10 }, "cli");
    let slept = 0;
    const { d, calls } = deps({ tokens: mem.store, sleep: async () => {
      if (++slept === 2) { mem.st.row = { refresh_token: "rC", access_token: "aC", expires_at: NOW + 21600 }; mem.st.lock = null; }
    } });
    expect((await handle({ action: "runs" }, d)).status).toBe(200);
    expect(calls.some((u) => u.includes("/oauth/token"))).toBe(false);
    expect(mem.st.row?.refresh_token).toBe("rC");
  });

  it("a refused refresh drops the lock; a lock never freed → strava_busy", async () => {
    const mem = memTokens({ refresh_token: "r1", access_token: null, expires_at: null });
    const bad = deps({ tokens: mem.store, fetch: (async () => res(400, {})) as unknown as typeof fetch });
    expect(await handle({ action: "runs" }, bad.d)).toMatchObject({ status: 502, body: { error: "strava_auth" } });
    expect(mem.st.lock).toBeNull();
    let t = NOW;
    const stuck = memTokens({ refresh_token: "r1", access_token: null, expires_at: null }, "cli");
    const busy = deps({ tokens: stuck.store, nowS: () => (t += 5) });
    expect(await handle({ action: "runs" }, busy.d)).toMatchObject({ status: 503, body: { error: "strava_busy" } });
  });

  it("no token → strava_not_configured; refresh refused → strava_auth", async () => {
    expect((await handle({ action: "runs" }, deps({}, null).d))).toMatchObject({ status: 503, body: { error: "strava_not_configured" } });
    const bad = deps({ fetch: (async () => res(400, {})) as unknown as typeof fetch }, { refresh_token: "r1", access_token: null, expires_at: null });
    expect(await handle({ action: "runs" }, bad.d)).toMatchObject({ status: 502, body: { error: "strava_auth" } });
  });

  it("marks runs already attached; refuses attaching one held by another log", async () => {
    const { d } = deps({ attached: async () => ({ "111": "log_w_9" }) });
    const out = await handle({ action: "runs" }, d);
    expect((out.body as { runs: { id: string; attached_log_id: string | null }[] }).runs[0].attached_log_id).toBe("log_w_9");
    expect(await handle({ action: "run", id: "111", log_id: "log_w_1" }, d)).toMatchObject({ status: 409, body: { error: "already_attached" } });
    expect((await handle({ action: "run", id: "111", log_id: "log_w_9" }, d)).status).toBe(200); // same log: fine
  });

  it("one run: summary + laps + km splits; bad id and rate limit are clean errors", async () => {
    const { d } = deps();
    const out = await handle({ action: "run", id: "111" }, d);
    expect(out.body).toMatchObject({ run: {
      id: "111", distance_km: 5.12, moving_s: 1880, pace_s_per_km: 367, avg_hr: 142, max_hr: 159, local: "2026-12-01T07:10:00",
      laps: [{ n: 1, distance_km: 1, moving_s: 370, pace_s_per_km: 370, avg_hr: 138, max_hr: 145 }, { n: 2 }],
      splits: [{ n: 1, avg_hr: 138, max_hr: null }],
    } });
    expect(await handle({ action: "run", id: "x1" }, d)).toMatchObject({ status: 400 });
    const limited = deps({ fetch: (async () => res(429, {})) as unknown as typeof fetch });
    expect(await handle({ action: "runs" }, limited.d)).toMatchObject({ status: 429, body: { error: "strava_rate_limit" } });
    expect(lapsOf(undefined)).toEqual([]);
  });
});

describe("LOG from Strava in the app", () => {
  const ref = () => sessionsOn(PLAN, {}, "2026-12-01").find((s) => s.kind === "run")!;
  const detail = () => ({ ...summarize(act()), laps: lapsOf([{ lap_index: 1, distance: 1000, moving_time: 370, max_heartrate: 150 },
    { lap_index: 2, distance: 1000, moving_time: 360 }]), splits: [] });

  it("row text and 'already attached' (server or this phone)", () => {
    const r = summarize(act());
    expect(stravaRow(r)).toEqual({ when: "Tue 1 Dec · 07:10", stats: "5.12 km · 31:20 · 6:07 /km" });
    expect(takenBy(r, {}, "log_w_1")).toBeNull();
    expect(takenBy({ ...r, attached_log_id: "log_w_9" }, {}, "log_w_1")).toBe("log_w_9");
    expect(takenBy({ ...r, attached_log_id: "log_w_1" }, {}, "log_w_1")).toBeNull();
    const other = log({ id: "log_w_7", kind: "run", payload: { strava_id: "111" } });
    expect(takenBy(r, { log_w_7: other }, "log_w_1")).toBe("log_w_7");
    expect(takenBy(r, { log_w_7: { ...other, deleted: true } }, "log_w_1")).toBeNull();
  });

  it("attaching makes the planned run done from Strava with km, time, pace, HR, laps", () => {
    const l = stravaLog(ref(), detail(), null, "2026-12-01T13:00:00.000Z");
    expect(l).toMatchObject({
      id: "log_w_1", planned_session_id: "w_1", date: "2026-12-01", kind: "run", status: "done", source: "strava",
      started_at: "2026-12-01T12:10:00Z", ended_at: "2026-12-01T12:42:30.000Z", deleted: false,
      payload: { distance_km: 5.12, duration_seconds: 1880, strava_id: "111", pace_s_per_km: 367, avg_hr: 142, max_hr: 159 },
    });
    expect(runStats(l)).toEqual({ distance: "5.12 km", time: "31:20", pace: "6:07", hr: "142" });
    expect(runSplits(l)).toEqual([{ km: "1", pace: "6:10", avg: "—", max: "150" }, { km: "2", pace: "6:00", avg: "—", max: "—" }]);
  });

  it("a note already written stays; a cancelled run logged after all is unflagged", () => {
    const missed = log({ id: "log_w_1", kind: "run", status: "missed", flag_for_coach: true, notes: "too cold" });
    const l = stravaLog(ref(), detail(), missed, "2026-12-01T13:00:00.000Z");
    expect(l).toMatchObject({ status: "done", notes: "too cold", flag_for_coach: false });
  });
});
