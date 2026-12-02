import { describe, expect, it } from "vitest";
import {
  buildSteps, fitPlan, handleLog, handlePlan, sha256Hex, stationKey, validateBody,
  type LogDeps, type LogRow, type PlanDeps, type PlannedRow, type TokenInfo,
} from "../../supabase/functions/_shared/watch";

const TOKEN = "t".repeat(40);
const ATH = "ath-1";
const NOW = Date.parse("2026-12-02T10:00:00Z");

async function tokens(over: Partial<TokenInfo> = {}) {
  const hash = await sha256Hex(TOKEN);
  const touched: string[] = [];
  return {
    touched,
    findToken: async (h: string) => (h === hash ? { id: "tok-1", athlete_id: ATH, revoked_at: null, ...over } : null),
    touch: async (id: string) => { touched.push(id); },
  };
}

const hyrox = (id: string, date: string, over: Record<string, unknown> = {}): PlannedRow => ({
  id, date, kind: "hyrox", title: "HYROX intervals", time_of_day: null,
  payload: {
    rounds: 2, rest_between_rounds_seconds: 120,
    segments: [
      { segment_type: "run", distance_m: 1000, pace_s_per_km: 270 },
      { segment_type: "station", station: "ski_erg", distance_m: 1000, split_s_per_500m: 125, rest_after_seconds: 30 },
      { segment_type: "station", station: "wall_balls", reps: 50, load_kg: 6 },
    ],
    ...over,
  },
});

async function planDeps(rows: PlannedRow[], over: Partial<PlanDeps> = {}) {
  const t = await tokens();
  const logs: string[] = [];
  const deps: PlanDeps = {
    ...t, nowMs: () => NOW, log: (m) => logs.push(m), timezone: async () => "Europe/Prague",
    sessionsInRange: async (_a, from, to) => rows.filter((r) => r.date >= from && r.date <= to),
    sessionsByIds: async (_a, ids) => rows.filter((r) => ids.includes(r.id)),
    overrides: async () => [], lastActuals: async () => ({}), ...over,
  };
  return { deps, logs, touched: t.touched };
}

describe("stationKey", () => {
  it("maps coach, phone and watch names to canonical keys", () => {
    expect(stationKey("ski_erg")).toBe("skierg");
    expect(stationKey("SkiErg 1000 m")).toBe("skierg");
    expect(stationKey("Sled Push")).toBe("sled_push");
    expect(stationKey("sled_pull")).toBe("sled_pull");
    expect(stationKey("Burpee BJ")).toBe("burpee_broad_jumps");
    expect(stationKey("Row")).toBe("row");
    expect(stationKey("Farmers Carry")).toBe("farmers_carry");
    expect(stationKey("sandbag_lunges")).toBe("sandbag_lunges");
    expect(stationKey("Wall Balls")).toBe("wall_balls");
    expect(stationKey("Run")).toBe("run");
    expect(stationKey("Roxzone")).toBe("roxzone");
    expect(stationKey("Bicep curl")).toBe("other");
  });
});

describe("buildSteps", () => {
  it("builds rounds with rests; tt only from plan numbers", () => {
    const s = buildSteps(hyrox("h1", "2026-12-02").payload as never);
    expect(s.map((x) => x.k)).toEqual(["run", "stn", "rest", "stn", "rest", "run", "stn", "rest", "stn"]);
    expect(s[0]).toMatchObject({ n: "Run", dist: 1000, pace: 270, tt: 270 });
    expect(s[1]).toMatchObject({ n: "SkiErg", dist: 1000, tt: 250 });
    expect(s[3]).toEqual({ k: "stn", n: "Wall Balls", reps: 50, load: 6, rnd: 1 }); // no target given -> no tt
    expect(s[4]).toEqual({ k: "rest", n: "Rest", dur: 120 });
  });
  it("adds ls only for the same variant", () => {
    const s = buildSteps(hyrox("h1", "2026-12-02").payload as never, { "skierg|1000||": 262, "wall_balls||50|7": 200 });
    expect(s[1].ls).toBe(262);
    expect(s[3].ls).toBeUndefined();
  });
});

