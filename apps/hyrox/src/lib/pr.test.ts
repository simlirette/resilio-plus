import { describe, expect, it } from "vitest";
import { earlierSets, isPr, priorSets } from "./pr";
import { log } from "./fixtures";

const set = (w: number | null, reps: number | null, over: object = {}) =>
  ({ type: "normal", weight_kg: w, reps, duration_seconds: null, distance_meters: null, done: true, ...over });
const hist = [{ w: 100, reps: 5 }, { w: 80, reps: 8 }];

describe("isPr", () => {
  it("heavier at the same or more reps", () => {
    expect(isPr(set(105, 5), hist)).toBe(true);
    expect(isPr(set(100, 5), hist)).toBe(false);
    expect(isPr(set(102.5, 4), hist)).toBe(true);
    expect(isPr(set(90, 5), hist)).toBe(false); // lighter than 100x5
  });
  it("more reps at the same weight", () => {
    expect(isPr(set(100, 6), hist)).toBe(true);
    expect(isPr(set(80, 9), hist)).toBe(true);
    expect(isPr(set(80, 8), hist)).toBe(false);
  });
  it("lighter weight with more reps is not a record", () => {
    expect(isPr(set(40, 20), hist)).toBe(false);
  });
  it("needs history, real numbers and a working set", () => {
    expect(isPr(set(200, 5), [])).toBe(false);
    expect(isPr(set(null, 5), hist)).toBe(false);
    expect(isPr(set(120, null), hist)).toBe(false);
    expect(isPr(set(120, 5, { type: "warmup" }), hist)).toBe(false);
  });
  it("sets already done in this session raise the bar", () => {
    const earlier = earlierSets([set(105, 5), set(105, 5)], 1);
    expect(isPr(set(105, 5), hist, earlier)).toBe(false);
    expect(isPr(set(107.5, 5), hist, earlier)).toBe(true);
  });
});

describe("priorSets", () => {
  it("collects done working sets of the template from other logs only", () => {
    const ex = (id: string, sets: object[]) => ({ template_id: id, title: "Squat", sets });
    const a = log({ id: "a", kind: "strength", status: "done", payload: { exercises: [ex("T1", [set(100, 5), set(60, 5, { type: "warmup" }), set(90, 5, { done: false })]), ex("T2", [set(50, 5)])] } as never });
    const cur = log({ id: "cur", kind: "strength", status: "done", payload: { exercises: [ex("T1", [set(500, 5)])] } as never });
    const del = log({ id: "d", kind: "strength", status: "done", deleted: true, payload: { exercises: [ex("T1", [set(300, 5)])] } as never });
    expect(priorSets({ a, cur, d: del }, "T1", "cur")).toEqual([{ w: 100, reps: 5 }]);
    expect(priorSets({ a }, null, "cur")).toEqual([]);
  });
});
