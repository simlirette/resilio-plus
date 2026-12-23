import { describe, expect, it } from "vitest";
import { PLAN } from "./fixtures";
import {
  addBlock, addBlockItem, amountLine, hasLoad, itemLine, itemUnit2, loadOf, parseAmount, setLoad, amountsText, blockMinutes, blocksOf, itemUnit, removeBlock, removeBlockItem, restAfter, setAmounts, setBlockRounds,
  skipBlock, updateBlock, updateBlockItem, withBlocks,
} from "./blocks";
import { resultsFromLog } from "../../supabase/functions/_shared/watch";
import { newPlannedLog, newSelfPlan, startPlanned } from "./logs";
import { sessionsOn } from "./plan";

const T = "2026-12-01T08:00:00.000Z";
const coachHyrox = () => newPlannedLog(sessionsOn(PLAN, {}, "2026-12-02")[0], {}, T);
const plan = () => newSelfPlan("2026-12-03", "x_h", T, "hyrox", "Engine");
const labels = (l: ReturnType<typeof plan>) => (l.payload.items ?? []).map((x) => `${x.block_id}:${x.round}:${x.label}`);

describe("blocksOf: old payloads are derived", () => {
  it("a coach HYROX session: warm-up, main with its rounds, cool-down", () => {
    const l = coachHyrox();
    const b = blocksOf(l);
    expect(b.map((v) => [v.block.id, v.block.section, v.block.rounds, v.derived])).toEqual(
      b.map((v) => [v.block.id, v.block.section, v.block.rounds, true]));
    const main = b.find((v) => v.block.id === "main")!;
    expect(main.block.rounds).toBe(Math.max(...(l.payload.items ?? []).filter((x) => !x.section).map((x) => x.round)));
    expect(main.items.every(({ x }) => !x.section)).toBe(true);
    expect(b.reduce((a, v) => a + v.items.length, 0)).toBe(l.payload.items!.length);
  });

  it("an empty own session has no block; withBlocks materialises and is idempotent", () => {
    expect(blocksOf(plan())).toEqual([]);
    const m = withBlocks(coachHyrox());
    expect(m.payload.blocks!.map((x) => x.id)).toEqual(blocksOf(coachHyrox()).map((v) => v.block.id));
    expect(m.payload.items!.every((x) => !!x.block_id)).toBe(true);
    expect(withBlocks(m)).toEqual(m);
    expect(blocksOf(m).every((v) => !v.derived)).toBe(true);
  });
});