describe("watch-plan", () => {
  it("401 without, with a short, an unknown or a revoked code", async () => {
    const { deps } = await planDeps([]);
    expect((await handlePlan(null, deps)).status).toBe(401);
    expect((await handlePlan("short", deps)).status).toBe(401);
    expect((await handlePlan("x".repeat(40), deps)).status).toBe(401);
    const rev = await planDeps([], { ...(await tokens({ revoked_at: "2026-12-01T00:00:00Z" })) });
    expect((await handlePlan(TOKEN, rev.deps)).status).toBe(401);
  });

  it("today + next 2 days, steps only on HYROX, last_used touched", async () => {
    const rows = [
      hyrox("h1", "2026-12-02"),
      { id: "s1", date: "2026-12-03", kind: "strength", title: "Legs", payload: { exercises: [] } },
      { id: "w1", date: "2026-12-04", kind: "run", title: "Easy run", payload: {} },
      hyrox("h9", "2026-12-05"), hyrox("h0", "2026-12-01"),
    ];
    const { deps, touched } = await planDeps(rows);
    const r = await handlePlan(TOKEN, deps);
    const doc = r.body as { v: number; gen: string; sessions: { id: string; steps?: unknown[]; d: string }[] };
    expect(r.status).toBe(200);
    expect(doc.v).toBe(1);
    expect(doc.sessions.map((s) => s.id)).toEqual(["h1", "s1", "w1"]);
    expect(doc.sessions[0].steps?.length).toBe(9);
    expect(doc.sessions[1]).toEqual({ id: "s1", d: "2026-12-03", t: "Legs", k: "strength" });
    expect(touched).toEqual(["tok-1"]);
  });

  it("uses the athlete's zone for today (late evening UTC is already tomorrow in Prague)", async () => {
    const late = Date.parse("2026-12-02T23:30:00Z");
    const { deps } = await planDeps([hyrox("h1", "2026-12-02"), hyrox("h2", "2026-12-03")], { nowMs: () => late });
    const doc = (await handlePlan(TOKEN, deps)).body as { sessions: { id: string }[] };
    expect(doc.sessions.map((s) => s.id)).toEqual(["h2"]);
  });

  it("applies moves: moved in shows, moved out hides", async () => {
    const rows = [hyrox("h1", "2026-12-02"), hyrox("h8", "2026-12-20")];
    const { deps } = await planDeps(rows, {
      overrides: async () => [{ planned_session_id: "h1", new_date: "2026-12-09" }, { planned_session_id: "h8", new_date: "2026-12-03" }],
    });
    const doc = (await handlePlan(TOKEN, deps)).body as { sessions: { id: string; d: string }[] };
    expect(doc.sessions.map((s) => [s.id, s.d])).toEqual([["h8", "2026-12-03"]]);
  });

  it("unknown step kind or station never breaks the plan", async () => {
    const row = hyrox("h1", "2026-12-02", { segments: [{ segment_type: "station", station: "Yoga Flow", reps: 3 }, { segment_type: "weird" }] });
    const { deps } = await planDeps([row]);
    const doc = (await handlePlan(TOKEN, deps)).body as { sessions: { steps: { n: string }[] }[] };
    expect(doc.sessions[0].steps[0].n).toBe("Yoga Flow");
  });

  it("trims in order ls, tt, names; size stays under the cap and trimming is logged", async () => {
    const segs = Array.from({ length: 24 }, (_, i) => ({
      segment_type: "station", station: `Long custom station number ${i}`, distance_m: 1000 + i, split_s_per_500m: 120,
    }));
    const last = Object.fromEntries(segs.map((_, i) => [`other|${1000 + i}||`, 300]));
    const { deps, logs } = await planDeps([hyrox("h1", "2026-12-02", { rounds: 3, segments: segs })], { lastActuals: async () => last });
    const r = await handlePlan(TOKEN, deps);
    const size = new TextEncoder().encode(JSON.stringify(r.body)).length;
    expect(size).toBeLessThanOrEqual(4096);
    expect(logs[0]).toMatch(/dropped ls/);
    expect(logs.some((l) => /dropped tt/.test(l))).toBe(true);
  });

  it("small plans are untouched (ls kept)", () => {
    const doc = { v: 1 as const, gen: "x", sessions: [{ id: "a", d: "2026-12-02", t: "T", k: "hyrox", steps: [{ k: "stn", n: "SkiErg", dist: 1000, tt: 250, ls: 260 }] }] };
    const logs: string[] = [];
    expect(fitPlan(doc, (m) => logs.push(m)).sessions[0].steps![0].ls).toBe(260);
    expect(logs).toEqual([]);
  });
});

