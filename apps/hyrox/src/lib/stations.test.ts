import { describe, expect, it } from "vitest";
import { buildSteps, lastBySteps, resultsFromLog, stationKey, variantKey } from "../../supabase/functions/_shared/watch";
import { daysTrained, muscleOf, setsByMuscle, weekMet, weekStartOf, weekStreak } from "./consistency";
import type { BankRow } from "./bank";
import { log } from "./fixtures";
import { allResults, signedTime, stationBoard, targets } from "./stations";
import type { HyroxItem, LogMap, Plan, SessionLog } from "./types";

const bankRow = (id: string, kind: BankRow["kind"], m: string | null): BankRow =>
  ({ id, name: id, aliases: [], primary_muscle: m, other_muscles: [], equipment: [], kind });
const item = (station: string | null, secs: number | null, over: Partial<HyroxItem> = {}): HyroxItem => ({
  round: 1, segment_index: 0, segment_type: station ? "station" : "run", station, label: station ?? "Run", target_text: "", notes: "", rest_seconds: 0,
  ph: { weight_kg: null, reps: null, distance_meters: 1000 }, weight_kg: null, reps: null, distance_meters: null,
  duration_seconds: secs, done: secs != null, ...over,
});
const phone = (id: string, date: string, items: HyroxItem[], over: Partial<SessionLog> = {}) =>
  log({ id, date, kind: "hyrox", status: "done", started_at: `${date}T10:00:00Z`, payload: { items }, ...over });
/** ROXZONE on (the 0 s walk adds no result): a watch log without it never counts. */
const watchLog = (id: string, date: string, steps: object[], sid: string | null = "h1") =>
  log({ id, date, kind: "hyrox", status: "done", source: "watch", planned_session_id: sid, started_at: `${date}T10:00:00Z`, payload: { steps: [...steps, { i: 99, k: "rox", n: "", s: 0 }] } as never });

const HY = {
  id: "h1", date: "2026-12-02", title: "HYROX", rounds: 1,
  segments: [
    { segment_type: "run", distance_m: 1000, pace_s_per_km: 270 },
    { segment_type: "station", station: "ski_erg", distance_m: 1000, split_s_per_500m: 125 },
    { segment_type: "station", station: "wall_balls", reps: 50, load_kg: 6 },
  ],
};
const plan = (hy: object[] = [HY]) => ({
  plan_id: "p", goal: { type: "hyrox", target_date: "2027-01-01" }, phases: [],
  weeks: [{ week_number: 1, phase: "base", start_date: "2026-11-30", end_date: "2026-12-06", target_volume_km: 10, workouts: [], strength_sessions: [], hyrox_sessions: hy }],
}) as unknown as Plan;
const map = (...l: SessionLog[]): LogMap => Object.fromEntries(l.map((x) => [x.id, x]));