describe("building blocks", () => {
  it("a new block is called Workout and goes last", () => {
    let l = addBlock(plan(), "b1", T);
    l = addBlock(l, "b2", T);
    expect(l.payload.blocks!.map((b) => [b.id, b.name, b.optional, b.rounds, b.rest_seconds])).toEqual([
      ["b1", "Workout", false, 1, 0], ["b2", "Workout", false, 1, 0]]);
  });

  it("exercises are added to every round; rounds copy round 1 and drop extra rounds", () => {
    let l = addBlock(plan(), "b1", T);
    l = addBlockItem(l, "b1", "Row", T);
    l = addBlockItem(l, "b1", { title: "Bench Press (Barbell)", template_id: "BENCH" }, T);
    l = setBlockRounds(l, "b1", 3, T);
    expect(labels(l)).toEqual(["b1:1:Row", "b1:1:Bench Press (Barbell)", "b1:2:Row", "b1:2:Bench Press (Barbell)", "b1:3:Row", "b1:3:Bench Press (Barbell)"]);
    const [row, bench] = l.payload.items!;
    expect([row.segment_type, row.station, itemUnit(row)]).toEqual(["station", "rowing", "distance"]);
    expect([bench.segment_type, bench.template_id, itemUnit(bench)]).toEqual(["exercise", "BENCH", "reps"]);
    expect(l.payload.blocks![0].rounds).toBe(3);
    l = addBlockItem(l, "b1", "Wall Balls", T); // added to all 3 rounds
    expect(l.payload.items!.filter((x) => x.label === "Wall Balls").map((x) => x.round)).toEqual([1, 2, 3]);
    expect(setBlockRounds(l, "b1", 1, T).payload.items!.map((x) => x.round)).toEqual([1, 1, 1]);
    expect(setBlockRounds(l, "b1", 99, T).payload.blocks![0].rounds).toBe(20);
    expect(removeBlockItem(l, "b1", 0, T).payload.items!.some((x) => x.label === "Row")).toBe(false);
    expect(removeBlock(l, "b1", T).payload).toMatchObject({ blocks: [], items: [] });
  });

  it("amounts: one value for all rounds or one per round (the last repeats); kg; unit and note on every round", () => {
    let l = setBlockRounds(addBlockItem(addBlock(plan(), "b1", T), "b1", "Wall Balls", T), "b1", 4, T);
    l = setAmounts(l, "b1", 0, [21, 15, 9], T);
    expect(l.payload.items!.map((x) => x.reps)).toEqual([21, 15, 9, 9]);
    expect(amountsText(l, "b1", 0)).toBe("21,15,9,9");
    l = setAmounts(l, "b1", 0, [20], T);
    expect(amountsText(l, "b1", 0)).toBe("20");
    // more amounts than rounds: the block gets those rounds; added rounds copy the last round
    let g = setAmounts(addBlockItem(addBlock(plan(), "g", T), "g", "Wall Balls", T), "g", 0, [21, 15, 9], T);
    expect([g.payload.blocks![0].rounds, amountsText(g, "g", 0)]).toEqual([3, "21,15,9"]);
    g = setBlockRounds(g, "g", 4, T);
    expect(amountsText(g, "g", 0)).toBe("21,15,9,9");
    l = setLoad(l, "b1", 0, 6, T);
    l = updateBlockItem(l, "b1", 0, { unit: "seconds", target_text: "Pro weight", each_side: true }, T);
    l = setAmounts(l, "b1", 0, [40], T);
    expect(l.payload.items!.map((x) => [x.weight_kg, x.unit, x.target_text, x.each_side, x.duration_seconds])).toEqual(
      Array(4).fill([6, "seconds", "Pro weight", true, 40]));
  });

  it("block settings; rest after an item: its own, or the block's at the end of a round, none at the very end", () => {
    let l = addBlock(plan(), "b1", T);
    l = updateBlock(l, "b1", { name: "Strength Circuit", rest_seconds: 120, type: "emom", interval_seconds: 60 }, T);
    l = addBlockItem(addBlockItem(l, "b1", "Bench Press", T), "b1", "Pike Push Ups", T);
    l = updateBlockItem(l, "b1", 0, { rest_seconds: 60 }, T);
    l = setBlockRounds(l, "b1", 2, T);
    expect(l.payload.blocks![0]).toMatchObject({ name: "Strength Circuit", rest_seconds: 120, type: "emom", interval_seconds: 60 });
    expect([0, 1, 2, 3].map((i) => restAfter(l, i))).toEqual([60, 120, 60, 0]);
  });

  it("START: amounts typed while planning become placeholders, also time; a max cap stays", () => {
    let l = addBlockItem(addBlockItem(addBlock(plan(), "b1", T), "b1", "Air Squats", T), "b1", "Burpees", T);
    l = updateBlockItem(l, "b1", 0, { unit: "seconds" }, T);
    l = setAmounts(l, "b1", 0, [20], T);
    l = updateBlockItem(l, "b1", 1, { unit: "max", max_of: "reps", cap_seconds: 60 }, T);
    const s = startPlanned(l, T, "2026-12-03");
    expect(s.payload.items!.map((x) => [x.duration_seconds, x.ph.duration_seconds, x.cap_seconds ?? null])).toEqual([
      [null, 20, null], [null, null, 60]]);
    expect(s.payload.blocks).toEqual(l.payload.blocks);
  });
});

