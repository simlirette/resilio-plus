import { describe, expect, it } from "vitest";
import { PLAN } from "../src/lib/fixtures";
import { hevyToLog, planRows, v0ToLog, type HevyWorkout, type V0Log } from "./seed-map";

const NOW = "2026-11-30T20:00:00.000Z";

describe("planRows", () => {
  it("splits the plan into meta, weeks and sessions", () => {
    const { meta, weeks, sessions } = planRows(PLAN, "ath", NOW);
    expect(meta).toEqual({ athlete_id: "ath", plan_id: "plan_test", goal: PLAN.goal, phases: PLAN.phases, updated_at: NOW });
    expect(weeks).toHaveLength(2);
    expect(weeks[1]).toMatchObject({ athlete_id: "ath", plan_id: "plan_test", week_number: 2, target_volume_km: 16, is_recovery_week: false });
    expect(sessions.map((s) => [s.id, s.kind, s.title, s.time_of_day, s.week_number])).toEqual([
      ["w_1", "run", "Easy run · 3.5 km", null, 1],
      ["s_1", "strength", "Legs + abs", "17:00", 1],
      ["h_1", "hyrox", "HYROX technique #1", "17:00", 1],
    ]);
    expect(sessions[1].payload).toBe(PLAN.weeks[0].strength_sessions[0]);
  });
});

describe("hevyToLog", () => {
  const w: HevyWorkout = {
    id: "2aeae56d", title: "Push", description: "", start_time: "2026-11-28T12:05:40Z", end_time: "2026-11-28T13:07:41Z",
    updated_at: "2026-11-28T13:07:45.044000Z",
    exercises: [{ index: 0, title: "Chest Dip", exercise_template_id: "6FCD7755", notes: null, sets: [
      { index: 0, type: "normal", weight_kg: null, reps: 15, distance_meters: null, duration_seconds: null, rpe: null },
      { index: 1, type: "warmup", weight_kg: 10, reps: 12, distance_meters: null, duration_seconds: null, rpe: null }] }],
  };
  it("maps a Hevy workout to a done strength log with Hevy set fields", () => {
    const l = hevyToLog(w);
    expect(l).toMatchObject({ id: "hevy_2aeae56d", planned_session_id: null, kind: "strength", title: "Push", status: "done",
      source: "hevy", started_at: "2026-11-28T12:05:40Z", ended_at: "2026-11-28T13:07:41Z", updated_at: "2026-11-28T13:07:45.044000Z", deleted: false });
    expect(l.date).toBe("2026-11-28");
    expect(l.payload.exercises![0]).toEqual({ template_id: "6FCD7755", title: "Chest Dip", notes: null, sets: [
      { type: "normal", weight_kg: null, reps: 15, duration_seconds: null, distance_meters: null, done: true },
      { type: "warmup", weight_kg: 10, reps: 12, duration_seconds: null, distance_meters: null, done: true }] });
  });
});

