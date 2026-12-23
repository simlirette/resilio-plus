// Session builder (design handoff 2026-12-23): exercises with sets, reps ladder, four rests, moves.
import { describe, expect, it } from "vitest";
import { PLAN } from "./fixtures";
import {
  addBlock, addBlockItem, blockMinutes, exercisesOf, hasLoad, loadText, restAfter, sessionMinutes, setAmounts, setBlockRounds, setOf, updateBlock,
  updateBlockItem, weightBox, weightOptions, withBlocks,
} from "./blocks";
import {
  addSet, blockSummary, clearLadder, ladderOf, moveBlock, moveExercise, parseLadder, removeSet, replaceExercise,
  setLadder, setRestBetweenSets, setSetAmount, setSetLoad,
} from "./builder";
import { newPlannedLog, newSelfPlan } from "./logs";
import { selfPreview } from "./planview";
import { itemPlanTarget } from "./workout";
import { sessionsOn } from "./plan";
import type { SessionLog } from "./types";

const T = "2026-12-01T08:00:00.000Z";
const plan = () => newSelfPlan("2026-12-03", "x_h", T, "hyrox", "Engine");
const coachHyrox = () => newPlannedLog(sessionsOn(PLAN, {}, "2026-12-02")[0], {}, T);
/** Walking order as "round.exercise.set". */
const walk = (l: SessionLog, b: string) => (l.payload.items ?? []).filter((x) => x.block_id === b).map((x) => `${x.round}.${x.label}.${x.set}`);
const exId = (l: SessionLog, b: string, k: number) => exercisesOf(l, b)[k].ex_id;
/** One block "b" with Wall Balls (reps) and Row (distance), 2 rounds. */
function wallRow(): SessionLog {
  let l = addBlockItem(addBlockItem(addBlock(plan(), "b", T), "b", "Wall Balls", T), "b", "Row", T);
  l = setBlockRounds(l, "b", 2, T);
  return l;
}

describe("migration: withBlocks gives own exercises an ex_id and set 1", () => {
  it("an old own payload (no ex_id): ex_id = <block>:<position in its round>, set 1, amounts untouched", () => {
    const l = setAmounts(wallRow(), "b", 0, [21, 15], T);
    const old = structuredClone(l);
    for (const x of old.payload.items!) { delete x.ex_id; delete x.set; }
    const m = withBlocks(old);
    expect(m.payload.items!.map((x) => [x.ex_id, x.set, x.reps])).toEqual([
      ["b:0", 1, 21], ["b:1", 1, null], ["b:0", 1, 15], ["b:1", 1, null]]);
    expect(withBlocks(m)).toBe(m); // nothing left to do: same object
  });

  it("a coach session never gets an ex_id", () => {
    const m = withBlocks(coachHyrox());
    expect(m.payload.items!.every((x) => x.ex_id === undefined && x.set === undefined)).toBe(true);
  });

  it("a new exercise gets its own ex_id in every round, set 1", () => {
    const l = wallRow();
    const ids = exercisesOf(l, "b").map((e) => e.ex_id);
    expect(new Set(ids).size).toBe(2);
    expect(l.payload.items!.map((x) => [x.round, x.ex_id, x.set])).toEqual([
      [1, ids[0], 1], [1, ids[1], 1], [2, ids[0], 1], [2, ids[1], 1]]);
  });
});