describe("results from the three write paths", () => {
  it("phone log: timed done station items, planned variant, prep and undone skipped", () => {
    const l = phone("a", "2026-12-01", [
      item("ski_erg", 262), item("wall_balls", 190, { ph: { weight_kg: 6, reps: 50, distance_meters: null } }),
      item("sled_push", null), item(null, 300, { section: "warmup", segment_type: "prep" }), item(null, 280),
    ]);
    const r = resultsFromLog(l);
    expect(r.map((x) => [x.station, x.seconds, x.dist, x.reps, x.load])).toEqual([
      ["skierg", 262, 1000, null, null], ["wall_balls", 190, null, 50, 6], ["run", 280, 1000, null, null],
    ]);
  });
  it("watch log: variants come from the planned step, runs and roxzone included, rest skipped", () => {
    const l = watchLog("w", "2026-12-01", [
      { i: 0, k: "run", n: "Run", s: 262, dist: 1003 }, { i: 1, k: "stn", n: "SkiErg", s: 250 },
      { i: 2, k: "stn", n: "Wall Balls", s: 200 }, { i: 3, k: "rest", n: "Rest", s: 30 }, { i: 4, k: "rox", n: "Rox", s: 40 },
    ]);
    const r = resultsFromLog(l, HY as never);
    expect(r.map((x) => [x.station, x.seconds, x.dist, x.reps, x.load])).toEqual([
      ["run", 262, 1000, null, null], ["skierg", 250, 1000, null, null], ["wall_balls", 200, null, 50, 6], ["roxzone", 40, null, null, null],
    ]);
  });
  it("watch log without its plan keeps the measured distance; unknown names are 'other'", () => {
    const r = resultsFromLog(watchLog("w", "2026-12-01", [{ i: 0, k: "stn", n: "Yoga", s: 60, dist: 20 }], null));
    expect(r[0]).toMatchObject({ station: "other", dist: 20, reps: null });
  });
  it("not done, deleted or not hyrox: nothing", () => {
    expect(resultsFromLog(phone("a", "2026-12-01", [item("ski_erg", 100)], { status: "in_progress" }))).toEqual([]);
    expect(resultsFromLog(phone("a", "2026-12-01", [item("ski_erg", 100)], { deleted: true }))).toEqual([]);
    expect(resultsFromLog(log({ kind: "strength", status: "done" }))).toEqual([]);
  });
  it("phone and watch results meet in the same variant key (what ls compares)", () => {
    const p = resultsFromLog(phone("a", "2026-12-01", [item("ski_erg", 262)]))[0];
    const w = resultsFromLog(watchLog("w", "2026-12-02", [{ i: 1, k: "stn", n: "SkiErg", s: 250 }]), HY as never)[0];
    expect(variantKey(p.station, p.dist, p.reps, p.load)).toBe(variantKey(w.station, w.dist, w.reps, w.load));
    const planStep = buildSteps(HY as never)[1];
    expect(variantKey(stationKey(planStep.n), planStep.dist, planStep.reps, planStep.load)).toBe(variantKey(w.station, w.dist, w.reps, w.load));
  });
  it("lastBySteps keeps the newest per variant", () => {
    const r = [
      ...resultsFromLog(phone("a", "2026-12-01", [item("ski_erg", 262)])),
      ...resultsFromLog(watchLog("w", "2026-12-03", [{ i: 1, k: "stn", n: "SkiErg", s: 250 }]), HY as never),
    ];
    expect(lastBySteps(r)).toEqual({ "skierg|1000||": 250 });
    expect(lastBySteps([...r].reverse())).toEqual({ "skierg|1000||": 250 });
  });
  it("ls reaches the watch plan from those results (the watch-plan contract)", () => {
    const ls = lastBySteps(resultsFromLog(phone("a", "2026-12-01", [item("ski_erg", 262)])));
    expect(buildSteps(HY as never, ls)[1].ls).toBe(262);
  });
});

describe("station board", () => {
  it("last, best, trend vs the previous results, target gap", () => {
    const logs = map(
      phone("a", "2026-11-20", [item("ski_erg", 270)]), phone("b", "2026-11-25", [item("ski_erg", 260)]),
      phone("c", "2026-11-30", [item("ski_erg", 255)]), watchLog("d", "2026-12-02", [{ i: 1, k: "stn", n: "SkiErg", s: 250 }]),
    );
    const rows = stationBoard(logs, plan(), "2026-12-02");
    const ski = rows.find((r) => r.station === "skierg")!;
    expect(ski).toMatchObject({ name: "SkiErg", variant: "1000 m", last: 250, best: 250, target: 250, gap: 0 });
    expect(ski.trend).toBe(-12); // 250 vs avg(255, 260, 270)
    expect(ski.results.map((r) => r.seconds)).toEqual([250, 255, 260, 270]);
  });
  it("a different distance or load is its own row; one result has no trend", () => {
    const logs = map(
      phone("a", "2026-11-20", [item("ski_erg", 270)]),
      phone("b", "2026-11-25", [item("ski_erg", 500, { ph: { weight_kg: null, reps: null, distance_meters: 2000 } })]),
    );
    const rows = stationBoard(logs, null, "2026-12-02");
    expect(rows.map((r) => r.variant)).toEqual(["1000 m", "2000 m"]);
    expect(rows.every((r) => r.trend === null && r.target === null && r.gap === null)).toBe(true);
  });
  it("targets come only from plan numbers, from the next planned session", () => {
    const later = { ...HY, id: "h2", date: "2026-12-09", segments: [{ segment_type: "station", station: "ski_erg", distance_m: 1000, split_s_per_500m: 120 }] };
    expect(targets(plan([HY, later]), "2026-12-03")).toMatchObject({ "skierg|1000||": 240 });
    expect(targets(plan([HY, later]), "2026-12-01")).toMatchObject({ "skierg|1000||": 250 });
    expect(Object.keys(targets(plan(), "2026-12-01"))).not.toContain("wall_balls||50|6"); // no target given for wall balls
  });
  it("allResults and signedTime", () => {
    expect(allResults({}, null)).toEqual([]);
    expect([signedTime(-8), signedTime(12), signedTime(0), signedTime(null)]).toEqual(["−0:08", "+0:12", "0:00", "—"]);
  });
});

