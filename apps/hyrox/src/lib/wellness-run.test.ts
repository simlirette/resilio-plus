import { describe, expect, it } from "vitest";
import { runWellness, type RawRow, type StateRow, type WellnessDeps, type WellnessStore } from "../../supabase/functions/_shared/wellness";
import sleep from "./__fixtures__/wellness/sleep.json";
import recharge from "./__fixtures__/wellness/nightly_recharge.json";
import activities from "./__fixtures__/wellness/activities.json";

const NOW = new Date("2030-01-04T07:00:00Z");
const TOKEN = "polar-token-secret";
const KEY = "intervals-key-secret";

function store(init: { token?: string | null; state?: StateRow[]; raw?: RawRow[] } = {}) {
  const s = {
    raw: [...(init.raw ?? [])] as RawRow[], days: new Map<string, unknown>(), state: [...(init.state ?? [])] as StateRow[],
  };
  const api: WellnessStore = {
    polarToken: async () => (init.token === undefined ? TOKEN : init.token),
    state: async () => s.state,
    upsertRaw: async (rows) => {
      for (const r of rows) {
        const i = s.raw.findIndex((x) => x.source === r.source && x.day === r.day && x.grp === r.grp);
        if (i >= 0) s.raw[i] = r; else s.raw.push(r);
      }
    },
    rawFor: async (days) => (days === "all" ? s.raw : s.raw.filter((r) => days.includes(r.day))),
    upsertDays: async (rows) => { for (const r of rows) s.days.set(r.day, r); },
    saveState: async (row) => { s.state = [...s.state.filter((x) => x.source !== row.source), row]; },
  };
  return { s, api };
}

function http(routes: Record<string, { status: number; body?: unknown }>, seen: string[] = []): typeof fetch {
  return (async (input: RequestInfo | URL, init?: RequestInit) => {
    const url = String(input);
    seen.push(`${url} ${JSON.stringify(init?.headers ?? {})}`);
    const key = Object.keys(routes).find((k) => url.includes(k));
    const r = key ? routes[key] : { status: 404 };
    return new Response(r.body === undefined ? null : JSON.stringify(r.body), { status: r.status });
  }) as typeof fetch;
}

const ok = {
  "/v3/users/sleep": { status: 200, body: sleep },
  "/v3/users/nightly-recharge": { status: 200, body: recharge },
  "/v3/users/activities": { status: 200, body: activities },
  "/wellness?": { status: 200, body: [{ id: "2030-01-02", restingHR: 55, hrv: 50 }] },
};

function deps(over: Partial<WellnessDeps> = {}, st = store()): WellnessDeps {
  return { fetch: http(ok), now: () => NOW, store: st.api, intervals: { key: KEY, athleteId: "i1" }, ...over };
}

