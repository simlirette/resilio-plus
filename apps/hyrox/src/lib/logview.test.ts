import { describe, expect, it } from "vitest";
import { PLAN } from "./fixtures";
import { newPlannedLog, stopItemTimer, stopSetTimer } from "./logs";
import {
  currentExercise, currentItem, doneSummary, exerciseDone, firstOpenSet, itemSummary, logProgress, roundBlocks, sectionProgress,
  upcomingText,
} from "./logview";
import { sessionsOn } from "./plan";
import type { LogExercise, LogSet } from "./types";

const T0 = "2026-11-30T17:00:00.000Z";
const strength = () => newPlannedLog(sessionsOn(PLAN, {}, "2026-11-30")[0], {}, T0);
const hyrox = () => newPlannedLog(sessionsOn(PLAN, {}, "2026-12-02")[0], {}, T0);
const set = (o: Partial<LogSet>): LogSet => ({
  type: "normal", weight_kg: null, reps: null, duration_seconds: null, distance_meters: null, done: true, ...o,
});
const ex = (sets: LogSet[]): LogExercise => ({ template_id: null, title: "X", sets });

describe("current exercise", () => {
  it("is the first exercise (in block order) with an unfinished set", () => {
    let l = strength();
    expect(currentExercise(l)).toBe(0); // Air Bike, warm-up
    l = stopSetTimer(l, 0, 0, 240, T0).log;
    expect(exerciseDone(l.payload.exercises![0])).toBe(true);
    expect(currentExercise(l)).toBe(1); // Goblet Squat
  });

  it("follows block order, not array order, and is null when everything is done", () => {
    const l = strength();
    l.payload.exercises![0].section = "cooldown"; // Air Bike moved to the end
    expect(currentExercise(l)).toBe(1);
    for (const e of l.payload.exercises!) for (const s of e.sets) s.done = true;
    expect(currentExercise(l)).toBeNull();
  });

  it("an exercise without sets is never current nor done", () => {
    expect(exerciseDone(ex([]))).toBe(false);
  });

  it("first open set: the first set not done, else -1", () => {
    expect(firstOpenSet(ex([set({}), set({ done: false }), set({ done: false })]))).toBe(1);
    expect(firstOpenSet(ex([set({})]))).toBe(-1);
  });
});

describe("one-line summaries", () => {
  it("done: same weight → '25 kg × 8, 8'; warm-ups left out", () => {
    expect(doneSummary(ex([set({ type: "warmup", weight_kg: 15, reps: 8 }), set({ weight_kg: 25, reps: 8 }), set({ weight_kg: 25, reps: 8 })])))
      .toBe("25 kg × 8, 8");
  });
  it("done: mixed weights, bodyweight, timed work, Hevy floats", () => {
    expect(doneSummary(ex([set({ weight_kg: 20, reps: 8 }), set({ weight_kg: 22.5, reps: 6 })]))).toBe("20×8, 22.5×6");
    expect(doneSummary(ex([set({ reps: 10 }), set({ reps: 9 })]))).toBe("BW × 10, 9");
    expect(doneSummary(ex([set({ duration_seconds: 240 })]))).toBe("4:00");
    expect(doneSummary(ex([set({ duration_seconds: 0 })]))).toBe("0:00"); // timer tapped twice quickly
    expect(doneSummary(ex([set({ weight_kg: 77.11079460405875, reps: 12 })]))).toBe("77 kg × 12");
  });
  it("done: only warm-up sets done → the warm-ups", () => {
    expect(doneSummary(ex([set({ type: "warmup", weight_kg: 15, reps: 8 })]))).toBe("15 kg × 8");
  });
  it("upcoming: the coach's target, else the set count", () => {
    const l = strength();
    expect(upcomingText(l.payload.exercises![1])).toBe("2×6–8 @ 25 kg · +1 warm-up · RIR 1 · rest 2:00");
    expect(upcomingText(ex([set({ done: false }), set({ done: false })]))).toBe("2 sets");
  });
});

describe("progress", () => {
  it("per section: exercises done / exercises", () => {
    let l = strength();
    l = stopSetTimer(l, 0, 0, 240, T0).log;
    const ex0 = l.payload.exercises!;
    expect(sectionProgress([{ e: ex0[0] }])).toEqual({ done: 1, total: 1 });
    expect(sectionProgress([{ e: ex0[1] }, { e: ex0[2] }])).toEqual({ done: 0, total: 2 });
  });
  it("whole log: sets or stations done / total", () => {
    let l = strength();
    expect(logProgress(l)).toEqual({ done: 0, total: 6 });
    l = stopSetTimer(l, 1, 1, 50, T0).log;
    expect(logProgress(l)).toEqual({ done: 1, total: 6 });
    let h = hyrox();
    h = stopItemTimer(h, 0, 42, T0).log;
    expect(logProgress(h)).toEqual({ done: 1, total: 4 });
  });
});

describe("HYROX rounds", () => {
  it("groups items by round; current item = first not done", () => {
    let h = hyrox();
    expect(roundBlocks(h).map((b) => [b.round, b.items.map((x) => x.i)])).toEqual([[1, [0, 1]], [2, [2, 3]]]);
    expect(currentItem(h)).toBe(0);
    h = stopItemTimer(h, 0, 42, T0).log;
    expect(currentItem(h)).toBe(1);
    expect(itemSummary(h.payload.items![0])).toBe("50 m @ 24 kg · 0:42");
  });
});
