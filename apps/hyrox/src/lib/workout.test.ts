import { describe, expect, it } from "vitest";
import { PLAN } from "./fixtures";
import { newPlannedLog, stopItemTimer, stopSetTimer, undoItem } from "./logs";
import { sessionsOn } from "./plan";
import type { LastIndex, SessionLog } from "./types";
import {
  currentExercise, currentItem, doneSummary, exerciseOrder, itemSummary, lastLine, nextAfterItem, nextAfterSet,
  plannedMeta, prevRoundTime, roundStats, sectionStats, setLabel, shortStation, splitTitle, strengthProgress, targetLine,
  hyroxProgress, whereText, finishStats,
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
  ex(l, ei).sets.forEach((_, si) => { out = stopSetTimer(out, ei, si, secs, T0).log; });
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
    l = stopSetTimer(doAll(l, 0), 1, 0, 30, T0).log;
    expect(strengthProgress(l)).toEqual({ done: 2, total: 3 });
    expect(sectionStats(l, [1, 2])).toEqual({ done: 1, total: 2 });
  });

  it("next after a set: the next set of the exercise, else the next exercise", () => {
    let l = stopSetTimer(doAll(strength(), 0), 1, 0, 30, T0).log;
    expect(nextAfterSet(l, 1)).toBe("Set 1");
    l = doAll(l, 1);
    expect(nextAfterSet(l, 1)).toBe("Kettlebell Swing");
    l = doAll(l, 2);
    expect(nextAfterSet(l, 2)).toBe("");
  });

  it("where: session · exercise, set", () => {
    const l = stopSetTimer(doAll(strength(), 0), 1, 0, 30, T0).log;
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