describe("live", () => {
  it("skipBlock: an optional block's items are marked done without a time", () => {
    let l = addBlockItem(addBlock(plan(), "w", T), "w", "Air Squats", T);
    l = addBlockItem(addBlock(l, "m", T), "m", "Wall Balls", T);
    l = skipBlock(l, "w", T);
    expect(l.payload.items!.map((x) => [x.label, x.done, x.duration_seconds])).toEqual([["Air Squats", true, null], ["Wall Balls", false, null]]);
  });

  it("the station board / watch read stations and runs only, never other exercises", () => {
    let l = addBlockItem(addBlockItem(addBlock(plan(), "m", T), "m", "Bench Press", T), "m", "SkiErg", T);
    l = { ...l, status: "done", payload: { ...l.payload, items: l.payload.items!.map((x) => ({ ...x, done: true, duration_seconds: 60 })) } };
    expect(resultsFromLog(l as never).map((r) => r.station)).toEqual(["skierg"]);
  });
});

describe("review fixes", () => {
  it("a coach station planned in reps stays reps; an own farmers carry is metres", () => {
    const base = addBlockItem(addBlock(plan(), "m", T), "m", "Farmers Carry", T).payload.items![0];
    expect(itemUnit(base)).toBe("distance");
    const coach = { ...base, unit: undefined, ph: { ...base.ph, reps: 20, distance_meters: null } };
    expect(itemUnit(coach)).toBe("reps");
    expect(itemUnit(coach, true)).toBe("distance");
  });

  it("live add: only rounds not done yet get the new exercise", () => {
    let l = setBlockRounds(addBlockItem(addBlock(plan(), "m", T), "m", "Row", T), "m", 3, T);
    l = { ...l, payload: { ...l.payload, items: l.payload.items!.map((x, i) => ({ ...x, done: i < 2 })) } };
    const a = addBlockItem(l, "m", "Wall Balls", T, { live: true });
    expect(a.payload.items!.map((x) => `${x.round}:${x.label}:${x.done}`)).toEqual(
      ["1:Row:true", "2:Row:true", "3:Row:false", "3:Wall Balls:false"]);
    const allDone = { ...l, payload: { ...l.payload, items: l.payload.items!.map((x) => ({ ...x, done: true })) } };
    expect(addBlockItem(allDone, "m", "Wall Balls", T, { live: true }).payload.items!.filter((x) => x.label === "Wall Balls").map((x) => x.round)).toEqual([3]);
  });

  it("switching the unit clears the other amounts (no phantom reps on a timed item)", () => {
    let l = setAmounts(addBlockItem(addBlock(plan(), "m", T), "m", "Wall Balls", T), "m", 0, [20], T);
    l = updateBlockItem(l, "m", 0, { unit: "seconds" }, T);
    const x = l.payload.items![0];
    expect([x.unit, x.reps, x.ph.reps, x.duration_seconds]).toEqual(["seconds", null, null, null]);
  });

  it("an item without a block (older app) joins the last main block instead of being lost", () => {
    let l = addBlockItem(addBlock(plan(), "m", T), "m", "Row", T);
    const stray = { ...l.payload.items![0], block_id: undefined, label: "Stray" };
    l = { ...l, payload: { ...l.payload, items: [...l.payload.items!, stray] } };
    expect(blocksOf(l)[0].items.map(({ x }) => x.label)).toEqual(["Row", "Stray"]);
    expect(addBlockItem(l, "m", "Ski", T).payload.items!.map((x) => x.label)).toContain("Stray");
  });
});

