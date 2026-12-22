import { describe, expect, it } from "vitest";
import { PLAN, log } from "./fixtures";
import { extraRef } from "./logs";
import { addExercise, addItem, newSelfPlan, repeatRounds, updateItem, updateSet } from "./logs";
import { sessionsOn } from "./plan";
import {
  blockStrip, detailModel, generatedThrough, monthCells, plannedTarget, raceHeader, runKm, sessionMeta, sessionResult,
  selfPreview, sortDay, todayPreview, weekSummary,
} from "./planview";
import type { RunWorkout, StrengthSession } from "./types";

const legs = PLAN.weeks[0].strength_sessions[0];
const ref = (date: string, i = 0) => sessionsOn(PLAN, {}, date)[i];

describe("text", () => {
  it("planned target: sets × reps @ kg, BW, time", () => {
    expect(plannedTarget(legs.exercises[0])).toBe("4:00");
    expect(plannedTarget(legs.exercises[1])).toBe("2 × 6–8 @ 25 kg");
    expect(plannedTarget(legs.exercises[2])).toBe("2 × 12–16 · BW");
  });

  it("race header from the goal: no invented race name or pace", () => {
    expect(raceHeader(PLAN, "2026-11-30")).toEqual({
      name: "HYROX", date: "17 APR 2027 · TARGET 1:00:00", days: 138,
      block: "BASE · WEEK 1 OF 2", until: "until 13 Dec", pct: 50, racePace: null, hasRace: true,
    });
  });

  it("no race goal: the block replaces the countdown and the race pace", () => {
    const noRace = { ...PLAN, goal: { ...PLAN.goal, type: "general_fitness" } };
    const h = raceHeader(noRace, "2026-12-08");
    expect(h).toMatchObject({ name: "BASE BLOCK", date: "ENDS 13 DEC", days: null, block: "WEEK 2 OF 2", until: "0 weeks left", racePace: null, hasRace: false });
    const noDate = { ...PLAN, goal: { ...PLAN.goal, target_date: "" } };
    expect(raceHeader(noDate, "2026-12-08").hasRace).toBe(false);
    expect(raceHeader(PLAN, "2026-12-08").hasRace).toBe(true);
  });

  it("block strip and totals count only the weeks that exist", () => {
    const short = { ...PLAN, weeks: PLAN.weeks.slice(0, 1) }; // week 2 and the build phase have no rows yet
    const s = blockStrip(short, "2026-12-08");
    expect(s.bars).toHaveLength(1);
    expect(s.labels).toEqual([{ label: "BASE", weeks: 1, current: true }]);
    expect(raceHeader(short, "2026-12-08").block).toBe("BASE · WEEK 1 OF 1");
  });

  it("today preview: first 3 workout exercises, the rest counted, warm-ups named", () => {
    const s: StrengthSession = { ...legs, exercises: [...legs.exercises, ...legs.exercises.slice(1), ...legs.exercises.slice(1)] };
    const p = todayPreview(s);
    expect(p.rows.map((r) => r.name)).toEqual(["Goblet Squat", "Kettlebell Swing", "Goblet Squat"]);
    expect(p.more).toBe("+ 3 more · warm-up air bike");
    expect(todayPreview(legs).more).toBe("warm-up air bike");
  });

  it("list meta per kind", () => {
    expect(sessionMeta(ref("2026-11-30"))).toBe("17:00 · 3 exercises");
    expect(sessionMeta(ref("2026-12-01"))).toBe("6:50–7:20 /km · RPE 3");
    expect(sessionMeta(ref("2026-12-02"))).toBe("17:00 · 2 rounds · 2 stations");
  });

  it("result: minutes for a done session, km for a run, missed, in progress", () => {
    const logs = {
      log_s_1: log({ id: "log_s_1", planned_session_id: "s_1", payload: { duration_seconds: 4930 } }),
      log_w_1: log({ id: "log_w_1", planned_session_id: "w_1", kind: "run", payload: { distance_km: 3.6 } }),
      log_h_1: log({ id: "log_h_1", planned_session_id: "h_1", kind: "hyrox", status: "missed" }),
    };
    expect(sessionResult(ref("2026-11-30"), logs)).toBe("82 min");
    expect(sessionResult(ref("2026-12-01"), logs)).toBe("3.6 km");
    expect(sessionResult(ref("2026-12-02"), logs)).toBe("Missed");
    expect(sessionResult(ref("2026-11-30"), {})).toBeNull();
  });

  it("runs first, then by time", () => {
    const day = [{ ...ref("2026-11-30"), time: "18:00" }, ref("2026-12-01"), { ...ref("2026-12-02"), time: "07:00" }];
    expect(sortDay(day).map((s) => s.kind)).toEqual(["run", "hyrox", "strength"]);
  });
});