describe("v0ToLog", () => {
  it("maps a v0 strength log", () => {
    const v: V0Log = { id: "s_1", date: "2026-11-30", kind: "strength", title: "Legs + abs", status: "done", started_at: "2026-11-30T17:00:00.000Z",
      ended_at: "2026-11-30T18:00:00.000Z", rpe: 7, notes: "good", flag_for_coach: false, extra: false, updated_at: 1796061600000,
      exercises: [{ template_id: "GOBLET", title: "Goblet Squat", target: null, sets: [
        { type: "normal", ph_kg: 25, ph_reps: 8, kg: "27.5", reps: "8", dur: null, ph_dur: null, done: true },
        { type: "normal", ph_kg: 25, ph_reps: 8, kg: "", reps: "", dur: null, ph_dur: null, done: false }] }] };
    const l = v0ToLog(v, PLAN)!;
    expect(l).toMatchObject({ id: "log_s_1", planned_session_id: "s_1", source: "app", rpe: 7, updated_at: "2026-11-30T18:00:00.000Z" });
    expect(l.payload.exercises![0].sets[0]).toEqual({ type: "normal", weight_kg: 27.5, reps: 8, duration_seconds: null, distance_meters: null, done: true,
      ph: { weight_kg: 25, reps: 8, duration_seconds: null } });
    expect(l.payload.exercises![0].sets[1]).toMatchObject({ weight_kg: null, reps: null, done: false });
    expect(l.payload.exercises![0].section).toBe("main");
    expect(l.payload.duration_seconds).toBe(3600); // whole workout, from started_at → ended_at
  });

  it("applies the athlete's rules to v0 data: empty = planned, 0.5 kg rounding, no 1-second sets, sections", () => {
    const v: V0Log = { id: "s_1", date: "2026-11-30", kind: "strength", title: "Legs + abs", status: "done", updated_at: 1796061600000,
      started_at: "2026-11-30T13:48:30.187Z", ended_at: "2026-11-30T15:10:27.878Z",
      exercises: [
        { template_id: "AIRBIKE", title: "Air Bike", target: { notes: "Warm-up, easy" }, sets: [
          { type: "normal", ph_kg: null, ph_reps: null, ph_dur: 240, kg: "", reps: "", dur: null, done: false }] },
        { template_id: "GOBLET", title: "Goblet Squat", sets: [
          { type: "normal", ph_kg: 25, ph_reps: 8, kg: 25, reps: 8, dur: 1, done: true }] },
        { template_id: "CRUNCH", title: "Cable Crunch", sets: [
          { type: "normal", ph_kg: 77.11079460405875, ph_reps: 12, kg: "72.5", reps: "12", dur: 110, done: true },
          { type: "normal", ph_kg: 77.11079460405875, ph_reps: 12, kg: 77.11079460405875, reps: "", dur: 55, done: true }] },
        { template_id: "NORDIC", title: "Nordic Hamstrings Curls", sets: [
          { type: "normal", ph_kg: null, ph_reps: 5, kg: "", reps: "", dur: 68, done: true }] },
      ] };
    const l = v0ToLog(v, PLAN)!;
    const [bike, goblet, crunch, nordic] = l.payload.exercises!;
    expect(bike.section).toBe("warmup"); // plan kind "mobility" / notes "Warm-up"
    expect(bike.sets[0]).toMatchObject({ done: false, duration_seconds: null, weight_kg: null });
    expect(goblet.sets[0]).toMatchObject({ weight_kg: 25, reps: 8, duration_seconds: null, done: true }); // 1 s tap dropped
    expect(crunch.sets[0]).toMatchObject({ weight_kg: 72.5, reps: 12 }); // typed value kept
    expect(crunch.sets[1]).toMatchObject({ weight_kg: 77, reps: 12, duration_seconds: 55 }); // bug value rounded, empty reps = planned
    expect(crunch.sets[1].ph).toEqual({ weight_kg: 77, reps: 12, duration_seconds: null });
    expect(nordic.sets[0]).toMatchObject({ weight_kg: null, reps: 5 }); // bodyweight stays null
    expect(l.payload.duration_seconds).toBe(4918);
  });

  it("maps v0 HYROX, run, extra and missed logs; skips drafts", () => {
    const hx = v0ToLog({ id: "h_1", date: "2026-12-02", kind: "hyrox", title: "HYROX", status: "in_progress", updated_at: 1796061600000,
      items: [{ round: 1, seg: 0, label: "Farmers carry", target: "50 m @ 24 kg", notes: "", rest: 60, ph_kg: 24, ph_reps: null, ph_dist: 50,
        kg: "", reps: "", dist: "50", time_s: 41, done: true }] }, PLAN)!;
    expect(hx.payload.items![0]).toMatchObject({ segment_index: 0, segment_type: "station", station: "farmers_carry", distance_meters: 50, duration_seconds: 41, rest_seconds: 60 });
    const run = v0ToLog({ id: "w_1", date: "2026-12-01", kind: "run", title: "Easy", status: "done", updated_at: 1796061600000, actual_km: "3.6", actual_time: "23:30" }, PLAN)!;
    expect(run.payload).toEqual({ distance_km: 3.6, duration_seconds: 1410 });
    const extra = v0ToLog({ id: "x_17", date: "2026-11-30", kind: "strength", title: "Extra session", status: "done", extra: true, updated_at: 1796061600000, exercises: [] }, PLAN)!;
    expect(extra).toMatchObject({ id: "x_17", planned_session_id: null });
    const missed = v0ToLog({ id: "s_1", date: "2026-11-30", kind: "strength", title: "Legs", status: "missed", notes: "sick", flag_for_coach: true, updated_at: 1796061600000 }, PLAN)!;
    expect(missed).toMatchObject({ status: "missed", payload: {}, notes: "sick", flag_for_coach: true });
    expect(v0ToLog({ id: "s_1", date: "2026-11-30", kind: "strength", title: "x", _draft: true, updated_at: 1 }, PLAN)).toBeNull();
  });
});
