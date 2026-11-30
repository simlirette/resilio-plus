// Test fixtures (shape of apps/hyrox-v0/export/plan.json, invented values).
import type { Plan, SessionLog } from "./types";

export const PLAN: Plan = {
  plan_id: "plan_test",
  goal: { type: "hyrox", target_date: "2027-04-17", target_time: "1:00:00" },
  phases: [
    { phase: "base", start_date: "2026-11-30", end_date: "2026-12-13", weeks: 2 },
    { phase: "build", start_date: "2026-12-14", end_date: "2026-12-20", weeks: 1 },
  ],
  weeks: [
    {
      week_number: 1, phase: "base", start_date: "2026-11-30", end_date: "2026-12-06",
      target_volume_km: 14, notes: "Week one",
      workouts: [
        { id: "w_1", date: "2026-12-01", workout_type: "easy", distance_km: 3.5, target_rpe: 3,
          pace_range: "6:50-7:20", hr_range_low: 123, hr_range_high: 142, duration_minutes: 23, notes: "Flat loop" },
      ],
      strength_sessions: [
        { id: "s_1", date: "2026-11-30", title: "Legs + abs", time_of_day: "17:00", duration_minutes: 60, notes: "Warm up first",
          exercises: [
            { exercise_template_id: "AIRBIKE", title: "Air Bike", sets: 1, warmup_sets: 0, rep_range: null,
              duration_seconds: 240, target_rir: null, load_kg: null, rest_seconds: 120, notes: "Warm-up, easy" },
            { exercise_template_id: "GOBLET", title: "Goblet Squat", sets: 2, warmup_sets: 1, rep_range: [6, 8],
              duration_seconds: null, target_rir: 1, load_kg: 25, rest_seconds: 120, notes: null },
            { exercise_template_id: "SWING", title: "Kettlebell Swing", sets: 2, warmup_sets: 0, rep_range: [12, 16],
              duration_seconds: null, target_rir: null, load_kg: null, rest_seconds: 90, notes: null },
          ] },
      ],
      hyrox_sessions: [
        { id: "h_1", date: "2026-12-02", title: "HYROX technique #1", time_of_day: "17:00", duration_minutes: 45, rounds: 2,
          notes: "Technique only",
          segments: [
            { segment_type: "station", station: "farmers_carry", distance_m: 50, reps: null, load_kg: 24, rest_after_seconds: 60, notes: "Tall" },
            { segment_type: "run", station: null, distance_m: 400, pace_s_per_km: 330, rest_after_seconds: 0, notes: null },
          ] },
      ],
    },
    {
      week_number: 2, phase: "base", start_date: "2026-12-07", end_date: "2026-12-13",
      target_volume_km: 16, notes: "Base phase", workouts: [], strength_sessions: [], hyrox_sessions: [],
    },
  ],
};

export function log(over: Partial<SessionLog>): SessionLog {
  return {
    id: "x_1", planned_session_id: null, date: "2026-11-30", kind: "strength", title: "Extra session",
    status: "done", started_at: "2026-11-30T17:00:00.000Z", ended_at: null, rpe: null, notes: "",
    flag_for_coach: false, source: "app", payload: {}, deleted: false, updated_at: "2026-11-30T17:00:00.000Z",
    ...over,
  };
}