describe("sets", () => {
  it("+ SET copies the last set (values, weight, rest) into every round; order block → round → exercise → set", () => {
    let l = wallRow();
    const wb = exId(l, "b", 0);
    l = setSetLoad(setSetAmount(l, "b", wb, 1, 20, T), "b", wb, 1, 6, T);
    l = setRestBetweenSets(l, "b", wb, 30, T);
    l = addSet(l, "b", wb, T);
    expect(walk(l, "b")).toEqual(["1.Wall Balls.1", "1.Wall Balls.2", "1.Row.1", "2.Wall Balls.1", "2.Wall Balls.2", "2.Row.1"]);
    const sets = l.payload.items!.filter((x) => x.ex_id === wb);
    expect(sets.map((x) => [x.reps, x.weight_kg, x.rest_seconds, x.done])).toEqual(Array(4).fill([20, 6, 30, false]));
    expect(l.payload.items!.map((x) => x.segment_index)).toEqual([0, 1, 2, 0, 1, 2]);
  });

  it("an edit of set k writes it in every round; remove a set; the last set stays", () => {
    let l = wallRow();
    const wb = exId(l, "b", 0);
    l = addSet(addSet(l, "b", wb, T), "b", wb, T);
    l = setSetAmount(l, "b", wb, 2, 15, T);
    expect(l.payload.items!.filter((x) => x.ex_id === wb).map((x) => `${x.round}.${x.set}:${x.reps}`))
      .toEqual(["1.1:null", "1.2:15", "1.3:null", "2.1:null", "2.2:15", "2.3:null"]);
    l = removeSet(l, "b", wb, 1, T);
    expect(l.payload.items!.filter((x) => x.ex_id === wb).map((x) => `${x.round}.${x.set}:${x.reps}`))
      .toEqual(["1.1:15", "1.2:null", "2.1:15", "2.2:null"]);
    l = removeSet(removeSet(l, "b", wb, 2, T), "b", wb, 1, T);
    expect(l.payload.items!.filter((x) => x.ex_id === wb).length).toBe(2); // one set per round is kept
  });

  it("weight typed in lbs is stored in kg; time and distance amounts go to their field", () => {
    let l = wallRow();
    const [wb, row] = [exId(l, "b", 0), exId(l, "b", 1)];
    l = updateBlockItem(l, "b", wb, { load_unit: "lbs" }, T);
    l = setSetLoad(l, "b", wb, 1, 20, T);
    expect(l.payload.items!.find((x) => x.ex_id === wb)!.weight_kg).toBe(9.07);
    l = setSetAmount(l, "b", row, 1, 500, T);
    expect(l.payload.items!.filter((x) => x.ex_id === row).map((x) => x.distance_meters)).toEqual([500, 500]);
  });

  it("live: Set 2 / 3 only when the exercise has more than one set", () => {
    let l = wallRow();
    const wb = exId(l, "b", 0);
    expect(setOf(l, 0)).toBeNull();
    l = addSet(addSet(l, "b", wb, T), "b", wb, T);
    expect([setOf(l, 0), setOf(l, 1), setOf(l, 2), setOf(l, 3)]).toEqual([{ set: 1, of: 3 }, { set: 2, of: 3 }, { set: 3, of: 3 }, null]);
  });
});

describe("reps ladder", () => {
  it("parseLadder reads 21-15-9, 21,15,9, 21 15 9; refuses bad input", () => {
    expect(parseLadder("21-15-9")).toEqual([21, 15, 9]);
    expect(parseLadder("21,15,9")).toEqual([21, 15, 9]);
    expect(parseLadder(" 21 15  9 ")).toEqual([21, 15, 9]);
    expect(parseLadder("21, 15 - 9")).toEqual([21, 15, 9]);
    for (const bad of ["", "21-x", "0-5", "1.5", "-"]) expect(parseLadder(bad)).toBeNull();
    expect(parseLadder(Array(21).fill("5").join("-"))).toBeNull();
    expect(parseLadder(Array(20).fill("5").join("-"))).toHaveLength(20);
  });

  it("the rounds follow the ladder (growing, then shrinking); one set per round; the other exercises keep their values", () => {
    let l = wallRow();
    const [wb, row] = [exId(l, "b", 0), exId(l, "b", 1)];
    l = setSetAmount(l, "b", row, 1, 250, T);
    l = addSet(l, "b", wb, T);
    l = setLadder(l, "b", wb, [21, 15, 9], T);
    expect(l.payload.blocks![0].rounds).toBe(3);
    expect(walk(l, "b")).toEqual(["1.Wall Balls.1", "1.Row.1", "2.Wall Balls.1", "2.Row.1", "3.Wall Balls.1", "3.Row.1"]);
    expect(l.payload.items!.filter((x) => x.ex_id === wb).map((x) => [x.reps, x.ladder])).toEqual([[21, true], [15, true], [9, true]]);
    expect(l.payload.items!.filter((x) => x.ex_id === row).map((x) => x.distance_meters)).toEqual([250, 250, 250]);
    l = setLadder(l, "b", wb, [10, 8], T);
    expect(l.payload.blocks![0].rounds).toBe(2);
    expect(ladderOf(l, "b")).toEqual({ ex_id: wb, values: [10, 8], stored: true });
  });

  it("only for reps, at most one per block", () => {
    let l = wallRow();
    const [wb, row] = [exId(l, "b", 0), exId(l, "b", 1)];
    expect(setLadder(l, "b", row, [3, 2, 1], T)).toBe(l);
    l = addBlockItem(l, "b", "Burpees", T);
    l = setLadder(l, "b", wb, [21, 15, 9], T);
    const bur = exId(l, "b", 2);
    expect(setLadder(l, "b", bur, [5, 4, 3], T)).toBe(l);
  });

  it("turning it off keeps the rounds and puts the first number in every round", () => {
    let l = wallRow();
    const wb = exId(l, "b", 0);
    l = clearLadder(setLadder(l, "b", wb, [21, 15, 9], T), "b", wb, T);
    expect(l.payload.blocks![0].rounds).toBe(3);
    expect(l.payload.items!.filter((x) => x.ex_id === wb).map((x) => [x.reps, x.ladder])).toEqual([[21, undefined], [21, undefined], [21, undefined]]);
    expect(ladderOf(l, "b")).toBeNull();
  });

  it("old per-round reps (typed 21,15,9 before) read as a ladder, nothing written", () => {
    const l = setAmounts(wallRow(), "b", 0, [21, 15, 9], T);
    expect(ladderOf(l, "b")).toEqual({ ex_id: exId(l, "b", 0), values: [21, 15, 9], stored: false });
    expect(l.payload.items!.some((x) => x.ladder)).toBe(false);
    expect(ladderOf(setAmounts(wallRow(), "b", 0, [20], T), "b")).toBeNull();
  });

  it("a unit change away from reps drops the ladder", () => {
    let l = wallRow();
    const wb = exId(l, "b", 0);
    l = updateBlockItem(setLadder(l, "b", wb, [21, 15, 9], T), "b", wb, { unit: "seconds" }, T);
    expect(l.payload.items!.some((x) => x.ladder)).toBe(false);
  });
});