const strength = (id: string, date: string, ex: [string, number][]) => log({
  id, date, kind: "strength", status: "done",
  payload: { exercises: ex.map(([t, n]) => ({ template_id: t, title: t, sets: Array.from({ length: n }, () => ({ type: "normal", weight_kg: 50, reps: 8, duration_seconds: null, distance_meters: null, done: true })) })) } as never,
});

describe("consistency", () => {
  const T = "2026-12-02"; // Wednesday
  it("weekStartOf is Monday", () => {
    expect([weekStartOf("2026-12-02"), weekStartOf("2026-11-30"), weekStartOf("2026-12-06")]).toEqual(["2026-11-30", "2026-11-30", "2026-11-30"]);
  });
  it("weekMet: 60 % of the plan, or 3 with no plan", () => {
    expect([weekMet(3, 5), weekMet(2, 5), weekMet(3, 0), weekMet(2, 0)]).toEqual([true, false, true, false]);
  });
  it("streak: the week in progress never breaks it, and counts once met", () => {
    const d = (day: string, i: number) => log({ id: `${day}${i}`, date: day, kind: "run", status: "done" });
    const prev1 = ["2026-11-23", "2026-11-24", "2026-11-26"].map(d), prev2 = ["2026-11-16", "2026-11-17", "2026-11-19"].map(d);
    const now = [d("2026-12-01", 1)];
    expect(weekStreak(map(...prev1, ...prev2, ...now), null, T)).toBe(2); // this week not met yet: streak stands
    expect(weekStreak(map(...prev1, ...prev2, ...now, d("2026-12-02", 2), d("2026-12-02", 3)), null, T)).toBe(3);
    expect(weekStreak(map(...prev2, ...now), null, T)).toBe(0); // last week missed
  });
  it("days trained counts distinct days up to today", () => {
    const l = map(log({ id: "a", date: "2026-11-30", status: "done" }), log({ id: "b", date: "2026-11-30", status: "done" }), log({ id: "c", date: "2026-12-02", status: "done" }), log({ id: "x", date: "2026-12-01", status: "missed" }));
    expect(daysTrained(l, T)).toEqual({ count: 2, days: [true, false, true, false, false, false, false] });
  });
  it("sets per muscle: this week vs last, lifting only, unknown exercises left out", () => {
    // 3BC06AD3 = 21s Bicep Curl (biceps), B4F2FF72 = Ab Scissors (abdominals)
    const l = map(strength("a", "2026-12-01", [["3BC06AD3", 3], ["B4F2FF72", 2], ["UNKNOWN", 4]]), strength("b", "2026-11-25", [["3BC06AD3", 5]]), strength("c", "2026-11-10", [["3BC06AD3", 9]]));
    const of = muscleOf([bankRow("3BC06AD3", "strength", "biceps"), bankRow("B4F2FF72", "strength", "abdominals")]);
    expect(setsByMuscle(l, T, of)).toEqual([{ group: "biceps", now: 3, prev: 5 }, { group: "abdominals", now: 2, prev: 0 }]);
  });
  it("muscleOf: strength rows give their primary muscle; cardio / warm-up / mobility / full body give none", () => {
    const of = muscleOf([bankRow("a", "strength", "chest"), bankRow("b", "cardio", "quadriceps"), bankRow("c", "strength", "full_body"), bankRow("d", "mobility", "hamstrings")]);
    expect([of("a"), of("b"), of("c"), of("d"), of("zz")]).toEqual(["chest", undefined, undefined, undefined, undefined]);
  });
});

describe("trendTone", () => {
  it("faster = gain, slower = loss, same or first result = flat", async () => {
    const { trendTone } = await import("./stations");
    expect([trendTone(-8), trendTone(12), trendTone(0), trendTone(null)]).toEqual(["gain", "loss", "flat", "flat"]);
  });
});