describe("lean display", () => {
  it("amountLine: ENDUR style", () => {
    let l = setBlockRounds(addBlockItem(addBlock(plan(), "b", T), "b", "Wall Balls", T), "b", 3, T);
    l = setLoad(setAmounts(l, "b", 0, [21, 15, 9], T), "b", 0, 6, T);
    l = updateBlockItem(l, "b", 0, { target_text: "Pro weight" }, T);
    expect(amountLine(l, "b", 0)).toBe("21, 15, 9 reps · 6 kg · Pro weight");
    l = addBlockItem(l, "b", "Easy Run", T);
    l = updateBlockItem(l, "b", 1, { unit: "seconds" }, T);
    l = setAmounts(l, "b", 1, [300], T);
    expect(amountLine(l, "b", 1)).toBe("5 min");
    l = setAmounts(l, "b", 1, [90], T);
    expect(amountLine(l, "b", 1)).toBe("90 s");
    l = updateBlockItem(l, "b", 1, { unit: "max" }, T);
    expect(amountLine(l, "b", 1)).toBe("max reps");
  });

  it("blockMinutes: timed blocks, EMOM, AMRAP; null when a part has no time", () => {
    let l = setBlockRounds(addBlockItem(addBlockItem(addBlock(plan(), "b", T), "b", "Tempo Bike", T), "b", "Easy Bike", T), "b", 10, T);
    l = updateBlockItem(updateBlockItem(l, "b", 0, { unit: "seconds" }, T), "b", 1, { unit: "seconds" }, T);
    l = setAmounts(setAmounts(l, "b", 0, [90], T), "b", 1, [30], T);
    expect(blockMinutes(l, "b")).toBe(20);
    l = updateBlock(l, "b", { rest_seconds: 60 }, T);
    expect(blockMinutes(l, "b")).toBe(29);
    expect(blockMinutes(updateBlock(l, "b", { type: "amrap", cap_seconds: 600 }, T), "b")).toBe(10);
    expect(blockMinutes(updateBlock(l, "b", { type: "emom", interval_seconds: 60 }, T), "b")).toBe(10);
    expect(blockMinutes(addBlockItem(l, "b", "Bench Press", T), "b")).toBeNull();
    const short = setAmounts(updateBlockItem(addBlockItem(addBlock(plan(), "s", T), "s", "Air Squats", T), "s", 0, { unit: "seconds" }, T), "s", 0, [20], T);
    expect(blockMinutes(short, "s")).toBe(1);
  });
});

describe("kg or not", () => {
  it("no kg on runs, ergs, bikes, burpee broad jumps or cardio exercises; kg on strength and loaded stations", () => {
    const item = (name: string) => addBlockItem(addBlock(plan(), "b", T), "b", name, T).payload.items![0];
    expect(["Run", "Row", "SkiErg", "Burpee Broad Jumps", "Tempo Bike", "Easy Bike", "BikeErg", "Assault Bike", "Treadmill"].map((n) => hasLoad(item(n))))
      .toEqual(Array(9).fill(false));
    expect(["Wall Balls", "Sled Push", "Farmers Carry", "Bent Over Row (Barbell)", "Bench Press"].map((n) => hasLoad(item(n))))
      .toEqual(Array(5).fill(true));
    expect(hasLoad(item("Sprint Intervals"), "cardio")).toBe(false);
    expect(hasLoad({ ...item("Row"), weight_kg: 10 })).toBe(true); // a weight was typed: keep the box
  });
});

describe("max", () => {
  const one = (name: string) => addBlockItem(addBlock(plan(), "b", T), "b", name, T);
  it("max of reps, time or distance, with an optional time cap", () => {
    let l = updateBlockItem(one("Burpees"), "b", 0, { unit: "max" }, T);
    expect(amountLine(l, "b", 0)).toBe("max reps");
    l = updateBlockItem(l, "b", 0, { cap_seconds: 60 }, T);
    expect(amountLine(l, "b", 0)).toBe("max reps in 1:00");
    l = updateBlockItem(l, "b", 0, { max_of: "distance", cap_seconds: 120 }, T);
    expect(itemLine(l.payload.items![0])).toBe("max distance in 2:00");
    l = updateBlockItem(l, "b", 0, { max_of: "seconds", cap_seconds: null }, T);
    expect(amountLine(l, "b", 0)).toBe("max time");
    // leaving max drops what belongs to it
    l = updateBlockItem(l, "b", 0, { unit: "reps" }, T);
    expect([l.payload.items![0].max_of, l.payload.items![0].cap_seconds]).toEqual([undefined, undefined]);
  });

  it("a capped max counts its cap in the block time", () => {
    const l = updateBlockItem(one("Burpees"), "b", 0, { unit: "max", cap_seconds: 120 }, T);
    expect(blockMinutes(l, "b")).toBe(2);
    expect(blockMinutes(updateBlockItem(l, "b", 0, { cap_seconds: null }, T), "b")).toBeNull();
  });
});