describe("restAfter: the five steps (exercises with ex_id)", () => {
  function twoBlocks(): SessionLog {
    let l = wallRow();
    const wb = exId(l, "b", 0);
    l = setRestBetweenSets(addSet(l, "b", wb, T), "b", wb, 30, T);
    l = updateBlock(l, "b", { rest_seconds: 120, rest_between_exercises_seconds: 45, rest_after_seconds: 180 }, T);
    l = addBlockItem(addBlock(l, "c", T), "c", "Burpees", T);
    return updateBlock(l, "c", { rest_after_seconds: 99 }, T);
  }
  it("set → set, exercise → exercise, round → round, block → block, last → 0", () => {
    const l = twoBlocks();
    // b: r1 WB1 WB2 Row, r2 WB1 WB2 Row; c: Burpees
    expect(l.payload.items!.map((_, i) => restAfter(l, i))).toEqual([30, 45, 120, 30, 45, 180, 0]);
  });

  it("a coach session keeps today's rests exactly", () => {
    const l = coachHyrox();
    const it0 = l.payload.items!;
    const wu = { ...structuredClone(it0[0]), section: "warmup" as const, round: 0, rest_seconds: 30, label: "Jog" };
    const wu2 = { ...structuredClone(it0[0]), section: "warmup" as const, round: 0, rest_seconds: 15, label: "Drills" };
    const cd = { ...structuredClone(it0[1]), section: "cooldown" as const, round: 0, rest_seconds: 20, label: "Stretch" };
    it0[1].rest_seconds = 45; it0[2].rest_seconds = 90;
    l.payload.items = [wu, wu2, ...it0, cd];
    expect(l.payload.items.map((_, i) => restAfter(l, i))).toEqual([30, 15, 60, 45, 90, 0, 0]); // recorded before the change
    const w = withBlocks(l);
    w.payload.blocks![1].rest_seconds = 120;
    expect(w.payload.items!.map((_, i) => restAfter(w, i))).toEqual([30, 15, 60, 120, 90, 120, 0]);
  });
});

