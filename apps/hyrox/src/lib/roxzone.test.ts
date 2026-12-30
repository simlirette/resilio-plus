// ROXZONE per session, marks on a log, the watch size limit and time zones (watch test of 2026-12-30).
import { describe, expect, it } from "vitest";
import {
  buildSteps, handleLog, handlePlan, lastBySteps, localDate, resultsFromLog, sha256Hex, zoneAt,
  type LogDeps, type LogRow, type PlanDeps, type PlannedRow,
} from "../../supabase/functions/_shared/watch";
import { muscleState } from "../../supabase/functions/_shared/scores";
import { log } from "./fixtures";
import { patchLog, setMark } from "./logs";
import { stationBoard } from "./stations";
import type { LogMap, SessionLog } from "./types";

const TOKEN = "t".repeat(40);
const auth = async () => {
  const hash = await sha256Hex(TOKEN);
  return { findToken: async (h: string) => (h === hash ? { id: "k", athlete_id: "a", revoked_at: null } : null), touch: async () => undefined };
};
const seg = (station: string, over: object = {}) => ({ segment_type: "station", station, ...over });
const run = (over: object = {}) => ({ segment_type: "run", distance_m: 1000, pace_s_per_km: 285, ...over });
const RACE = [ // full race simulation: 8 x 1 km + the 8 stations
  seg("ski_erg", { distance_m: 1000, split_s_per_500m: 125 }), seg("sled_push", { distance_m: 50, load_kg: 102 }), seg("sled_pull", { distance_m: 50, load_kg: 78 }),
  seg("burpee_broad_jump", { distance_m: 80 }), seg("row", { distance_m: 1000, split_s_per_500m: 125 }), seg("farmers_carry", { distance_m: 200, load_kg: 24 }),
  seg("sandbag_lunges", { distance_m: 100, load_kg: 20 }), seg("wall_balls", { reps: 100, load_kg: 6 }),
].flatMap((s) => [run(), s]);
const TONIGHT = [
  run({ distance_m: 800, pace_s_per_km: 360 }), seg("wall_balls", { reps: 15, load_kg: 6 }), seg("burpee_broad_jump", { reps: 10 }), seg("sandbag_lunges", { reps: 20 }),
  seg("Assault bike", { duration_seconds: 120 }), seg("Pull-ups", { reps: 6 }), seg("Push-ups", { reps: 12, rest_after_seconds: 90 }),
];
const row = (id: string, date: string, payload: object): PlannedRow => ({ id, date, kind: "hyrox", title: "HYROX simulation long title", payload });
async function plan(rows: PlannedRow[], last: Record<string, number> = {}, over: Partial<PlanDeps> = {}) {
  const logs: string[] = [];
  const deps: PlanDeps = {
    ...(await auth()), nowMs: () => Date.parse("2027-01-11T12:00:00Z"), log: (m) => logs.push(m), timezone: async () => "America/Toronto",
    sessionsInRange: async (_a, f, t) => rows.filter((r) => r.date >= f && r.date <= t), sessionsByIds: async () => [], overrides: async () => [],
    lastActuals: async () => last, ...over,
  };
  const r = await handlePlan(TOKEN, deps);
  const body = r.body as { sessions: { id: string; steps: { k: string; n?: string; tt?: number }[] }[] };
  return { body, logs, size: new TextEncoder().encode(JSON.stringify(body)).length };
}

describe("ROXZONE is a choice of the session", () => {
  it("off (or absent): no Roxzone step", () => {
    expect(buildSteps({ segments: TONIGHT } as never).some((s) => s.k === "rox")).toBe(false);
    expect(buildSteps({ roxzone: false, segments: TONIGHT } as never).some((s) => s.k === "rox")).toBe(false);
  });
  it("on: one between two exercises, none first, last or after a rest", () => {
    const s = buildSteps({ roxzone: true, rounds: 3, segments: TONIGHT } as never);
    expect(s.map((x) => x.k).slice(0, 15)).toEqual([
      "run", "rox", "stn", "rox", "stn", "rox", "stn", "rox", "stn", "rox", "stn", "rox", "stn", "rest", "run"]);
    expect(s.filter((x) => x.k === "rox")).toHaveLength(18);
    expect(s[1]).toEqual({ k: "rox", n: "Roxzone", rnd: 1 });
    expect(s.at(-1)!.k).toBe("rest");
  });
  it("on: also between rounds without a rest", () => {
    const s = buildSteps({ roxzone: true, rounds: 2, segments: [run(), seg("wall_balls", { reps: 20 })] } as never);
    expect(s.map((x) => [x.k, x.rnd])).toEqual([["run", 1], ["rox", 1], ["stn", 1], ["rox", 2], ["run", 2], ["rox", 2], ["stn", 2]]);
  });
});

