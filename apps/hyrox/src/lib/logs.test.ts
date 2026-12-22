import { describe, expect, it } from "vitest";
import { PLAN, log } from "./fixtures";
import { sessionsOn } from "./plan";
import {
  addExercise, addItem, addSet, completeSet, discardLog, dropSetDurations, exerciseBlocks, finishLog, inferSection, isBand,
  isTimed, kgPlaceholder, markMissed, extraRef, newExtraLog, newSelfPlan, repeatRounds, startPlanned, stravaLog, newPlannedLog, patchLog, removeExercise, removeSet, stopItemTimer,
  moveExercise, replaceExercise, toggleItem, undoSet, updateItem, updateSet,
} from "./logs";
import type { LastIndex, SessionLog } from "./types";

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
  it("builds a strength log with warm-ups, sections and placeholders from plan, else last time", () => {
    const l = newPlannedLog(strengthRef(), LAST, T0);
    expect(l).toMatchObject({ id: "log_s_1", planned_session_id: "s_1", kind: "strength", status: "in_progress", source: "app", started_at: T0, updated_at: T0 });
    const [bike, goblet, swing] = l.payload.exercises!;
    expect(bike.section).toBe("warmup");
    expect(goblet.section).toBe("main");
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

describe("sections", () => {
  it("infers warm-up, cool-down and main", () => {
    expect(inferSection({ kind: "mobility", notes: null })).toBe("warmup");
    expect(inferSection({ kind: "hypertrophy", notes: "Warm-up, easy" })).toBe("warmup");
    expect(inferSection({ kind: "cooldown", notes: null })).toBe("cooldown");
    expect(inferSection({ kind: "core", notes: "Cool-down: hips" })).toBe("cooldown");
    expect(inferSection({ kind: "power", notes: "Crisp hips" })).toBe("main");
    expect(inferSection({ kind: "mobility", section: "main" })).toBe("main"); // explicit section from the coach wins
    expect(inferSection({})).toBe("main");
  });

  it("groups exercises in blocks; Warm-up, Workout and Cool-down always shown, even empty", () => {
    const l = newPlannedLog(strengthRef(), LAST, T0);
    const blocks = exerciseBlocks(l);
    expect(blocks.map((b) => [b.section, b.items.map((x) => x.ei)])).toEqual([["warmup", [0]], ["main", [1, 2]], ["cooldown", []]]);
    const x = newExtraLog("2026-11-30", "x_1", T0, "strength");
    expect(exerciseBlocks(x).map((b) => b.section)).toEqual(["warmup", "main", "cooldown"]);
    const hevy = log({ source: "hevy", planned_session_id: null, payload: { exercises: [{ template_id: "A", title: "A", sets: [] }] } });
    expect(exerciseBlocks(hevy)[1]).toMatchObject({ section: "main", items: [{ ei: 0 }] }); // no section → Workout
    expect(exerciseBlocks(hevy)[0]).toMatchObject({ section: "warmup", items: [] });
  });

  it("adds an exercise to the block it sits in", () => {
    const l = addExercise(newPlannedLog(strengthRef(), LAST, T0), "Couch stretch", LAST, T1, "cooldown");
    expect(l.payload.exercises!.at(-1)).toMatchObject({ title: "Couch stretch", section: "cooldown", added: true });
    expect(exerciseBlocks(l).at(-1)!.items.map((x) => x.ei)).toEqual([3]);
  });
});

describe("one control per set", () => {
  it("✓ marks a lifting set done, fills empty kg and reps with the plan, saves no time", () => {
    const { log: l, rest } = completeSet(newPlannedLog(strengthRef(), LAST, T0), 1, 1, T1);
    expect(l.payload.exercises![1].sets[1]).toMatchObject({ duration_seconds: null, done: true, weight_kg: 25, reps: 8 });
    expect(rest).toBe(120);
    expect(l.updated_at).toBe(T1);
  });

  it("a lifting set never saves a time, even when one is passed", () => {
    const { log: l } = completeSet(newPlannedLog(strengthRef(), LAST, T0), 1, 1, T1, 58);
    expect(l.payload.exercises![1].sets[1].duration_seconds).toBeNull();
  });

  it("typed values win over the plan", () => {
    let l = updateSet(newPlannedLog(strengthRef(), LAST, T0), 1, 1, { weight_kg: 27.5 }, T1);
    l = completeSet(l, 1, 1, T1).log;
    expect(l.payload.exercises![1].sets[1]).toMatchObject({ weight_kg: 27.5, reps: 8 });
  });

  it("an exercise planned by duration saves the set time and keeps reps empty", () => {
    const { log: l } = completeSet(newPlannedLog(strengthRef(), LAST, T0), 0, 0, T1, 236);
    expect(l.payload.exercises![0].sets[0]).toMatchObject({ duration_seconds: 236, done: true, reps: null, weight_kg: null });
  });

  it("undo resets the set to not done and keeps what was typed", () => {
    const done = completeSet(updateSet(newPlannedLog(strengthRef(), LAST, T0), 1, 1, { reps: 7 }, T1), 1, 1, T1).log;
    const l = undoSet(done, 1, 1, T1);
    expect(l.payload.exercises![1].sets[1]).toMatchObject({ done: false, duration_seconds: null, reps: 7 });
  });

  it("a band set is done without a weight", () => {
    const l0 = addExercise(newPlannedLog(strengthRef(), LAST, T0), "Overhead Band", BAND_LAST, T1, "warmup");
    const ei = l0.payload.exercises!.length - 1;
    expect(l0.payload.exercises![ei].sets[0].ph).toMatchObject({ weight_kg: 0, reps: 15 });
    const x = completeSet(l0, ei, 0, T1).log.payload.exercises![ei].sets[0];
    expect(x).toMatchObject({ done: true, weight_kg: null, reps: 15, duration_seconds: null });
  });

  it("shows BW for bodyweight work, a dash for timed work", () => {
    const l = newPlannedLog(strengthRef(), {}, T0);
    expect(kgPlaceholder(l.payload.exercises![2].sets[0])).toBe("BW"); // swing: no plan load, no history
    expect(kgPlaceholder(l.payload.exercises![0].sets[0])).toBe("—"); // air bike: timed
    expect(kgPlaceholder(l.payload.exercises![1].sets[1])).toBe(25);
  });

  it("rounds placeholders to 0.5 kg", () => {
    const last: LastIndex = { SWING: { date: "2026-04-04", title: "Kettlebell Swing", sets: [
      { type: "normal", weight_kg: 77.11079460405875, reps: 12, duration_seconds: null, distance_meters: null, done: true }] } };
    const l = newPlannedLog(strengthRef(), last, T0);
    expect(l.payload.exercises![2].sets[0].ph?.weight_kg).toBe(77);
    expect(addExercise(l, "Kettlebell Swing", last, T1).payload.exercises![3].sets[0].ph?.weight_kg).toBe(77);
  });
});

describe("sets and exercises", () => {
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
    expect(l.payload.exercises![2]).toMatchObject({ template_id: "GOBLET", title: "Goblet Squat", added: true, section: "main" });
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

  it("an extra HYROX session starts empty and takes added stations", () => {
    let l = newExtraLog("2026-11-30", "x_h", T0, "hyrox");
    expect(l).toMatchObject({ kind: "hyrox", title: "Extra HYROX session", payload: { items: [] } });
    l = addItem(l, "Wall balls", T1);
    l = addItem(l, "Run", T1);
    expect(l.payload.items!.map((x) => [x.label, x.segment_type, x.station, x.round, x.segment_index])).toEqual([
      ["Wall balls", "station", "wall_balls", 1, 0], ["Run", "run", null, 1, 1]]);
  });
});

describe("whole log", () => {
  it("extra, missed, patch, finish with workout duration, discard", () => {
    const x = newExtraLog("2026-11-30", "x_abc", T0);
    expect(x).toMatchObject({ id: "x_abc", planned_session_id: null, kind: "strength", title: "Extra session", payload: { exercises: [] } });
    const m = markMissed(strengthRef(), null, "Sick", T1);
    expect(m).toMatchObject({ id: "log_s_1", status: "missed", flag_for_coach: true, notes: "Sick", started_at: null, ended_at: T1, payload: {} });
    const existing = log({ id: "log_s_1", planned_session_id: "s_1", status: "in_progress", payload: { exercises: [] } });
    expect(markMissed(strengthRef(), existing, "", T1).payload).toEqual({});
    const p = patchLog(x, { rpe: 7, notes: "ok" }, T1);
    expect(p).toMatchObject({ rpe: 7, notes: "ok", updated_at: T1 });
    const f = finishLog(p, T1);
    expect(f).toMatchObject({ status: "done", ended_at: T1, payload: { duration_seconds: 300 } });
    expect(finishLog({ ...f, ended_at: T0 }, T1).ended_at).toBe(T0); // "Save changes" keeps the end time
    expect(finishLog(newPlannedLog(runRef(), {}, T0), T1).payload.duration_seconds).toBeNull(); // run time is typed, not timed
    expect(discardLog(f, T1)).toMatchObject({ deleted: true, updated_at: T1 });
  });
});

const BAND_LAST: LastIndex = {
  OHB: { date: "2026-11-04", title: "Overhead Band", sets: [
    { type: "normal", weight_kg: 0, reps: 15, duration_seconds: null, distance_meters: null, done: true }] },
};

describe("timed and band exercises", () => {
  const ex = (over: object) => ({ template_id: null, title: "X", target: null, sets: [], ...over });
  const set = (ph: object) => ({ type: "normal", weight_kg: null, reps: null, duration_seconds: null, distance_meters: null, done: false, ph: { weight_kg: null, reps: null, duration_seconds: null, ...ph } });

  it("timed = planned by duration (plan or set placeholder)", () => {
    const l = newPlannedLog(strengthRef(), LAST, T0);
    expect(isTimed(l.payload.exercises![0])).toBe(true); // air bike 4:00
    expect(isTimed(l.payload.exercises![1])).toBe(false);
    expect(isTimed(ex({ sets: [set({ duration_seconds: 60 })] }))).toBe(true);
    expect(isTimed(ex({ sets: [set({ weight_kg: 20 })] }))).toBe(false);
  });

  it("band = 'band' in the name or a planned load of 0; bodyweight lifts are not band work", () => {
    for (const t of ["Overhead Band", "Band pull aparts", "Band rotator cuff", "Banded Rotator Cuff", "Band Pullaparts"])
      expect(isBand(ex({ title: t }))).toBe(true);
    expect(isBand(ex({ title: "Face pull", target: { title: "Face pull", load_kg: 0 } }))).toBe(true);
    for (const t of ["Chest Dip", "Pull Up", "Nordic Hamstrings Curls", "Bent Over Row (Barbell)", "Hanging Leg Raise"])
      expect(isBand(ex({ title: t, target: { title: t, load_kg: null } }))).toBe(false);
  });
});

describe("save rule: no per-set time on lifting sets", () => {
  /** A log saved by the old set timer: every done set has a time. */
  const oldLog = (): SessionLog => {
    let l = newPlannedLog(strengthRef(), LAST, T0);
    l.payload.exercises!.forEach((e, ei) => e.sets.forEach((_, si) => { l = completeSet(l, ei, si, T1, 50).log; }));
    l.payload.exercises!.forEach((e) => e.sets.forEach((x) => { x.duration_seconds = 42; }));
    return { ...l, status: "done", ended_at: T1, payload: { ...l.payload, duration_seconds: 2782 } };
  };

  it("drops set times on exercises not planned by duration, keeps timed ones and the session duration", () => {
    const { log: l, dropped } = dropSetDurations(oldLog());
    const [bike, goblet, swing] = l.payload.exercises!;
    expect(bike.sets.map((x) => x.duration_seconds)).toEqual([42]);
    expect([...goblet.sets, ...swing.sets].every((x) => x.duration_seconds === null)).toBe(true);
    expect(l.payload.duration_seconds).toBe(2782);
    expect(dropped).toEqual([
      { exercise: "Goblet Squat", set: 1, seconds: 42 }, { exercise: "Goblet Squat", set: 2, seconds: 42 },
      { exercise: "Goblet Squat", set: 3, seconds: 42 }, { exercise: "Kettlebell Swing", set: 1, seconds: 42 },
      { exercise: "Kettlebell Swing", set: 2, seconds: 42 },
    ]);
  });

  it("leaves a clean log, a HYROX log and a run log untouched", () => {
    const clean = dropSetDurations(oldLog()).log;
    expect(dropSetDurations(clean)).toEqual({ log: clean, dropped: [] });
    const h = stopItemTimer(newPlannedLog(hyroxRef(), {}, T0), 0, 75, T1).log;
    expect(dropSetDurations(h)).toEqual({ log: h, dropped: [] });
    const r = newPlannedLog(runRef(), {}, T0);
    expect(dropSetDurations(r).dropped).toEqual([]);
  });

  it("finishing a strength log saves no set time on lifting sets", () => {
    const l = finishLog({ ...oldLog(), status: "in_progress", ended_at: null }, T1);
    expect(l.payload.exercises![1].sets.every((x) => x.duration_seconds === null)).toBe(true);
    expect(l.payload.exercises![0].sets[0].duration_seconds).toBe(42);
  });
});

describe("replace an exercise (athlete note 2026-12-04 #1)", () => {
  const titles = (l: SessionLog) => l.payload.exercises!.map((e) => e.title);

  it("no set done: the new exercise takes its place, same sets and planned reps, kg from its own history", () => {
    const l0 = newPlannedLog(strengthRef(), LAST, T0);
    const l = replaceExercise(l0, 1, "kettlebell swing", LAST, T1);
    expect(titles(l)).toEqual(["Air Bike", "Kettlebell Swing", "Kettlebell Swing"]);
    const e = l.payload.exercises![1];
    expect(e).toMatchObject({ template_id: "SWING", section: "main", replaces: { template_id: "GOBLET", title: "Goblet Squat" } });
    expect(e.added).toBeUndefined();
    expect(e.sets.map((s) => s.type)).toEqual(["warmup", "normal", "normal"]);
    expect(e.sets.map((s) => s.ph)).toEqual([
      { weight_kg: 12, reps: 8, duration_seconds: null },
      { weight_kg: 20, reps: 8, duration_seconds: null },
      { weight_kg: 20, reps: 8, duration_seconds: null },
    ]);
    expect(e.sets.every((s) => !s.done && s.weight_kg == null && s.reps == null)).toBe(true);
    // The plan's rep range / RIR / rest stay; its load and exercise note do not.
    expect(e.target).toMatchObject({ rep_range: [6, 8], target_rir: 1, rest_seconds: 120, load_kg: null, notes: null,
      title: "Kettlebell Swing", exercise_template_id: "SWING" });
    expect(l.updated_at).toBe(T1);
  });

  it("no history: bodyweight placeholder, the typed name kept", () => {
    const l = replaceExercise(newPlannedLog(strengthRef(), LAST, T0), 2, "  Push-up ", LAST, T1);
    const e = l.payload.exercises![2];
    expect(e).toMatchObject({ template_id: null, title: "Push-up", replaces: { template_id: "SWING", title: "Kettlebell Swing" } });
    expect(e.sets.map((s) => s.ph?.weight_kg)).toEqual([null, null]);
  });

  it("some sets done: they stay with the old exercise, the new one goes right below for the rest", () => {
    let l = newPlannedLog(strengthRef(), LAST, T0);
    l = completeSet(l, 1, 0, T1, null).log;
    l = completeSet(l, 1, 1, T1, null).log;
    l = replaceExercise(l, 1, "Kettlebell Swing", LAST, T1);
    expect(titles(l)).toEqual(["Air Bike", "Goblet Squat", "Kettlebell Swing", "Kettlebell Swing"]);
    expect(l.payload.exercises![1].sets.map((s) => s.done)).toEqual([true, true]);
    expect(l.payload.exercises![2].sets.map((s) => s.type)).toEqual(["normal"]);
    expect(l.payload.exercises![2].replaces).toEqual({ template_id: "GOBLET", title: "Goblet Squat" });
  });

  it("replacing a replacement still names the planned exercise; an added one stays added", () => {
    let l = replaceExercise(newPlannedLog(strengthRef(), LAST, T0), 1, "Push-up", LAST, T1);
    l = replaceExercise(l, 1, "Dip", LAST, T1);
    expect(l.payload.exercises![1].replaces).toEqual({ template_id: "GOBLET", title: "Goblet Squat" });
    l = addExercise(l, "Plank", LAST, T1, "cooldown");
    l = replaceExercise(l, 3, "Dead bug", LAST, T1);
    expect(l.payload.exercises![3]).toMatchObject({ title: "Dead bug", added: true, section: "cooldown" });
    expect(l.payload.exercises![3].replaces).toBeUndefined();
  });

  it("every set done or an empty name: nothing changes", () => {
    let l = newPlannedLog(strengthRef(), LAST, T0);
    l = completeSet(l, 0, 0, T1, 240).log;
    expect(replaceExercise(l, 0, "Row erg", LAST, T1)).toBe(l);
    expect(replaceExercise(l, 1, "   ", LAST, T1)).toBe(l);
  });
});

describe("move an exercise (athlete note 2026-12-04 #2)", () => {
  const order = (l: SessionLog) => l.payload.exercises!.map((e) => `${e.section}:${e.title}`);

  it("moves inside a section", () => {
    const l = moveExercise(newPlannedLog(strengthRef(), LAST, T0), 2, "main", 0, T1);
    expect(order(l)).toEqual(["warmup:Air Bike", "main:Kettlebell Swing", "main:Goblet Squat"]);
    expect(l.updated_at).toBe(T1);
  });

  it("moves to another section, including an empty one, and keeps the list in section order", () => {
    const l0 = newPlannedLog(strengthRef(), LAST, T0);
    const l1 = moveExercise(l0, 0, "cooldown", 0, T1);
    expect(order(l1)).toEqual(["main:Goblet Squat", "main:Kettlebell Swing", "cooldown:Air Bike"]);
    const l2 = moveExercise(l1, 1, "warmup", 0, T1);
    expect(order(l2)).toEqual(["warmup:Kettlebell Swing", "main:Goblet Squat", "cooldown:Air Bike"]);
    const l3 = moveExercise(l2, 1, "main", 5, T1); // past the end = last of the section
    expect(order(l3)).toEqual(order(l2).map((x) => x));
  });

  it("the same place is no change (same object, no new updated_at)", () => {
    const l = newPlannedLog(strengthRef(), LAST, T0);
    expect(moveExercise(l, 1, "main", 0, T1)).toBe(l);
    expect(moveExercise(l, 2, "main", 1, T1)).toBe(l);
  });

  it("a set's data travels with its exercise", () => {
    let l = newPlannedLog(strengthRef(), LAST, T0);
    l = updateSet(l, 1, 1, { weight_kg: 27.5 }, T1);
    l = moveExercise(l, 1, "cooldown", 0, T1);
    expect(l.payload.exercises![2]).toMatchObject({ title: "Goblet Squat", section: "cooldown" });
    expect(l.payload.exercises![2].sets[1].weight_kg).toBe(27.5);
  });
});

describe("add / replace with a picked exercise", () => {
  it("an empty or blank name adds nothing", () => {
    const base = newPlannedLog(strengthRef(), LAST, T0);
    expect(addExercise(base, "  ", LAST, T1)).toBe(base);
    expect(addExercise(base, { title: " ", template_id: "x" }, LAST, T1)).toBe(base);
  });

  it("addExercise takes the picked id and name; kg from that id's history", () => {
    const last = { ...LAST, "b_devil-press": { date: "2026-12-01", title: "devil press", sets: [{ type: "normal" as const, weight_kg: 17.5, reps: 8, duration_seconds: null, distance_meters: null, done: true }] } };
    const l = addExercise(newPlannedLog(strengthRef(), LAST, T0), { title: "Devil Press", template_id: "b_devil-press" }, last, T1);
    const e = l.payload.exercises!.at(-1)!;
    expect([e.template_id, e.title, e.sets[0].ph?.weight_kg, e.sets[0].ph?.reps]).toEqual(["b_devil-press", "Devil Press", 17.5, 8]);
  });

  it("a custom pick keeps a null id", () => {
    const l = addExercise(newPlannedLog(strengthRef(), LAST, T0), { title: "Couch stretch", template_id: null }, LAST, T1, "cooldown");
    expect(l.payload.exercises!.at(-1)!.template_id).toBeNull();
  });

  it("replaceExercise takes the picked id and name", () => {
    const base = newPlannedLog(strengthRef(), LAST, T0);
    const l = replaceExercise(base, 0, { title: "Goblet Squats", template_id: "H1" }, LAST, T1);
    const nu = l.payload.exercises![0];
    expect([nu.template_id, nu.title]).toEqual(["H1", "Goblet Squats"]);
  });
});

describe("extra run", () => {
  it("extraRef gives an unplanned ref whose log id is its id", () => {
    expect(extraRef("2026-12-01", "x_r", "run")).toEqual({
      id: "x_r", date: "2026-12-01", kind: "run", title: "Extra run", time: null, planned: null, logId: "x_r" });
    expect(extraRef("2026-12-01", "x_s", "strength").title).toBe("Extra session");
    expect(extraRef("2026-12-01", "x_h", "hyrox").title).toBe("Extra HYROX session");
  });

  it("newExtraLog('run') is an empty, unplanned run log", () => {
    expect(newExtraLog("2026-12-01", "x_r", T0, "run")).toMatchObject({
      id: "x_r", planned_session_id: null, kind: "run", title: "Extra run", source: "app", status: "in_progress",
      payload: { distance_km: null, duration_seconds: null } });
  });

  it("a Strava run attached to an extra run stays unplanned and takes the run's day", () => {
    const run = { id: "16230001", name: "Morning Run", start: "2026-11-30T12:10:00Z", local: "2026-11-30T07:10:00",
      distance_km: 3.62, moving_s: 1395, elapsed_s: 1420, pace_s_per_km: 385, avg_hr: 139, max_hr: 151,
      attached_log_id: null, laps: [], splits: [] };
    const l = stravaLog(extraRef("2026-12-01", "x_r", "run"), run, null, T1);
    expect(l).toMatchObject({ id: "x_r", planned_session_id: null, kind: "run", date: "2026-11-30", status: "done", source: "strava" });
  });
});

describe("plan ahead", () => {
  it("newSelfPlan: planned, not started, on its day, named", () => {
    const l = newSelfPlan("2026-12-03", "x_p", T0, "strength", " Push ");
    expect(l).toMatchObject({ id: "x_p", date: "2026-12-03", status: "planned", started_at: null, planned_session_id: null,
      kind: "strength", title: "Push", payload: { exercises: [] } });
    expect(newSelfPlan("2026-12-03", "x_h", T0, "hyrox", " ").title).toBe("Extra HYROX session");
  });

  it("startPlanned: targets become placeholders, values cleared, in progress today", () => {
    let l = addExercise(newSelfPlan("2026-12-03", "x_p", T0, "strength", "Push"), "Goblet Squat", LAST, T0);
    l = updateSet(l, 0, 0, { weight_kg: 24, reps: 10 }, T0);
    const s = startPlanned(l, T1, "2026-12-01");
    expect(s).toMatchObject({ status: "in_progress", started_at: T1, ended_at: null, date: "2026-12-01" });
    expect(s.payload.exercises![0].sets[0]).toMatchObject({ weight_kg: null, reps: null, done: false, ph: { weight_kg: 24, reps: 10 } });
    // a set with nothing typed keeps its placeholder from history
    expect(s.payload.exercises![0].sets[1].ph).toEqual(l.payload.exercises![0].sets[1].ph);
    // only a planned log starts this way
    expect(startPlanned(s, T1, "2026-12-02")).toBe(s);
  });

  it("startPlanned on a HYROX plan: kg / metres / reps targets become placeholders", () => {
    let l = addItem(newSelfPlan("2026-12-03", "x_h", T0, "hyrox", ""), "Wall balls", T0);
    l = updateItem(l, 0, { weight_kg: 6, reps: 100 }, T0);
    const it = startPlanned(l, T1, "2026-12-03").payload.items![0];
    expect(it).toMatchObject({ weight_kg: null, reps: null, done: false, duration_seconds: null, ph: { weight_kg: 6, reps: 100, distance_meters: null } });
  });

  it("repeatRounds copies round 1 into rounds 2..n and back down", () => {
    let l = addItem(addItem(newSelfPlan("2026-12-03", "x_h", T0, "hyrox", ""), "Run", T0), "Wall balls", T0);
    l = updateItem(l, 1, { reps: 50 }, T0);
    l = repeatRounds(l, 3, T1);
    expect(l.payload.items!.map((x) => [x.round, x.label, x.segment_index, x.reps])).toEqual([
      [1, "Run", 0, null], [1, "Wall balls", 1, 50], [2, "Run", 2, null], [2, "Wall balls", 3, 50], [3, "Run", 4, null], [3, "Wall balls", 5, 50]]);
    expect(repeatRounds(l, 1, T1).payload.items!.map((x) => x.round)).toEqual([1, 1]);
    expect(repeatRounds(l, 99, T1).payload.items!.filter((x) => x.label === "Run")).toHaveLength(10);
    // a station added to round 1 later is copied too
    const more = repeatRounds(addItem(repeatRounds(l, 2, T1), "SkiErg", T1), 2, T1);
    expect(more.payload.items!.map((x) => `${x.round}:${x.label}`)).toEqual(["1:Run", "1:Wall balls", "1:SkiErg", "2:Run", "2:Wall balls", "2:SkiErg"]);
  });
});

describe("plan ahead: rounds", () => {
  it("repeatRounds keeps the targets of round 1 only (later rounds are copies)", () => {
    let l = repeatRounds(addItem(newSelfPlan("2026-12-03", "x_h", T0, "hyrox", ""), "Wall balls", T0), 2, T0);
    l = updateItem(l, 0, { reps: 100 }, T0);
    expect(repeatRounds(l, 2, T1).payload.items!.map((x) => x.reps)).toEqual([100, 100]);
  });
});