describe("minutes", () => {
  it("blockMinutes counts every set's time and the rests inside the block; sessionMinutes adds the rests between blocks", () => {
    let l = addBlockItem(addBlockItem(addBlock(plan(), "b", T), "b", "Plank", T), "b", "Bike", T);
    const [pl, bk] = [exId(l, "b", 0), exId(l, "b", 1)];
    l = updateBlockItem(updateBlockItem(l, "b", pl, { unit: "seconds" }, T), "b", bk, { unit: "seconds" }, T);
    l = setSetAmount(setSetAmount(l, "b", pl, 1, 60, T), "b", bk, 1, 120, T);
    l = setRestBetweenSets(addSet(l, "b", pl, T), "b", pl, 30, T); // plank 60 + 30 + 60
    l = setBlockRounds(updateBlock(l, "b", { rest_seconds: 60, rest_between_exercises_seconds: 30, rest_after_seconds: 120 }, T), "b", 2, T);
    // per round: 60 + 30 + 60 + 30 + 120 = 300; ×2 + 60 between rounds = 660 s = 11 min
    expect(blockMinutes(l, "b")).toBe(11);
    l = addBlockItem(addBlock(l, "c", T), "c", "Jog", T);
    l = setSetAmount(updateBlockItem(l, "c", exId(l, "c", 0), { unit: "seconds" }, T), "c", exId(l, "c", 0), 1, 300, T);
    expect(sessionMinutes(l)).toBe(11 + 2 + 5);
    expect(sessionMinutes(addBlockItem(l, "c", "Wall Balls", T))).toBeNull(); // reps: no time
  });
});

describe("no weight", () => {
  it("load_unit none: no weight box even for a sled; no load text", () => {
    let l = addBlockItem(addBlock(plan(), "b", T), "b", "Sled Push", T);
    const x0 = l.payload.items![0];
    expect([hasLoad(x0), weightBox(x0)]).toEqual([true, true]);
    l = updateBlockItem(l, "b", exId(l, "b", 0), { load_unit: "none" }, T);
    const x = l.payload.items![0];
    expect([hasLoad(x), weightBox(x), loadText(x)]).toEqual([false, false, ""]);
  });

  it("WEIGHT KG chosen on an erg shows the weight box; the ladder can start before reps are typed", () => {
    let l = addBlockItem(addBlock(plan(), "b", T), "b", "Row", T);
    expect(weightBox(l.payload.items![0])).toBe(false);
    l = updateBlockItem(l, "b", exId(l, "b", 0), { load_unit: "kg" }, T);
    expect(weightBox(l.payload.items![0])).toBe(true);
    let w = setBlockRounds(addBlockItem(addBlock(plan(), "w", T), "w", "Wall Balls", T), "w", 3, T);
    w = setLadder(w, "w", exId(w, "w", 0), [null, null, null], T);
    expect(ladderOf(w, "w")).toEqual({ ex_id: exId(w, "w", 0), values: [null, null, null], stored: true });
  });
});

describe("moves", () => {
  it("moveBlock: blocks and their items reorder, values kept", () => {
    let l = setLadder(wallRow(), "b", "b:0", [21, 15, 9], T);
    l = addBlockItem(addBlock(l, "c", T), "c", "Burpees", T);
    const before = l.payload.items!.filter((x) => x.block_id === "b");
    l = moveBlock(l, 1, 0, T);
    expect(l.payload.blocks!.map((b) => b.id)).toEqual(["c", "b"]);
    expect(l.payload.items!.map((x) => x.block_id)).toEqual(["c", "b", "b", "b", "b", "b", "b"]);
    expect(l.payload.items!.filter((x) => x.block_id === "b")).toEqual(before);
  });

  it("moveExercise: every round reorders, sets and ladder values kept, renumbered", () => {
    let l = wallRow();
    const [wb, row] = [exId(l, "b", 0), exId(l, "b", 1)];
    l = setLadder(l, "b", wb, [21, 15], T);
    l = addSet(setSetAmount(l, "b", row, 1, 250, T), "b", row, T);
    l = moveExercise(l, "b", 1, 0, T);
    expect(walk(l, "b")).toEqual(["1.Row.1", "1.Row.2", "1.Wall Balls.1", "2.Row.1", "2.Row.2", "2.Wall Balls.1"]);
    expect(l.payload.items!.map((x) => x.segment_index)).toEqual([0, 1, 2, 0, 1, 2]);
    expect(l.payload.items!.filter((x) => x.ex_id === wb).map((x) => x.reps)).toEqual([21, 15]);
    expect(exercisesOf(l, "b").map((e) => e.ex_id)).toEqual([row, wb]);
  });
});