describe("a long session with ROXZONE fits the watch", () => {
  const last = lastBySteps([]);
  const names = (p: object) => buildSteps(p as never).filter((s) => s.k !== "rox").map((s) => s.n);
  const cases: [string, object][] = [
    ["full race simulation", { roxzone: true, rounds: 1, segments: RACE }],
    ["3 rounds of 7 exercises", { roxzone: true, rounds: 3, segments: TONIGHT }],
    ["4 rounds of 8 exercises, long names", { roxzone: true, rounds: 4, segments: Array.from({ length: 8 }, (_, i) =>
      seg(`Dumbbell move ${i}`, { distance_m: 1000, load_kg: 22.5, split_s_per_500m: 120 })) }],
  ];
  it.each(cases)("%s, three days in a row", async (_n, p) => {
    const ls = Object.fromEntries(buildSteps(p as never).map((s) => [`x${s.n}`, 1]));
    const { body, size } = await plan([row("h1", "2027-01-11", p), row("h2", "2027-01-12", p), row("h3", "2027-01-13", p)], { ...last, ...ls });
    expect(size).toBeLessThanOrEqual(4096);
    expect(body.sessions[0].id).toBe("h1");
    for (const s of body.sessions) expect(s.steps.filter((x) => x.k !== "rox").map((x) => x.n)).toEqual(names(p)); // no name cut
  });
  it("one long session keeps its goal times", async () => {
    for (const [, p] of cases.slice(0, 2)) {
      const { body, size } = await plan([row("h1", "2027-01-11", p)]);
      expect(size).toBeLessThanOrEqual(3072);
      expect(body.sessions[0].steps[0].tt).toBeGreaterThan(0);
    }
  });
});

const steps = (rox: boolean) => [
  { i: 0, k: "run", n: "Run", s: 280, dist: 1000 }, ...(rox ? [{ i: 1, k: "rox", n: "Roxzone", s: 30 }] : []),
  { i: rox ? 2 : 1, k: "stn", n: "SkiErg", s: 250 },
];
const PLAN = { segments: [run(), seg("ski_erg", { distance_m: 1000 })] };
const watch = (rox: boolean, over: Partial<SessionLog> = {}, payload: object = {}) => log({
  id: "w", date: "2026-12-30", kind: "hyrox", status: "done", source: "watch", started_at: "2026-12-30T19:29:07Z", ended_at: "2026-12-30T20:14:25Z",
  payload: { steps: steps(rox), ...payload } as never, ...over });
const board = (...l: SessionLog[]) => stationBoard(Object.fromEntries(l.map((x) => [x.id, x])) as LogMap, null, "2026-12-31");

describe("which times count for last, trend and BEST", () => {
  it("watch, ROXZONE off: none (the times include walking)", () => {
    expect(resultsFromLog(watch(false), PLAN as never)).toEqual([]);
    expect(resultsFromLog(watch(false), { ...PLAN, roxzone: false } as never)).toEqual([]);
    expect(board(watch(false))).toEqual([]);
  });
  it("watch, ROXZONE on: stations, runs and the walk itself, matched to the plan", () => {
    const r = resultsFromLog(watch(true), { ...PLAN, roxzone: true } as never);
    expect(r.map((x) => [x.station, x.seconds, x.dist])).toEqual([["run", 280, 1000], ["roxzone", 30, null], ["skierg", 250, 1000]]);
  });
  const phone = (payload: object = {}) => log({ id: "p", date: "2026-12-09", kind: "hyrox", status: "done", started_at: "2026-12-09T08:00:00Z", payload: {
    items: [{ segment_type: "station", station: "ski_erg", label: "SkiErg", done: true, duration_seconds: 240, distance_meters: 1000 }], ...payload } as never });
  it("a phone log still counts; marked 'no_times' or 'test' it does not", () => {
    expect(resultsFromLog(phone())).toHaveLength(1);
    for (const mark of ["no_times", "test"]) {
      expect(resultsFromLog(phone({ mark }))).toEqual([]);
      expect(resultsFromLog(watch(true, {}, { mark }), PLAN as never)).toEqual([]);
    }
    expect(board(phone({ mark: "no_times" }))).toEqual([]);
  });
});