describe("weeks and months", () => {
  it("run km: logged runs only (null when none), planned = week target", () => {
    expect(runKm(PLAN.weeks[0], {})).toEqual({ actual: null, planned: 14 });
    const logs = { a: log({ id: "a", kind: "run", date: "2026-12-01", payload: { distance_km: 3.4 } }),
      b: log({ id: "b", kind: "run", date: "2026-12-09", payload: { distance_km: 9 } }) };
    expect(runKm(PLAN.weeks[0], logs).actual).toBe(3.4);
  });

  it("week summary", () => {
    expect(weekSummary(PLAN, 0, {})).toEqual({
      title: "WEEK 1 · BASE", range: "30 Nov – 6 Dec", done: 0, planned: 3, km: "— / 14 km", generated: true, mine: 0, shown: true,
    });
    expect(weekSummary(PLAN, 1, {}).generated).toBe(false);
  });

  it("block strip: one bar per week, current week tall and yellow, its phase lighter", () => {
    const s = blockStrip(PLAN, "2026-12-08");
    expect(s.bars.map((b) => b.state)).toEqual(["phase", "current"]); // the fixture has two week rows
    expect(s.labels).toEqual([{ label: "BASE", weeks: 2, current: true }]);
    expect(generatedThrough(PLAN)).toBe(1);
  });

  it("month cells: Monday-first grid, kinds per day, outside days marked", () => {
    const cells = monthCells(PLAN, {}, "2026-12");
    expect(cells).toHaveLength(35);
    expect(cells[0]).toMatchObject({ date: "2026-11-30", inMonth: false, kinds: ["strength"] });
    expect(cells[1]).toMatchObject({ date: "2026-12-01", inMonth: true, kinds: ["run"] });
  });
});

describe("session detail", () => {
  it("lifting: stats, exercises with targets and rest", () => {
    const d = detailModel(ref("2026-11-30"));
    expect(d).toMatchObject({ kindLabel: "LIFTING", when: "Mon 30 Nov · 17:00", title: "LEGS + ABS", notes: "Warm up first", listTitle: "EXERCISES" });
    expect(d.stats).toEqual([{ v: "~60 min", k: "Duration" }, { v: "3", k: "Exercises" }, { v: "5", k: "Working sets" }]);
    expect(d.items[1]).toEqual({ name: "Goblet Squat", target: "2 × 6–8 @ 25 kg", sub: "+1 warm-up · rest 2:00" });
  });

  it("run: structure from warm-up, intervals, cool-down", () => {
    const r: RunWorkout = { id: "w_9", date: "2026-12-05", workout_type: "tempo", distance_km: 7, pace_range: "5:05-5:25",
      hr_range_low: 161, hr_range_high: 171, warmup_km: 1.5, cooldown_km: 0.5, duration_minutes: 35, target_rpe: 9,
      intervals: [{ distance_km: 5, pace: "5:05-5:25", type: "time_trial", duration_minutes: 26, recovery: "0" }] };
    const d = detailModel({ id: r.id, date: r.date, kind: "run", title: "Tempo run · 7 km", time: null, planned: r, logId: "log_w_9" });
    expect(d.stats).toEqual([{ v: "7 km", k: "Distance" }, { v: "5:05–5:25", k: "Pace /km" }, { v: "161–171", k: "Heart rate" }]);
    expect(d.items).toEqual([
      { name: "Warm-up", target: "1.5 km", sub: "Easy" },
      { name: "5 km time trial", target: "5:05–5:25 /km", sub: "~26 min" },
      { name: "Cool-down", target: "0.5 km", sub: "Easy" },
    ]);
    expect(detailModel(ref("2026-12-01")).items).toEqual([{ name: "Easy run", target: "3.5 km", sub: "~23 min · RPE 3" }]);
  });

  it("HYROX: rounds and stations", () => {
    const d = detailModel(ref("2026-12-02"));
    expect(d.stats).toEqual([{ v: "~45 min", k: "Duration" }, { v: "2", k: "Rounds" }, { v: "—", k: "Effort" }]);
    expect(d.listTitle).toBe("2 ROUNDS");
    expect(d.items[0]).toEqual({ name: "Farmers carry", target: "50 m @ 24 kg", sub: "rest 1:00 · Tall" });
  });
});