describe("replace and summary", () => {
  it("replace keeps the sets when the unit fits, else clears the amounts", () => {
    let l = wallRow();
    const wb = exId(l, "b", 0);
    l = addSet(setSetAmount(l, "b", wb, 1, 20, T), "b", wb, T);
    const r = replaceExercise(l, "b", wb, { title: "Thrusters", template_id: "THR" }, T);
    expect(r.payload.items!.filter((x) => x.ex_id === wb).map((x) => [x.label, x.template_id, x.reps])).toEqual(Array(4).fill(["Thrusters", "THR", 20]));
    const s = replaceExercise(l, "b", wb, "SkiErg", T);
    expect(s.payload.items!.filter((x) => x.ex_id === wb).map((x) => [x.label, x.station, x.unit, x.reps])).toEqual(Array(4).fill(["SkiErg", "skierg", "distance", null]));
  });

  it("blockSummary: rounds, then the exercises with their amount", () => {
    let l = wallRow();
    l = setSetAmount(setLadder(l, "b", "b:0", [21, 15, 9], T), "b", "b:1", 1, 250, T);
    expect(blockSummary(l, "b")).toBe("3 rounds · Wall Balls 21-15-9, Row 250 m");
    l = updateBlock(l, "b", { type: "emom", interval_seconds: 60 }, T);
    expect(blockSummary(l, "b")).toBe("Every 1:00 · Wall Balls 21-15-9, Row 250 m");
  });
});

describe("review fixes", () => {
  it("NO WEIGHT clears the weight typed: nothing shown, nothing recorded", () => {
    let l = addBlockItem(addBlock(plan(), "b", T), "b", "Wall Balls", T);
    const wb = exId(l, "b", 0);
    l = addSet(setSetLoad(setSetAmount(l, "b", wb, 1, 20, T), "b", wb, 1, 6, T), "b", wb, T);
    l = updateBlockItem(l, "b", wb, { load_unit: "none" }, T);
    expect(l.payload.items!.map((x) => [x.weight_kg, x.ph.weight_kg])).toEqual([[null, null], [null, null]]);
    expect(itemPlanTarget(l.payload.items![0])).not.toContain("kg");
  });

  it("the Today card lists an exercise once, whatever its sets", () => {
    let l = addBlockItem(addBlockItem(addBlock(plan(), "b", T), "b", "Wall Balls", T), "b", "Row", T);
    l = addSet(addSet(l, "b", exId(l, "b", 0), T), "b", exId(l, "b", 0), T);
    expect(selfPreview(l).rows.map((r) => r.name)).toEqual(["Wall Balls", "Row"]);
  });

  it("an older session keeps its rest at the end of a block when it gets exercise ids", () => {
    let l = setBlockRounds(addBlockItem(addBlock(plan(), "a", T), "a", "Row", T), "a", 2, T);
    l = addBlockItem(addBlock(updateBlock(l, "a", { rest_seconds: 60 }, T), "c", T), "c", "Burpees", T);
    const old = structuredClone(l);
    for (const x of old.payload.items!) { delete x.ex_id; delete x.set; }
    const last = 1; // A round 2's Row
    expect(restAfter(old, last)).toBe(60);
    const m = withBlocks(old);
    expect(restAfter(m, last)).toBe(60);
    expect(m.payload.blocks!.map((b) => b.rest_after_seconds)).toEqual([60, undefined]);
  });
});

describe("right box options: the third is named after what is recorded live", () => {
  const labels = (l: SessionLog, k: number) => weightOptions(exercisesOf(l, "b")[k].sets[0]).map((o) => `${o.v}:${o.label}`);

  it("reps or distance on the left: WEIGHT KG, WEIGHT LBS, TIME", () => {
    const l = wallRow(); // Wall Balls = reps, Row = distance
    expect(labels(l, 0)).toEqual(["kg:WEIGHT KG", "lbs:WEIGHT LBS", "none:TIME"]);
    expect(labels(l, 1)).toEqual(["kg:WEIGHT KG", "lbs:WEIGHT LBS", "none:TIME"]);
  });

  it("time on the left: the third is DISTANCE, still stored as none", () => {
    let l = wallRow();
    l = updateBlockItem(l, "b", exId(l, "b", 0), { unit: "seconds" }, T);
    expect(labels(l, 0)).toEqual(["kg:WEIGHT KG", "lbs:WEIGHT LBS", "none:DISTANCE"]);
    l = updateBlockItem(l, "b", exId(l, "b", 0), { load_unit: "none" }, T);
    expect(exercisesOf(l, "b")[0].sets[0].load_unit).toBe("none");
    expect(labels(l, 0)[2]).toBe("none:DISTANCE");
  });
});