const body = (over: Record<string, unknown> = {}) => ({
  v: 1, rid: "w-abc-1", sid: "h1", start: 1_796_137_387, end: 1_796_139_187,
  steps: [{ i: 0, k: "run", n: "Run", s: 262, dist: 1000, hr: 158, hrx: 171 }], undo: 1, rpe: 7, ...over,
});

async function logDeps(over: Partial<LogDeps> = {}) {
  const t = await tokens();
  const rows: LogRow[] = [];
  const deps: LogDeps = {
    ...t, nowMs: () => NOW, log: () => undefined, timezone: async () => "Europe/Prague",
    planned: async (_a, sid) => (sid === "h1" ? { title: "HYROX intervals" } : null),
    existsByRid: async (_a, rid) => rows.some((r) => r.rid === rid),
    existsById: async (_a, id) => rows.some((r) => r.id === id),
    insert: async (row) => { if (rows.some((r) => r.rid === row.rid)) return false; rows.push(row); return true; },
    ...over,
  };
  return { deps, rows };
}
const post = (b: unknown, deps: LogDeps, token: string | null = TOKEN) => handleLog(token, typeof b === "string" ? b : JSON.stringify(b), deps);

describe("watch-log", () => {
  it("401 on a bad token, before anything is written", async () => {
    const { deps, rows } = await logDeps();
    expect((await post(body(), deps, "n".repeat(40))).status).toBe(401);
    expect(rows).toHaveLength(0);
  });

  it("writes one done HYROX row, source watch, payload = body, id the app expects", async () => {
    const { deps, rows } = await logDeps();
    const r = await post(body(), deps);
    expect(r).toEqual({ status: 200, body: { ok: true, rid: "w-abc-1" } });
    expect(rows).toHaveLength(1);
    expect(rows[0]).toMatchObject({
      id: "log_h1", planned_session_id: "h1", kind: "hyrox", status: "done", source: "watch", title: "HYROX intervals", rpe: 7,
      date: "2026-12-01", flag_for_coach: false, deleted: false,
    });
    expect(rows[0].payload).toEqual(body());
  });

  it("the same rid twice = one row, same answer", async () => {
    const { deps, rows } = await logDeps();
    const a = await post(body(), deps), b = await post(body(), deps);
    expect(b).toEqual(a);
    expect(rows).toHaveLength(1);
  });

  it("sid null or unknown: own row, no planned link", async () => {
    const { deps, rows } = await logDeps();
    await post(body({ sid: null, rid: "r-null" }), deps);
    await post(body({ sid: "gone", rid: "r-gone" }), deps);
    expect(rows.map((r) => [r.id, r.planned_session_id, r.title])).toEqual([
      ["watch_r-null", null, "HYROX session (watch)"], ["watch_r-gone", null, "HYROX session (watch)"],
    ]);
  });

  it("a second run of the same planned session keeps its own row", async () => {
    const { deps, rows } = await logDeps();
    await post(body(), deps);
    await post(body({ rid: "w-abc-2" }), deps);
    expect(rows.map((r) => r.id)).toEqual(["log_h1", "watch_w-abc-2"]);
    expect(rows[1].planned_session_id).toBe("h1");
  });

  it("unknown step kinds are stored as sent", async () => {
    const { deps, rows } = await logDeps();
    const r = await post(body({ steps: [{ i: 0, k: "zzz", s: 5 }, { i: 1, k: "rox", n: "Rox", s: 40 }] }), deps);
    expect(r.status).toBe(200);
    expect((rows[0].payload as { steps: { k: string }[] }).steps.map((s) => s.k)).toEqual(["zzz", "rox"]);
  });

  it("400 with a reason", async () => {
    const { deps, rows } = await logDeps();
    for (const [b, re] of [
      ["{nope", /JSON/], [[], /object/], [body({ v: 2 }), /v must be 1/], [body({ rid: "" }), /rid/], [body({ start: 5 }), /start/],
      [body({ end: 1 }), /end/], [body({ steps: "x" }), /steps must/], [body({ steps: [{ i: -1, k: "run", s: 1 }] }), /\.i/],
      [body({ steps: [{ i: 0, k: "run", s: -4 }] }), /\.s/], [body({ rpe: 11 }), /rpe/], [body({ undo: -1 }), /undo/], [body({ done: 2 }), /done/], [body({ rid: "x".repeat(41) }), /rid/],
      [body({ env: "treadmill-outdoor" }), /env/], [body({ steps: [{ i: 0, k: "amrap", s: 5, rounds: -1 }] }), /rounds/],
    ] as [unknown, RegExp][]) {
      const r = await post(b, deps);
      expect(r.status, JSON.stringify(b)).toBe(400);
      expect((r.body as { ok: boolean; error: string }).ok).toBe(false);
      expect((r.body as { error: string }).error).toMatch(re);
    }
    expect(rows).toHaveLength(0);
  });

  it("413 over 16 KB", async () => {
    const { deps, rows } = await logDeps();
    const r = await post(JSON.stringify(body({ pad: "x".repeat(17_000) })), deps);
    expect(r.status).toBe(413);
    expect(rows).toHaveLength(0);
  });

  it("validateBody accepts a null rpe and a missing sid", () => {
    expect(validateBody(body({ rpe: null, sid: undefined })).ok).toBe(true);
  });
});