describe("runWellness", () => {
  it("fetches both sources, writes raw, resolves touched days, records state", async () => {
    const st = store();
    const seen: string[] = [];
    const out = await runWellness({}, deps({ fetch: http(ok, seen) }, st), { privileged: false });
    expect(out.status).toBe(200);
    const body = out.body as { sources: Record<string, { ok: boolean; days: number }>; resolved_days: number };
    expect(body.sources.polar).toMatchObject({ ok: true });
    expect(body.sources.intervals).toMatchObject({ ok: true, days: 1 });
    expect(body.resolved_days).toBe(2);
    const day = st.s.days.get("2030-01-02") as { vals: Record<string, number>; src: Record<string, string> };
    expect(day.vals).toMatchObject({ hrv: 63, restingHR: 55, sleepSecs: 25400, steps: 9100 });
    expect(day.src).toMatchObject({ hrv: "polar", restingHR: "intervals" });
    expect(st.s.state.map((x) => x.source).sort()).toEqual(["intervals", "polar"]);
    expect(seen.some((l) => l.includes(`Bearer ${TOKEN}`))).toBe(true);
    expect(JSON.stringify(out.body)).not.toContain(TOKEN);
    expect(JSON.stringify(out.body)).not.toContain(KEY);
  });

  it("throttles a user call within 15 min of the last attempt of both sources", async () => {
    const recent = new Date(NOW.getTime() - 5 * 60e3).toISOString();
    const st = store({ state: [
      { source: "polar", last_attempt_at: recent, last_success_at: recent, last_error: null },
      { source: "intervals", last_attempt_at: recent, last_success_at: recent, last_error: null }] });
    const seen: string[] = [];
    const out = await runWellness({}, deps({ fetch: http(ok, seen) }, st), { privileged: false });
    expect((out.body as { throttled: boolean }).throttled).toBe(true);
    expect(seen).toEqual([]);
  });

  it("privileged calls are never throttled", async () => {
    const recent = new Date(NOW.getTime() - 60e3).toISOString();
    const st = store({ state: [{ source: "polar", last_attempt_at: recent, last_success_at: recent, last_error: null },
      { source: "intervals", last_attempt_at: recent, last_success_at: recent, last_error: null }] });
    const out = await runWellness({}, deps({}, st), { privileged: true });
    expect((out.body as { throttled?: boolean }).throttled).toBeUndefined();
  });

  it("polar 401 is an auth error for polar only; intervals still saved", async () => {
    const st = store();
    const out = await runWellness({}, deps({ fetch: http({ ...ok, "/v3/users/sleep": { status: 401 } }) }, st), { privileged: false });
    const b = out.body as { sources: Record<string, { ok: boolean; error?: string }> };
    expect(b.sources.polar.ok).toBe(false);
    expect(b.sources.polar.error).toContain("sign in again in the app");
    expect(b.sources.intervals.ok).toBe(true);
    expect(st.s.raw.every((r) => r.source === "intervals")).toBe(true);
    expect(st.s.state.find((x) => x.source === "polar")!.last_error).toContain("auth");
  });

  it("no polar token and no intervals config are config errors, not crashes", async () => {
    const out = await runWellness({}, deps({ intervals: null }, store({ token: null })), { privileged: false });
    const b = out.body as { sources: Record<string, { ok: boolean; error?: string }> };
    expect(b.sources.polar.error).toContain("isn't connected");
    expect(b.sources.intervals.error).toContain("not set up");
  });

  it("wrong polar shape is a schema error and writes no polar rows", async () => {
    const st = store();
    await runWellness({}, deps({ fetch: http({ ...ok, "/v3/users/nightly-recharge": { status: 200, body: { oops: 1 } } }) }, st), { privileged: false });
    expect(st.s.raw.some((r) => r.source === "polar")).toBe(false);
    expect(st.s.state.find((x) => x.source === "polar")!.last_error).toContain("schema");
  });

  it("rebuild all is privileged only and resolves every stored day", async () => {
    const stored: RawRow[] = [{ source: "intervals", day: "2025-11-20", grp: "wellness", vals: { hrv: 70 }, provider_id: null, device: null, fetched_at: null }];
    expect((await runWellness({ rebuild: "all" }, deps({}, store({ raw: stored })), { privileged: false })).status).toBe(403);
    const st = store({ raw: stored });
    const out = await runWellness({ rebuild: "all" }, deps({}, st), { privileged: true });
    expect(st.s.days.has("2025-11-20")).toBe(true);
    expect((out.body as { resolved_days: number }).resolved_days).toBe(3);
  });

  it("204 / 404 from polar mean no data, not an error", async () => {
    const out = await runWellness({}, deps({ fetch: http({ "/wellness?": ok["/wellness?"] }) }), { privileged: false });
    expect((out.body as { sources: Record<string, { ok: boolean }> }).sources.polar.ok).toBe(true);
  });

  it("force does not bypass the throttle for a non-privileged call", async () => {
    const recent = new Date(NOW.getTime() - 5 * 60e3).toISOString();
    const st = store({ state: [
      { source: "polar", last_attempt_at: recent, last_success_at: recent, last_error: null },
      { source: "intervals", last_attempt_at: recent, last_success_at: recent, last_error: null }] });
    const seen: string[] = [];
    const out = await runWellness({ force: true }, deps({ fetch: http(ok, seen) }, st), { privileged: false });
    expect((out.body as { throttled: boolean }).throttled).toBe(true);
    expect(seen).toEqual([]);
  });

  it("intervals window: newest = UTC today + 1 day, oldest = newest - 15 days", async () => {
    const seen: string[] = [];
    await runWellness({}, deps({ fetch: http(ok, seen) }), { privileged: true });
    const url = seen.find((l) => l.includes("/wellness?"))!;
    expect(url).toContain("oldest=2029-12-21&newest=2030-01-05");
  });

  it("duplicate polar days never reach upsertRaw twice", async () => {
    const st = store();
    const batches: RawRow[][] = [];
    const api = { ...st.api, upsertRaw: async (rows: RawRow[]) => { batches.push(rows); await st.api.upsertRaw(rows); } };
    const acts = [{ start_time: "2030-01-02T08:00:00", steps: 100 }, { start_time: "2030-01-02T18:00:00", steps: 200 }];
    const out = await runWellness({}, deps({ fetch: http({ ...ok, "/v3/users/activities": { status: 200, body: acts } }), store: api }), { privileged: true });
    const keys = batches.flat().map((r) => `${r.source}|${r.day}|${r.grp}`);
    expect(new Set(keys).size).toBe(keys.length);
    expect((out.body as { sources: Record<string, { ok: boolean }> }).sources.polar.ok).toBe(true);
    expect(st.s.raw.find((r) => r.grp === "activity")!.vals.steps).toBe(200);
  });

  it("both sources empty: no resolve write, 0 days, no crash", async () => {
    const st = store();
    let called = 0;
    const api = { ...st.api, upsertDays: async () => { called++; } };
    const out = await runWellness({}, deps({ fetch: http({ "/v3/users/sleep": { status: 204 }, "/v3/users/nightly-recharge": { status: 204 }, "/v3/users/activities": { status: 204 }, "/wellness?": { status: 200, body: [] } }), store: api }), { privileged: true });
    expect(called).toBe(0);
    expect((out.body as { resolved_days: number }).resolved_days).toBe(0);
  });
});
