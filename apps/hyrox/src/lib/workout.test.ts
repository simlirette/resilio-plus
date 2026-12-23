import { describe, expect, it } from "vitest";
import { PLAN } from "./fixtures";
import { addExercise, addItem, completeSet, newPlannedLog, newSelfPlan, stopItemTimer, undoItem, updateItem, updateSet } from "./logs";
import { sessionsOn } from "./plan";
import type { LastIndex, SessionLog } from "./types";
import {
  currentExercise, currentItem, doneSummary, exerciseOrder, itemSummary, lastLine, nextAfterItem, nextAfterSet,
  plannedMeta, prevRoundTime, roundStats, sectionStats, setLabel, shortStation, splitTitle, strengthProgress, targetLine,
  hyroxProgress, whereText, finishStats, planTarget, itemPlanTarget, stationUnit,
} from "./workout";

const T0 = "2026-11-30T17:00:00.000Z";
const LAST: LastIndex = {
  SWING: { date: "2026-11-20", title: "Kettlebell Swing", sets: [
    { type: "normal", weight_kg: 20, reps: 15, duration_seconds: null, distance_meters: null, done: true }] },
  GOBLET: { date: "2026-11-24", title: "Goblet Squat", sets: [
    { type: "normal", weight_kg: 22.5, reps: 8, duration_seconds: null, distance_meters: null, done: true },
    { type: "normal", weight_kg: 22.5, reps: 7, duration_seconds: null, distance_meters: null, done: true }] },
};
const strength = (last: LastIndex = {}) => newPlannedLog(sessionsOn(PLAN, {}, "2026-11-30")[0], last, T0);
const hyrox = () => newPlannedLog(sessionsOn(PLAN, {}, "2026-12-02")[0], {}, T0);
const ex = (l: SessionLog, i: number) => l.payload.exercises![i];
/** Stop every set of exercise ei, empty fields → planned values. */
function doAll(l: SessionLog, ei: number, secs = 30): SessionLog {
  let out = l;
  ex(l, ei).sets.forEach((_, si) => { out = completeSet(out, ei, si, T0, secs).log; });
  return out;
}

describe("lifting text", () => {
  it("planned meta: sets × range @ kg, BW without a weight, time for timed work", () => {
    const l = strength();
    expect(plannedMeta(ex(l, 0))).toBe("4:00");
    expect(plannedMeta(ex(l, 1))).toBe("2 × 6–8 @ 25 kg");
    expect(plannedMeta(ex(l, 2))).toBe("2 × 12–16 · BW");
    expect(plannedMeta(ex(strength(LAST), 2))).toBe("2 × 12–16 @ 20 kg");
  });

  it("target line adds RIR and rest", () => {
    expect(targetLine(ex(strength(), 1))).toBe("2 × 6–8 @ 25 kg · RIR 1 · rest 2:00");
    expect(targetLine(ex(strength(), 0))).toBe("4:00 · rest 2:00");
  });

  it("last line: date and every working set", () => {
    expect(lastLine(LAST.GOBLET)).toBe("Last 24 Nov: 22.5 × 8, 22.5 × 7");
    expect(lastLine(undefined)).toBeNull();
  });

  it("done summary: one weight → kg × reps list; timed → time; bodyweight → BW", () => {
    let l = doAll(strength(), 1);
    expect(doneSummary(ex(l, 1))).toBe("25 kg × 6, 6");
    l = doAll(l, 0, 240);
    expect(doneSummary(ex(l, 0))).toBe("4:00");
    l = doAll(l, 2);
    expect(doneSummary(ex(l, 2))).toBe("BW × 12, 12");
  });

  it("band work: no kg anywhere, reps only", () => {
    const band: LastIndex = {
      BPA: { date: "2026-11-04", title: "Band Pullaparts", sets: [
        { type: "normal", weight_kg: null, reps: 15, duration_seconds: null, distance_meters: null, done: true }] },
      OHB: { date: "2026-11-04", title: "Overhead Band", sets: [
        { type: "normal", weight_kg: 0, reps: 15, duration_seconds: null, distance_meters: null, done: true }] },
    };
    let l = addExercise(strength(), "Overhead Band", band, T0, "warmup");
    const ei = 3;
    expect(plannedMeta(ex(l, ei))).toBe("2 × 15"); // not "@ 0 kg"
    expect(lastLine(band.OHB, true)).toBe("Last 4 Nov: 15"); // not "0 × 15"
    expect(lastLine(band.BPA, true)).toBe("Last 4 Nov: 15"); // not "BW × 15"
    l = completeSet(l, ei, 0, T0).log;
    expect(doneSummary(ex(l, ei))).toBe("15 reps"); // not "BW × 15"
    l = completeSet(l, ei, 1, T0).log;
    expect(doneSummary(ex(l, ei))).toBe("15, 15 reps");
    // A planned band exercise: 1 set of 15 at 0 kg reads "1 × 15".
    const planned = { ...ex(strength(), 1), title: "Face pull", target: { ...ex(strength(), 1).target!, load_kg: 0, rep_range: [15, 15] as [number, number] } };
    planned.sets = planned.sets.slice(2).map((x) => ({ ...x, ph: { weight_kg: 0, reps: 15, duration_seconds: null } }));
    expect(plannedMeta(planned)).toBe("1 × 15");
    // Dips / pull-ups keep BW.
    expect(lastLine({ date: "2026-11-04", title: "Chest Dip", sets: [band.BPA.sets[0]] })).toBe("Last 4 Nov: BW × 15");
  });

  it("equipment in brackets becomes a separate suffix", () => {
    expect(splitTitle("Bulgarian Split Squat (Dumbbell)")).toEqual({ name: "Bulgarian Split Squat", equip: "(Dumbbell)" });
    expect(splitTitle("Goblet Squat")).toEqual({ name: "Goblet Squat", equip: null });
    expect(splitTitle("Bicep Curl (EZ Bar) ")).toEqual({ name: "Bicep Curl", equip: "(EZ Bar)" });
  });

  it("set labels: W for warm-ups, then 1, 2…", () => {
    const e = ex(strength(), 1);
    expect([0, 1, 2].map((i) => setLabel(e, i))).toEqual(["W", "1", "2"]);
  });
});

