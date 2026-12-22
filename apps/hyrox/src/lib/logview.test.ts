import { describe, expect, it } from "vitest";
import { PLAN, log } from "./fixtures";
import {
  chartModel, exerciseHistory, keyLifts, liftDetail, logHeader, logMeta, loggedExercises, runStats, runWeeks, volumeText,
  weekGroups,
} from "./logview";
import type { LogExercise, LogSet, SessionLog } from "./types";

const at = (y: number, m: number, d: number, h: number, min: number) => new Date(y, m - 1, d, h, min).toISOString();
const set = (weight_kg: number | null, reps: number | null, type = "normal", done = true): LogSet =>
  ({ type, weight_kg, reps, duration_seconds: null, distance_meters: null, done });
const ex = (title: string, sets: LogSet[], template_id: string | null = title.toUpperCase(), target: LogExercise["target"] = null): LogExercise =>
  ({ template_id, title, sets, target });
const lift = (id: string, date: string, exercises: LogExercise[], over: Partial<SessionLog> = {}) =>
  log({ id, date, kind: "strength", source: "hevy", started_at: null, ended_at: null, payload: { exercises }, ...over });

describe("one logged session", () => {
  const l = log({
    id: "log_s_1", planned_session_id: "s_1", date: "2026-11-30", title: "Legs + abs", rpe: 7,
    started_at: at(2026, 11, 30, 14, 48), ended_at: at(2026, 11, 30, 16, 10),
    payload: { duration_seconds: 4920, exercises: [
      ex("Air Bike", [{ ...set(null, null, "normal", false), duration_seconds: null }], "AIRBIKE"),
      ex("Goblet Squat", [set(15, 8, "warmup"), set(25, 8), set(25, 8)], "GOBLET",
        { exercise_template_id: "GOBLET", title: "Goblet Squat", sets: 2, rep_range: [6, 8], load_kg: 25 }),
      ex("Nordic Hamstrings Curls", [set(null, 5), set(null, 4)], "NORDIC"),
    ] },
  });

  it("header, meta, volume", () => {
    expect(logHeader(l)).toBe("Lifting · Mon 30 Nov · 14:48–16:10");
    expect(logMeta(l)).toBe("82 min · 4 sets · RPE 7");
    expect(volumeText(l)).toBe("0.4 t");
  });

  it("what you did: sets as text, warm-ups prefixed W, plan on the right, skipped marked", () => {
    expect(loggedExercises(l)).toEqual([
      { name: "Air Bike", plan: "", sets: [], skipped: true },
      { name: "Goblet Squat", plan: "2 × 6–8 @ 25", sets: ["W 15 × 8", "25 × 8", "25 × 8"], skipped: false },
      { name: "Nordic Hamstrings Curls", plan: "", sets: ["BW × 5", "BW × 4"], skipped: false },
    ]);
  });

  it("an exercise swapped in the workout names the planned one", () => {
    const swapped = lift("log_s_9", "2026-12-04", [
      { ...ex("Dumbbell Curl", [set(12, 10)]), replaces: { template_id: "EZ", title: "EZ Bar Curl" } },
    ]);
    expect(loggedExercises(swapped)).toEqual([
      { name: "Dumbbell Curl", plan: "", sets: ["12 × 10"], skipped: false, replaces: "EZ Bar Curl" },
    ]);
  });

  it("run: distance, time, pace; missing values are —", () => {
    const r = log({ kind: "run", title: "Run · 1.9 km", payload: { distance_km: 1.9, duration_seconds: 823 } });
    expect(runStats(r)).toEqual({ distance: "1.9 km", time: "13:43", pace: "7:13", hr: "—" });
    expect(logMeta(r)).toBe("14 min · 7:13 /km");
    expect(logHeader({ ...r, date: "2026-11-27" })).toBe("Running · Fri 27 Nov");
    expect(runStats(log({ kind: "run", payload: {} }))).toEqual({ distance: "—", time: "—", pace: "—", hr: "—" });
  });
});

describe("Log list", () => {
  const logs = {
    a: lift("a", "2026-11-30", [ex("Goblet Squat", [set(25, 8)])], { source: "app", title: "Legs + abs" }),
    b: lift("b", "2026-11-27", [ex("Arms", [set(10, 10)])], { title: "Arms" }),
    c: log({ id: "c", kind: "run", date: "2026-11-27", title: "Run · 1.9 km", started_at: null, payload: { distance_km: 1.9, duration_seconds: 823 } }),
    d: lift("d", "2026-11-18", [ex("Pull", [set(10, 10)])], { title: "Pull" }),
    e: lift("e", "2026-11-17", [], { title: "Deleted", deleted: true }),
  };

  it("groups by week, newest first, with count and km", () => {
    const g = weekGroups(logs, "2026-11-30", "all");
    expect(g.map((x) => [x.title, x.summary, x.rows.map((r) => r.id)])).toEqual([
      ["THIS WEEK", "1 session · 0 km", ["a"]],
      ["LAST WEEK · 23–29 NOV", "2 sessions · 1.9 km", ["b", "c"]],
      ["16–22 NOV", "1 session · 0 km", ["d"]],
    ]);
    expect(g[1].rows[0]).toMatchObject({ day: "FRI", num: 27, kind: "strength", fromHevy: true });
  });

  it("filters by kind", () => {
    expect(weekGroups(logs, "2026-11-30", "run").flatMap((x) => x.rows.map((r) => r.id))).toEqual(["c"]);
    expect(weekGroups(logs, "2026-11-30", "hyrox")).toEqual([]);
  });
});

