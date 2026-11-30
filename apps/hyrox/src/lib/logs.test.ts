import { describe, expect, it } from "vitest";
import { PLAN, log } from "./fixtures";
import { sessionsOn } from "./plan";
import {
  addExercise, addSet, discardLog, finishLog, markMissed, newExtraLog, newPlannedLog, patchLog,
  removeExercise, removeSet, stopItemTimer, stopSetTimer, toggleItem, toggleSet, updateItem, updateSet,
} from "./logs";
import type { LastIndex } from "./types";

const T0 = "2026-11-30T17:00:00.000Z";
const T1 = "2026-11-30T17:05:00.000Z";
const LAST: LastIndex = {
  SWING: { date: "2026-11-20", title: "Kettlebell Swing", sets: [
    { type: "normal", weight_kg: 20, reps: 15, duration_seconds: null, distance_meters: null, done: true }] },
  GOBLET: { date: "2026-11-20", title: "Goblet Squat", sets: [
    { type: "normal", weight_kg: 22.5, reps: 8, duration_seconds: null, distance_meters: null, done: true }] },
};
const strengthRef = () => sessionsOn(PLAN, {}, "2026-11-30")[0];
const hyroxRef = () => sessionsOn(PLAN, {}, "2026-12-02")[0];
const runRef = () => sessionsOn(PLAN, {}, "2026-12-01")[0];

describe("newPlannedLog", () => {
  it("builds a strength log with warm-ups and placeholders from plan, else last time", () => {
    const l = newPlannedLog(strengthRef(), LAST, T0);
    expect(l).toMatchObject({ id: "log_s_1", planned_session_id: "s_1", kind: "strength", status: "in_progress", source: "app", started_at: T0, updated_at: T0 });
    const [bike, goblet, swing] = l.payload.exercises!;
    expect(bike.sets).toHaveLength(1);
    expect(bike.sets[0].ph).toEqual({ weight_kg: null, reps: null, duration_seconds: 240 });
    expect(goblet.sets.map((s) => s.type)).toEqual(["warmup", "normal", "normal"]);
    expect(goblet.sets[0].ph).toEqual({ weight_kg: 15, reps: 8, duration_seconds: null }); // 60 % of planned 25 kg
    expect(goblet.sets[1].ph).toEqual({ weight_kg: 25, reps: 8, duration_seconds: null }); // plan load, last reps
    expect(swing.sets[0].ph).toEqual({ weight_kg: 20, reps: 15, duration_seconds: null }); // no plan load → last time
    expect(swing.target?.rest_seconds).toBe(90);
    expect(goblet.sets[1]).toMatchObject({ weight_kg: null, reps: null, done: false });
  });

  it("builds HYROX rounds × segments", () => {
    const l = newPlannedLog(hyroxRef(), {}, T0);
    expect(l.payload.items).toHaveLength(4);
    expect(l.payload.items![0]).toMatchObject({ round: 1, segment_index: 0, label: "Farmers carry", target_text: "50 m @ 24 kg", rest_seconds: 60,
      ph: { weight_kg: 24, reps: null, distance_meters: 50 } });
    expect(l.payload.items![3]).toMatchObject({ round: 2, segment_index: 1, label: "Run" });
  });

  it("builds a run log", () => {
    expect(newPlannedLog(runRef(), {}, T0).payload).toEqual({ distance_km: null, duration_seconds: null });
  });
});

describe("placeholders", () => {
  it("rounds last-time weights to 0.1 kg", () => {
    const last: LastIndex = { SWING: { date: "2026-04-04", title: "Kettlebell Swing", sets: [
      { type: "normal", weight_kg: 77.11079460405875, reps: 12, duration_seconds: null, distance_meters: null, done: true }] } };
    const l = newPlannedLog(strengthRef(), last, T0);
    expect(l.payload.exercises![2].sets[0].ph?.weight_kg).toBe(77.1);
    expect(addExercise(l, "Kettlebell Swing", last, T1).payload.exercises![3].sets[0].ph?.weight_kg).toBe(77.1);
  });
});