describe("lifting position", () => {
  it("current exercise = first with a set not done, in block order", () => {
    let l = strength();
    expect(exerciseOrder(l)).toEqual([0, 1, 2]);
    expect(currentExercise(l)).toBe(0);
    l = doAll(l, 0);
    expect(currentExercise(l)).toBe(1);
    l = doAll(doAll(l, 1), 2);
    expect(currentExercise(l)).toBe(-1);
  });

  it("progress counts exercises with at least one set done", () => {
    let l = strength();
    expect(strengthProgress(l)).toEqual({ done: 0, total: 3 });
    l = completeSet(doAll(l, 0), 1, 0, T0, 30).log;
    expect(strengthProgress(l)).toEqual({ done: 2, total: 3 });
    expect(sectionStats(l, [1, 2])).toEqual({ done: 1, total: 2 });
  });

  it("next after a set: the next set of the exercise, else the next exercise", () => {
    let l = completeSet(doAll(strength(), 0), 1, 0, T0, 30).log;
    expect(nextAfterSet(l, 1)).toBe("Set 1");
    l = doAll(l, 1);
    expect(nextAfterSet(l, 1)).toBe("Kettlebell Swing");
    l = doAll(l, 2);
    expect(nextAfterSet(l, 2)).toBe("");
  });

  it("where: session · exercise, set", () => {
    const l = completeSet(doAll(strength(), 0), 1, 0, T0, 30).log;
    expect(whereText(l)).toBe("Legs + abs · goblet squat, set 1");
    expect(whereText(doAll(doAll(doAll(l, 1), 2), 0))).toBe("Legs + abs · all done");
  });

  it("finish stats: working sets and exercises done, skipped ones named", () => {
    const l = doAll(strength(), 1);
    expect(finishStats(l)).toEqual({ sets: 2, done: 1, total: 3, skipped: ["Air Bike", "Kettlebell Swing"] });
  });
});