describe("weight (right box): kg or lbs", () => {
  const one = (name: string) => addBlockItem(addBlock(plan(), "b", T), "b", name, T);
  it("kg by default; lbs is typed and shown in lbs, stored in kg on every round", () => {
    let w = setBlockRounds(setLoad(setAmounts(one("Wall Balls"), "b", 0, [20], T), "b", 0, 6, T), "b", 2, T);
    expect(amountLine(w, "b", 0)).toBe("20 reps · 6 kg");
    w = updateBlockItem(w, "b", 0, { load_unit: "lbs" }, T);
    w = setLoad(w, "b", 0, 20, T);
    expect(w.payload.items!.map((x) => x.weight_kg)).toEqual([9.07, 9.07]);
    expect(loadOf(w.payload.items![0])).toBe(20);
    expect(amountLine(w, "b", 0)).toBe("20 reps · 20 lbs");
    expect(amountLine(setLoad(w, "b", 0, null, T), "b", 0)).toBe("20 reps");
  });
});

describe("second box without a weight (ergs, runs): what is recorded live", () => {
  const one = (name: string) => addBlockItem(addBlock(plan(), "b", T), "b", name, T);
  it("a set distance or reps -> the time (timer); a set time -> the distance; max reps / distance -> the time", () => {
    const r = one("Row");
    expect(itemUnit2(r.payload.items![0])).toBe("seconds");
    expect(itemUnit2(updateBlockItem(r, "b", 0, { unit: "seconds" }, T).payload.items![0])).toBe("distance");
    expect(itemUnit2(updateBlockItem(r, "b", 0, { unit: "reps" }, T).payload.items![0])).toBe("seconds");
    expect(itemUnit2(updateBlockItem(r, "b", 0, { unit: "max", max_of: "distance" }, T).payload.items![0])).toBe("seconds");
    expect(itemUnit2(updateBlockItem(r, "b", 0, { unit: "max", max_of: "seconds" }, T).payload.items![0])).toBe("distance");
  });
});

describe("parseAmount", () => {
  it("reps a number; time m:s, plain seconds or 1m30s; distance metres, 1000m or km", () => {
    expect(["15", "abc", "0"].map((t) => parseAmount("reps", t))).toEqual([15, null, null]);
    expect(["1:30", "90", "1m30s", "1min30", "2min", "45s", "x"].map((t) => parseAmount("seconds", t))).toEqual([90, 90, 90, 90, 120, 45, null]);
    expect(["1000", "1000m", "1000 m", "1.5km", "2k", "m"].map((t) => parseAmount("distance", t))).toEqual([1000, 1000, 1000, 1500, 2000, null]);
  });
});

describe("itemLine (one round, live)", () => {
  it("this round's amount, the weight, the note", () => {
    let l = addBlockItem(addBlock(plan(), "b", T), "b", "Row", T);
    l = setAmounts(l, "b", 0, [1000], T);
    l = updateBlockItem(l, "b", 0, { target_text: '@2k+10"' }, T);
    expect(itemLine(l.payload.items![0])).toBe('1000 m · @2k+10"');
    let w = setBlockRounds(addBlockItem(addBlock(plan(), "w", T), "w", "Wall Balls", T), "w", 3, T);
    w = setLoad(setAmounts(w, "w", 0, [21, 15, 9], T), "w", 0, 6, T);
    expect(w.payload.items!.map(itemLine)).toEqual(["21 reps · 6 kg", "15 reps · 6 kg", "9 reps · 6 kg"]);
  });
});