describe("progress", () => {
  const logs = {
    a: lift("a", "2026-03-28", [ex("Incline Bench", [set(36.5, 8), set(30, 10)], "INC")]),
    b: lift("b", "2026-11-25", [ex("Incline Bench", [set(30, 12)], "INC"), ex("Goblet", [set(20, 8)], "GOB")]),
    c: lift("c", "2026-11-28", [ex("Incline Bench", [set(32.5, 6), set(15, 10, "warmup")], "INC")]),
    d: lift("d", "2026-11-30", [ex("Goblet", [set(25, 8)], "GOB"), ex("Dip", [set(null, 10)], "DIP")]),
  };

  it("history: best working set per session, oldest first", () => {
    expect(exerciseHistory(logs, "INC").map((p) => [p.date, p.kg, p.reps])).toEqual([
      ["2026-03-28", 36.5, 8], ["2026-11-25", 30, 12], ["2026-11-28", 32.5, 6],
    ]);
  });

  it("key lifts: latest squat, press, deadlift and row type, change vs that lift's session before", () => {
    const k = {
      e0: lift("e0", "2026-11-17", [ex("Bulgarian Split Squat (Dumbbell)", [set(20, 10)], "BSS")]),
      e1: lift("e1", "2026-11-24", [ex("Goblet Squat", [set(20, 8)], "GS"), ex("Romanian Deadlift (Dumbbell)", [set(45, 10)], "RDL"),
        ex("Leg Press", [set(100, 10)], "LP")]),
      e2: lift("e2", "2026-11-28", [ex("Rowing Machine", [{ ...set(null, null), duration_seconds: 300 }], "ERG"),
        ex("Incline Bench Press (Dumbbell)", [set(32.5, 6)], "IBP"), ex("Bent Over Row (Barbell)", [set(50, 8)], "BOR")]),
      e3: lift("e3", "2026-11-30", [ex("Bulgarian Split Squat (Dumbbell)", [set(23, 10)], "BSS"), ex("Goblet Squat", [set(25, 8)], "GS")]),
    };
    expect(keyLifts(k, "2026-11-30")).toEqual([
      { cat: "Squat", id: "BSS", name: "Bulgarian Split Squat (Dumbbell)", when: "Today · 30 Nov", best: "23 × 10", delta: "+3 kg", up: true },
      { cat: "Press", id: "IBP", name: "Incline Bench Press (Dumbbell)", when: "28 Nov", best: "32.5 × 6", delta: "—", up: false },
      { cat: "Deadlift", id: "RDL", name: "Romanian Deadlift (Dumbbell)", when: "24 Nov", best: "45 × 10", delta: "—", up: false },
      { cat: "Row", id: "BOR", name: "Bent Over Row (Barbell)", when: "28 Nov", best: "50 × 8", delta: "—", up: false },
    ]);
    const none = keyLifts({ e1: k.e1 }, "2026-11-30");
    expect(none[1]).toEqual({ cat: "Press", id: null, name: "Press", when: "Nothing logged yet", best: "—", delta: "", up: false });
  });

  it("lift detail: last, best, next planned, recent", () => {
    const d = liftDetail(logs, PLAN, "INC", "2026-11-30");
    expect(d.sub).toBe("Lifting · 3 sessions since March");
    expect(d.stats).toEqual([{ v: "32.5 × 6", k: "Last · 28 Nov" }, { v: "36.5 × 8", k: "Best · 28 Mar" }, { v: "—", k: "Next" }]);
    expect(d.recent[0]).toEqual({ d: "28 Nov", s: "32.5 kg × 6" });
    const g = liftDetail(logs, PLAN, "GOBLET", "2026-11-29");
    expect(g.stats[2]).toEqual({ v: "25", k: "Next · Mon 30 Nov" });
  });

  it("chart: evenly spaced, long gaps labelled in weeks, last point marked", () => {
    const c = chartModel(exerciseHistory(logs, "INC"));
    expect(c.pts).toHaveLength(3);
    expect(c.pts[2].last).toBe(true);
    expect(c.gaps).toEqual([{ x: (c.pts[0].x + c.pts[1].x) / 2, label: "34 weeks off" }]);
    expect([c.lo, c.hi]).toEqual([20, 40]);
  });

  it("run km per week: logged runs only, null when nothing was logged", () => {
    const r = { r: log({ id: "r", kind: "run", date: "2026-11-27", payload: { distance_km: 1.9 } }) };
    const w = runWeeks(r, "2026-11-30", 3);
    expect(w.map((x) => [x.start, x.km])).toEqual([["2026-11-09", null], ["2026-11-16", null], ["2026-11-23", 1.9]]);
  });
});

describe("planned by you", () => {
  it("the Log tab leaves a planned session out; its meta reads Planned", () => {
    const logs = { x_p: log({ id: "x_p", date: "2026-12-03", status: "planned" }), x_1: log({ id: "x_1", date: "2026-11-30" }) };
    expect(weekGroups(logs, "2026-12-01", "all").flatMap((g) => g.rows.map((r) => r.id))).toEqual(["x_1"]);
    expect(logMeta(logs.x_p)).toBe("Planned");
  });
});