describe("HYROX", () => {
  it("summaries, short names, current item, previous round", () => {
    let l = hyrox();
    const items = () => l.payload.items!;
    expect(itemSummary(items()[0])).toBe("50 m @ 24 kg");
    expect(shortStation(items()[0])).toBe("Farmers");
    expect(shortStation(items()[1])).toBe("Run");
    expect(currentItem(l)).toBe(0);
    l = stopItemTimer(l, 0, 41, T0).log;
    l = stopItemTimer(l, 1, 100, T0).log;
    expect(currentItem(l)).toBe(2);
    expect(prevRoundTime(items(), 2)).toEqual({ round: 1, seconds: 41 });
    expect(prevRoundTime(items(), 0)).toBeNull();
    expect(roundStats(items(), 1)).toEqual({ done: 2, total: 2, seconds: 141 });
    expect(hyroxProgress(l)).toEqual({ done: 2, total: 4 });
    expect(nextAfterItem(l, 1)).toBe("Farmers carry");
    expect(whereText(l)).toBe("HYROX technique #1 · round 2, farmers carry");
  });

  it("undo a station: back to not started, typed values kept", () => {
    const l = stopItemTimer(hyrox(), 0, 41, T0).log;
    const u = undoItem(l, 0, T0).payload.items![0];
    expect(u).toMatchObject({ done: false, duration_seconds: null, weight_kg: 24, distance_meters: 50 });
  });
});

describe("planning targets", () => {
  const T = "2026-12-01T08:00:00.000Z";
  it("planTarget reads the typed targets, else the placeholders", () => {
    let l = addExercise(addExercise(newSelfPlan("2026-12-03", "x_p", T, "strength", ""), "Goblet Squat", {}, T), "Plank", {}, T);
    l = updateSet(l, 0, 0, { weight_kg: 24, reps: 10 }, T);
    l = updateSet(l, 1, 0, { duration_seconds: 60 }, T);
    expect(planTarget(l.payload.exercises![0])).toBe("2 × 10 @ 24 kg");
    expect(planTarget(l.payload.exercises![1])).toBe("2 × 1:00");
    expect(planTarget({ ...l.payload.exercises![0], sets: [] })).toBe("0 sets");
  });

  it("itemPlanTarget joins kg, metres and reps", () => {
    const l = updateItem(addItem(newSelfPlan("2026-12-03", "x_h", T, "hyrox", ""), "Wall balls", T), 0, { weight_kg: 6, reps: 100 }, T);
    expect(itemPlanTarget(l.payload.items![0])).toBe("6 kg · 100 reps");
  });

  it("stationUnit: runs and distance stations take metres, wall balls reps; a coach plan keeps its own unit", () => {
    let l = newSelfPlan("2026-12-03", "x_h", T, "hyrox", "");
    for (const t of ["Run", "SkiErg", "Sled push", "Wall balls", "Burpee broad jumps", "Rowing", "Farmers carry", "Sandbag lunges", "Bear crawl"]) l = addItem(l, t, T);
    expect(l.payload.items!.map((x) => stationUnit(x, true))).toEqual(
      ["distance", "distance", "distance", "reps", "distance", "distance", "distance", "distance", "reps"]);
    expect(stationUnit(l.payload.items![1], false)).toBe("reps"); // coach item without a planned distance
  });
});

describe("block item targets", () => {
  const T = "2026-12-01T08:00:00.000Z";
  it("itemPlanTarget reads the unit: time, max, each side, lbs, note", () => {
    const base = addItem(newSelfPlan("2026-12-03", "x_h", T, "hyrox", ""), "Bench Press", T).payload.items![0];
    expect(itemPlanTarget({ ...base, unit: "seconds", duration_seconds: 20, each_side: true })).toBe("0:20 · each side");
    expect(itemPlanTarget({ ...base, unit: "max", max_of: "reps", cap_seconds: 60 })).toBe("max reps in 1:00");
    expect(itemPlanTarget({ ...base, unit: "reps", reps: 10, weight_kg: 9.07, load_unit: "lbs" })).toBe("20 lbs · 10 reps");
    expect(itemPlanTarget({ ...base, unit: "max", target_text: "unbroken" })).toBe("max reps · unbroken");
    expect(itemPlanTarget({ ...base, unit: "reps", reps: 15, weight_kg: 40, target_text: "RPE 7" })).toBe("40 kg · 15 reps · RPE 7");
  });
});