describe("strength edits", () => {
  it("ticking an empty set fills it from placeholders and returns the rest", () => {
    const l0 = newPlannedLog(strengthRef(), LAST, T0);
    const { log: l1, rest } = toggleSet(l0, 1, 1, T1);
    expect(l1.payload.exercises![1].sets[1]).toMatchObject({ weight_kg: 25, reps: 8, done: true });
    expect(rest).toBe(120);
    expect(l1.updated_at).toBe(T1);
    expect(l0.payload.exercises![1].sets[1].done).toBe(false); // immutable
    const { log: l2, rest: r2 } = toggleSet(l1, 1, 1, T1);
    expect(l2.payload.exercises![1].sets[1].done).toBe(false);
    expect(r2).toBeNull();
  });

  it("ticking a timed set fills its duration", () => {
    const { log: l } = toggleSet(newPlannedLog(strengthRef(), LAST, T0), 0, 0, T1);
    expect(l.payload.exercises![0].sets[0]).toMatchObject({ duration_seconds: 240, done: true });
  });

  it("typed values win over placeholders", () => {
    let l = updateSet(newPlannedLog(strengthRef(), LAST, T0), 1, 1, { weight_kg: 27.5 }, T1);
    l = toggleSet(l, 1, 1, T1).log;
    expect(l.payload.exercises![1].sets[1]).toMatchObject({ weight_kg: 27.5, reps: 8 });
  });

  it("stopping a set stopwatch records time and ticks it", () => {
    const { log: l, rest } = stopSetTimer(newPlannedLog(strengthRef(), LAST, T0), 2, 0, 41, T1);
    expect(l.payload.exercises![2].sets[0]).toMatchObject({ duration_seconds: 41, done: true, weight_kg: 20 });
    expect(rest).toBe(90);
  });

  it("adds and removes sets and exercises", () => {
    let l = newPlannedLog(strengthRef(), LAST, T0);
    l = updateSet(l, 2, 1, { weight_kg: 24, reps: 12 }, T1);
    l = addSet(l, 2, T1);
    expect(l.payload.exercises![2].sets[2].ph).toEqual({ weight_kg: 24, reps: 12, duration_seconds: null });
    l = removeSet(l, 2, T1);
    expect(l.payload.exercises![2].sets).toHaveLength(2);
    l = removeExercise(l, 0, T1);
    expect(l.payload.exercises!.map((e) => e.title)).toEqual(["Goblet Squat", "Kettlebell Swing"]);
    l = addExercise(l, "goblet squat", LAST, T1);
    expect(l.payload.exercises![2]).toMatchObject({ template_id: "GOBLET", title: "Goblet Squat", added: true });
    expect(l.payload.exercises![2].sets[0].ph).toEqual({ weight_kg: 22.5, reps: 8, duration_seconds: null });
    l = addExercise(l, "Sled push", LAST, T1);
    expect(l.payload.exercises![3]).toMatchObject({ template_id: null, title: "Sled push" });
  });
});

describe("HYROX edits", () => {
  it("ticks, edits and times stations", () => {
    let l = newPlannedLog(hyroxRef(), {}, T0);
    const t = toggleItem(l, 0, T1);
    expect(t.log.payload.items![0]).toMatchObject({ done: true, weight_kg: 24, distance_meters: 50 });
    expect(t.rest).toBe(60);
    l = updateItem(t.log, 1, { distance_meters: 380 }, T1);
    const s = stopItemTimer(l, 1, 95, T1);
    expect(s.log.payload.items![1]).toMatchObject({ duration_seconds: 95, done: true, distance_meters: 380 });
    expect(s.rest).toBe(0);
  });
});

describe("whole log", () => {
  it("extra, missed, patch, finish, discard", () => {
    const x = newExtraLog("2026-11-30", "x_abc", T0);
    expect(x).toMatchObject({ id: "x_abc", planned_session_id: null, kind: "strength", title: "Extra session", payload: { exercises: [] } });
    const m = markMissed(strengthRef(), null, "Sick", T1);
    expect(m).toMatchObject({ id: "log_s_1", status: "missed", flag_for_coach: true, notes: "Sick", started_at: null, ended_at: T1, payload: {} });
    const existing = log({ id: "log_s_1", planned_session_id: "s_1", status: "in_progress", payload: { exercises: [] } });
    expect(markMissed(strengthRef(), existing, "", T1).payload).toEqual({});
    const p = patchLog(x, { rpe: 7, notes: "ok" }, T1);
    expect(p).toMatchObject({ rpe: 7, notes: "ok", updated_at: T1 });
    const f = finishLog(p, T1);
    expect(f).toMatchObject({ status: "done", ended_at: T1 });
    expect(finishLog({ ...f, ended_at: T0 }, T1).ended_at).toBe(T0);
    expect(discardLog(f, T1)).toMatchObject({ deleted: true, updated_at: T1 });
  });
});