describe("contract update 2026-12-02 (emom / amrap, rounds, env, ended early)", () => {
  it("never sends warm-up or cool-down; rnd on every step but rests; session carries rounds", async () => {
    const row = hyrox("h1", "2026-12-02", { warmup: [{ title: "Jog", duration_seconds: 300 }], cooldown: [{ title: "Walk", duration_seconds: 300 }] });
    const steps = buildSteps(row.payload as never);
    expect(steps.some((x) => x.k === "work" || x.n === "Jog" || x.n === "Walk")).toBe(false);
    expect(steps.filter((x) => x.k !== "rest").every((x) => typeof x.rnd === "number")).toBe(true);
    expect(steps.filter((x) => x.k === "rest").every((x) => x.rnd === undefined)).toBe(true);
    expect(steps.filter((x) => x.rnd === 2).length).toBe(3);
    const { deps } = await planDeps([row]);
    const doc = (await handlePlan(TOKEN, deps)).body as { sessions: { rounds?: number }[] };
    expect(doc.sessions[0].rounds).toBe(2);
  });
  it("emom and amrap blocks, unknown keys ignored", () => {
    const steps = buildSteps({ segments: [
      { segment_type: "emom", station: "Burpees", duration_seconds: 600, reps: 12 },
      { segment_type: "amrap", duration_seconds: 720, notes: "10 wall balls, 10 burpees" },
    ] } as never);
    expect(steps).toEqual([
      { k: "emom", n: "Burpees", dur: 600, reps: 12, rnd: 1 },
      { k: "amrap", n: "AMRAP", dur: 720, txt: "10 wall balls, 10 burpees", rnd: 1 },
    ]);
  });
  it("watch-log: env, AMRAP rounds and a null rpe are stored as sent", async () => {
    const { deps, rows } = await logDeps();
    const b = body({ rpe: null, done: 1, env: "tm", steps: [{ i: 5, k: "amrap", n: "AMRAP", s: 720, rounds: 6, hr: 165, hrx: 179 }] });
    expect((await post(b, deps)).status).toBe(200);
    expect(rows[0].rpe).toBeNull();
    expect(rows[0].flag_for_coach).toBe(false);
    expect(rows[0].payload).toEqual(b);
  });
  it("done 0: still a done log, flagged, note 'ended early at step N' (last i + 1)", async () => {
    const { deps, rows } = await logDeps();
    await post(body({ done: 0, steps: [{ i: 0, k: "run", s: 200 }, { i: 3, k: "stn", s: 60 }] }), deps);
    expect(rows[0]).toMatchObject({ status: "done", flag_for_coach: true, notes: "ended early at step 4" });
  });
  it("done 0 with no steps: step 1", async () => {
    const { deps, rows } = await logDeps();
    await post(body({ done: 0, steps: [] }), deps);
    expect(rows[0]).toMatchObject({ flag_for_coach: true, notes: "ended early at step 1" });
  });
  it("errors read { ok: false, error: <reason> }", async () => {
    const { deps } = await logDeps();
    expect((await post(body({ v: 2 }), deps)).body).toMatchObject({ ok: false, error: "v must be 1" });
    expect((await post(body(), deps, "n".repeat(40))).body).toMatchObject({ ok: false, error: expect.any(String) });
  });
});