describe("the test mark on the iPhone", () => {
  const lifted = (payload: object = {}) => log({ id: "h", date: "2026-12-30", kind: "hyrox", status: "done", ended_at: "2026-12-30T20:00:00Z", payload: {
    items: [{ segment_type: "run", done: true, distance_meters: 5000 }], ...payload } as never });
  const legs = (l: SessionLog) => muscleState([l as never], () => null, "2026-12-31").legs;
  it("a test never tires the muscles; 'no_times' still does", () => {
    expect(legs(lifted())).toBeLessThan(100);
    expect(legs(lifted({ mark: "no_times" }))).toBe(legs(lifted()));
    expect(legs(lifted({ mark: "test" }))).toBe(100);
  });
  it("setting and removing it keeps the steps and the watch's id; effort can be corrected", () => {
    const l = { ...watch(true), rid: "r1" } as SessionLog;
    const t = setMark(l, "test", "2026-12-31T08:00:00Z");
    expect(t.payload.mark).toBe("test");
    expect(t.payload.steps).toEqual(l.payload.steps);
    expect((t as { rid?: string }).rid).toBe("r1");
    expect(t.updated_at).toBe("2026-12-31T08:00:00Z");
    expect(l.payload.mark).toBeUndefined();
    expect("mark" in setMark(t, null, "2026-12-31T08:01:00Z").payload).toBe(false);
    expect(patchLog(l, { rpe: 6 }, "2026-12-31T08:00:00Z")).toMatchObject({ rpe: 6, source: "watch", status: "done" });
  });
});

describe("time zones", () => {
  const zones = [{ from: "2027-01-07T06:00:00Z", zone: "America/Toronto" }];
  const at = (iso: string) => zoneAt(zones, "Europe/Prague", Date.parse(iso));
  it("the zone of a moment, not of today", () => {
    expect(at("2026-12-30T19:29:07Z")).toBe("Europe/Prague");
    expect(at("2027-01-07T05:59:59Z")).toBe("Europe/Prague");
    expect(at("2027-01-07T06:00:00Z")).toBe("America/Toronto");
    expect(zoneAt(null, "Europe/Prague", 0)).toBe("Europe/Prague");
    expect(zoneAt([{ from: "junk", zone: "X" }, { from: "2026-01-01T00:00:00Z", zone: "Not/AZone" }], "Europe/Prague", Date.now())).toBe("Europe/Prague");
  });
  it("the switch itself falls on Jan 7 in both cities", () => {
    for (const z of ["Europe/Prague", "America/Toronto"]) expect(localDate(Date.parse(zones[0].from), z)).toBe("2027-01-07");
  });
  const post = async (start: string, sentAt: string) => {
    const rows: LogRow[] = [];
    const deps: LogDeps = {
      ...(await auth()), nowMs: () => Date.parse(sentAt), log: () => undefined, timezone: async (_a, ms) => zoneAt(zones, "Europe/Prague", ms),
      planned: async () => null, existsByRid: async () => false, existsById: async () => false, insert: async (r) => { rows.push(r); return true; },
    };
    const s = Date.parse(start) / 1000;
    await handleLog(TOKEN, JSON.stringify({ v: 1, rid: "r", sid: null, start: s, end: s + 60, steps: [] }), deps);
    return rows[0].date;
  };
  it("a watch result keeps the day it was done, even when it arrives after the move", async () => {
    expect(await post("2027-01-05T23:30:00Z", "2027-01-08T15:00:00Z")).toBe("2027-01-06"); // 00:30 in Prague
    expect(await post("2027-01-12T02:00:00Z", "2027-01-12T03:00:00Z")).toBe("2027-01-11"); // 21:00 in Montreal
  });
  it("in Montreal the evening's plan is still today's", async () => {
    const { body } = await plan([row("h1", "2027-01-11", PLAN), row("h2", "2027-01-14", PLAN)], {}, {
      nowMs: () => Date.parse("2027-01-12T03:00:00Z"), timezone: async (_a, ms) => zoneAt(zones, "Europe/Prague", ms) });
    expect(body.sessions.map((s) => s.id)).toEqual(["h1"]);
  });
});
