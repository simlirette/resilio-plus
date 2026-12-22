// src/lib/bank.test.ts
import { describe, expect, it } from "vitest";
import { exactPick, muscleText, nameIndex, normName, pickerOptions, type BankRow } from "./bank";
import type { LastIndex } from "./types";

const row = (id: string, name: string, extra: Partial<BankRow> = {}): BankRow => ({
  id, name, aliases: [], primary_muscle: null, other_muscles: [], equipment: [], kind: "strength", ...extra,
});
const BANK: BankRow[] = [
  row("H1", "Goblet Squats", { aliases: ["Goblet Squat"], primary_muscle: "quadriceps", other_muscles: ["glutes"], equipment: ["Dumbbells"] }),
  row("H2", "Squat (Barbell)", { primary_muscle: "quadriceps" }),
  row("b_devil-press", "Devil Press", { primary_muscle: "shoulders", other_muscles: ["chest", "triceps"], equipment: ["Dumbbells"] }),
  row("H4", "Run", { aliases: ["Running", "Easy Run"], kind: "cardio" }),
  row("b_forward-bend", "Forward Bend", { kind: "mobility" }),
];
const LAST: LastIndex = {
  H1: { date: "2026-12-10", title: "Goblet Squat", sets: [{ type: "normal", weight_kg: 20, reps: 10, duration_seconds: null, distance_meters: null, done: true }] },
  X9: { date: "2026-12-12", title: "Sled drag (my own)", sets: [{ type: "normal", weight_kg: null, reps: 10, duration_seconds: null, distance_meters: null, done: true }] },
};

describe("normName (same keys as the coach's norm_name)", () => {
  it("ignores case, plurals, hyphens, deadlift spelling", () => {
    expect(normName("Goblet Squats")).toBe(normName("goblet squat"));
    expect(normName("Romanian Dead Lifts")).toBe(normName("Romanian Deadlift"));
    expect(normName("Push-Ups")).toBe(normName("Push Up"));
    expect(normName("Farmer’s Carry")).toBe(normName("Farmer's Carry"));
    expect(normName("Cross Press")).toBe("cross press");
    expect(normName("Overhead Press (Dumbbell)")).toBe("overhead press dumbbell");
  });
});

describe("normName pinned to the coach", () => {
  it("gives the exact strings the Python norm_name gives", () => {
    const ins = ["Goblet Squats", "Romanian Dead Lifts", "Push-Ups", "Farmer’s Carry", "Cross Press", "Overhead Press (Dumbbell)"];
    expect(ins.map(normName)).toEqual(["goblet squat", "romanian deadlift", "push up", "farmer s carry", "cross press", "overhead press dumbbell"]);
  });
});

describe("nameIndex", () => {
  it("maps names and aliases to the id", () => {
    const idx = nameIndex(BANK);
    expect(idx[normName("easy runs")]).toBe("H4");
    expect(idx[normName("Goblet Squat")]).toBe("H1");
  });
});

describe("muscleText", () => {
  it("strength shows main + others, others show the kind", () => {
    expect(muscleText(BANK[2])).toBe("Shoulders · chest, triceps");
    expect(muscleText(BANK[3])).toBe("Cardio");
    expect(muscleText(BANK[4])).toBe("Mobility");
  });
});

describe("pickerOptions", () => {
  it("empty query: done before only, newest first, bank names win", () => {
    const o = pickerOptions("", BANK, LAST);
    expect(o.doneBefore.map((d) => d.title)).toEqual(["Sled drag (my own)", "Goblet Squats"]);
    expect(o.bank).toEqual([]);
    expect(o.custom).toBeNull();
  });

  it("query: done before first, then bank (prefix before contains), no duplicates, custom when no exact match", () => {
    const o = pickerOptions("squat", BANK, LAST);
    expect(o.doneBefore.map((d) => d.template_id)).toEqual(["H1"]);
    expect(o.bank.map((b) => b.id)).toEqual(["H2"]);
    expect(o.custom).toBe("squat");
  });

  it("finds by alias and hides custom on an exact name", () => {
    const o = pickerOptions("running", BANK, LAST);
    expect(o.best).toEqual({ title: "Run", template_id: "H4" });
    expect(o.bank).toEqual([]);
    expect(o.custom).toBeNull();
  });
});

describe("pickerOptions: the match on top", () => {
  const bank = [...BANK, row("ROW", "Row", { kind: "cardio" }), row("BOR", "Bent Over Row (Barbell)")];
  const last: LastIndex = {
    BOR: { date: "2026-12-01", title: "Bent Over Row (Barbell)", sets: [] },
    "b_x": { date: "2026-11-01", title: "Rowing Sprint", sets: [] },
  };
  it("an exact name goes first (even from the bank), then the best matches", () => {
    const o = pickerOptions("row", bank, last);
    expect(o.best).toEqual({ title: "Row", template_id: "ROW" });
    expect(o.bank.map((b) => b.id)).not.toContain("ROW");
    // done before: starts-with before a word inside, whatever the date
    expect(o.doneBefore.map((d) => d.title)).toEqual(["Rowing Sprint", "Bent Over Row (Barbell)"]);
    expect(o.custom).toBeNull();
  });
  it("no exact match: no best", () => {
    expect(pickerOptions("ro", bank, last).best).toBeNull();
  });
});

describe("exactPick", () => {
  it("bank name or alias -> bank id and name; history title -> its id; else custom", () => {
    expect(exactPick("goblet squat", BANK, LAST)).toEqual({ title: "Goblet Squats", template_id: "H1" });
    expect(exactPick("Sled drag (my own)", BANK, LAST)).toEqual({ title: "Sled drag (my own)", template_id: "X9" });
    expect(exactPick("  Couch stretch ", BANK, LAST)).toEqual({ title: "Couch stretch", template_id: null });
  });

  it("names like Object keys are plain custom names", () => {
    expect(exactPick("constructor", BANK, LAST)).toEqual({ title: "constructor", template_id: null });
    expect(nameIndex(BANK)["toString"]).toBeUndefined();
  });

  it("a history title for a bank id gives the bank name", () => {
    const last: LastIndex = { "b_devil-press": { ...LAST.H1, title: "my devil thing" } };
    expect(exactPick("my devil thing", BANK, last)).toEqual({ title: "Devil Press", template_id: "b_devil-press" });
    const o = pickerOptions("my devil thing", BANK, last);
    expect([o.best, o.doneBefore.map((d) => d.title), o.custom]).toEqual([{ title: "Devil Press", template_id: "b_devil-press" }, [], null]);
  });
});