describe("extra run", () => {
  it("sessionMeta: an extra run reads 'Not in the plan'", () => {
    expect(sessionMeta(extraRef("2026-12-01", "x_r", "run"))).toBe("Not in the plan");
    expect(sessionMeta(extraRef("2026-12-01", "x_s", "strength"))).toBe("Extra session");
  });
});

describe("planned by you", () => {
  const T = "2026-12-01T08:00:00.000Z";
  it("sessionMeta says 'Planned by you'; sessionResult shows nothing yet", () => {
    const ref = { ...extraRef("2026-12-03", "x_p", "strength"), title: "Push", byYou: true };
    expect(sessionMeta(ref)).toBe("Planned by you");
    expect(sessionResult(ref, { x_p: log({ id: "x_p", status: "planned" }) })).toBeNull();
  });

  it("selfPreview: lifting rows from the targets typed, else the placeholders; + N more", () => {
    let l = newSelfPlan("2026-12-03", "x_p", T, "strength", "Push");
    for (const t of ["Goblet Squat", "Bench Press", "Row", "Dips"]) l = addExercise(l, t, {}, T);
    l = updateSet(l, 0, 0, { weight_kg: 24, reps: 10 }, T);
    l = updateSet(l, 1, 0, { reps: 8 }, T);
    expect(selfPreview(l)).toEqual({
      rows: [{ name: "Goblet Squat", target: "2 × 10 @ 24 kg" }, { name: "Bench Press", target: "2 × 8" }, { name: "Row", target: "2 sets" }],
      more: "+ 1 more" });
  });

  it("selfPreview: HYROX stations of round 1 and the rounds", () => {
    let l = addItem(addItem(newSelfPlan("2026-12-03", "x_h", T, "hyrox", ""), "Run", T), "Wall balls", T);
    l = updateItem(l, 0, { distance_meters: 1000 }, T);
    l = updateItem(l, 1, { weight_kg: 6, reps: 100 }, T);
    expect(selfPreview(repeatRounds(l, 3, T))).toEqual({
      rows: [{ name: "Run", target: "1000 m" }, { name: "Wall balls", target: "6 kg · 100 reps" }], more: "3 rounds" });
  });
});

describe("week with only your sessions", () => {
  it("weekSummary counts your planned sessions so the week can be shown before the coach plans it", () => {
    const i = PLAN.weeks.length - 1;
    const w = PLAN.weeks[i];
    const empty = { ...PLAN, weeks: PLAN.weeks.map((x, n) => (n === i ? { ...x, workouts: [], strength_sessions: [], hyrox_sessions: [] } : x)) };
    const mine = { x_p: log({ id: "x_p", date: w.start_date, status: "planned", started_at: null }) };
    expect(weekSummary(empty, i, {})).toMatchObject({ generated: false, shown: false });
    expect(weekSummary(empty, i, mine)).toMatchObject({ generated: false, shown: true, mine: 1 });
  });
});
