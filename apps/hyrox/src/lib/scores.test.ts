// Today's scores (docs/design/hyrox-ui/scores/phase-1-today.md): the pure module shared with the coach side.
import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import type { FlatDay, StateRow } from "../../supabase/functions/_shared/wellness";
import {
  FRESH_POINTS, HR_POINTS, HRV_POINTS, SCORES_VERSION, STATION_MUSCLES, areaLabel, freshness, fmtHm, hrPart, hrvPart, hrWord,
  hrvWord, interp, muscleState, musclesLabel, musclesPart, percentile, polarLine, readiness, recovery, recoveryHeadline,
  recoveryScore, recoverySentence, recoverySeries, sleepCaption, sleepHeadline, sleepNights, sleepSentence, usualRange,
  type Lookup, type ScoreBankRow, type ScoreLog,
} from "../../supabase/functions/_shared/scores";

const DAY = "2026-12-10"; // a Thursday
const at6 = (day: string) => { const [y, m, d] = day.split("-").map(Number); return new Date(y, m - 1, d, 6).getTime(); };
const hoursBefore6 = (h: number, day = DAY) => new Date(at6(day) - h * 3600e3).toISOString();
const addDays = (day: string, n: number) => {
  const [y, m, d] = day.split("-").map(Number);
  const t = new Date(Date.UTC(y, m - 1, d + n));
  return t.toISOString().slice(0, 10);
};

const BANK: ScoreBankRow[] = [
  { id: "sq", name: "Squat (Barbell)", primary_muscle: "quadriceps", other_muscles: ["glutes", "hamstrings"], kind: "strength" },
  { id: "bp", name: "Bench Press (Barbell)", primary_muscle: "chest", other_muscles: ["triceps", "shoulders"], kind: "strength" },
  { id: "row", name: "Bent Over Row (Barbell)", primary_muscle: "upper_back", other_muscles: ["biceps"], kind: "strength" },
  { id: "plank", name: "Plank", primary_muscle: "abdominals", other_muscles: ["shoulders"], kind: "strength" },
  { id: "burpee", name: "Burpee", primary_muscle: "full_body", other_muscles: [], kind: "strength" },
  { id: "ski", name: "Ski Erg", primary_muscle: "cardio", other_muscles: [], kind: "cardio" },
  { id: "jj", name: "Jumping Jacks", primary_muscle: "full_body", other_muscles: [], kind: "warmup" },
];
const LOOKUP: Lookup = (id, title) => BANK.find((r) => r.id === id) ?? BANK.find((r) => r.name.toLowerCase() === title.toLowerCase()) ?? null;

const set = (done = true, type = "normal") => ({ type, done });
const lift = (id: string, ended: string | null, exercises: ScoreLog["payload"]["exercises"], extra: Partial<ScoreLog> = {}): ScoreLog =>
  ({ id, date: (ended ?? `${DAY}T12:00:00`).slice(0, 10), kind: "strength", status: "done", deleted: false, ended_at: ended, rpe: null,
    payload: { exercises }, ...extra });
const ex = (template_id: string | null, title: string, sets: { type: string; done: boolean }[], section?: string) =>
  ({ template_id, title, sets, section });
const run = (id: string, ended: string, km: number, extra: Partial<ScoreLog> = {}): ScoreLog =>
  ({ id, date: ended.slice(0, 10), kind: "run", status: "done", deleted: false, ended_at: ended, rpe: null, payload: { distance_km: km }, ...extra });
type It = NonNullable<ScoreLog["payload"]["items"]>[number];
const item = (p: Partial<It>): It => ({ segment_type: "exercise", station: null, label: "", done: true, distance_meters: null, ...p });
const hyrox = (id: string, ended: string, items: It[], blocks: ScoreLog["payload"]["blocks"] = [], extra: Partial<ScoreLog> = {}): ScoreLog =>
  ({ id, date: ended.slice(0, 10), kind: "hyrox", status: "done", deleted: false, ended_at: ended, rpe: null, payload: { items, blocks }, ...extra });

/** 28 nights before DAY with a steady normal, plus last night. */
function nights(last: Record<string, number> | null, prior: Record<string, number> = { hrv: 63, avgSleepingHR: 62, sleepSecs: 26580 }, n = 28): FlatDay[] {
  const out: FlatDay[] = Array.from({ length: n }, (_, i) => ({ day: addDays(DAY, i - n), ...prior }));
  if (last) out.push({ day: DAY, ...last });
  return out;
}

describe("version and tables", () => {
  it("is version 1 with the dashboard's HRV and heart rate points", () => {
    expect(SCORES_VERSION).toBe(1);
    expect(HRV_POINTS).toEqual([[-25, 0], [-10, 34], [0, 67], [10, 100]]);
    expect(HR_POINTS).toEqual([[-3, 100], [0, 67], [3, 34], [8, 0]]);
    expect(FRESH_POINTS).toEqual([[0, 100], [3, 80], [6, 50], [12, 0]]);
  });
  it("station muscles are the coach's (resilio/core/hyrox/station_muscles.json)", () => {
    const json = JSON.parse(readFileSync(new URL("../../../../resilio/core/hyrox/station_muscles.json", import.meta.url), "utf8"));
    expect(STATION_MUSCLES).toEqual(json.stations);
  });
});

describe("interp", () => {
  const pts: [number, number][] = [[0, 0], [10, 100]];
  it("is linear between points", () => expect(interp(2.5, pts)).toBe(25));
  it("clamps at both ends", () => { expect(interp(-5, pts)).toBe(0); expect(interp(50, pts)).toBe(100); });
  it("does not round", () => expect(interp(1 / 3, pts)).toBeCloseTo(3.3333, 3));
  it("works on falling tables", () => expect(interp(1.5, HR_POINTS)).toBeCloseTo(50.5));
});

describe("Recovery parts", () => {
  it("HRV 81, normal 63 → 100", () => expect(hrvPart(81, 63)).toBe(100));
  it("HRV at normal → 67, 10% under → 34, 25% under → 0", () => {
    expect(hrvPart(63, 63)).toBe(67);
    expect(hrvPart(90, 100)).toBe(34);
    expect(hrvPart(75, 100)).toBe(0);
  });
  it("sleeping HR 57, normal 62 → 100; +3 → 34; +8 → 0", () => {
    expect(hrPart(57, 62)).toBe(100);
    expect(hrPart(65, 62)).toBe(34);
    expect(hrPart(70, 62)).toBe(0);
  });
  it("Legs 40, Push 80, Pull 80 → muscles 60, Mostly fresh", () => {
    expect(musclesPart({ legs: 40, push: 80, pull: 80 })).toBe(60);
    expect(musclesLabel(60)).toBe("Mostly fresh");
  });
  it("the three rows above → Recovery 88 (only the final score is rounded)", () => {
    expect(recoveryScore(100, 100, 60)).toBe(88);
    expect(recoveryScore(66.6, 66.6, 66.6)).toBe(67);
  });
  it("words: beyond ±5 % (HRV) or ±2 bpm (heart rate)", () => {
    expect([hrvWord(6), hrvWord(5), hrvWord(-5), hrvWord(-6)]).toEqual(["Above normal", "Normal", "Normal", "Below normal"]);
    expect([hrWord(3), hrWord(2), hrWord(-2), hrWord(-3)]).toEqual(["Above normal", "Normal", "Normal", "Below normal"]);
  });
});

describe("labels", () => {
  it("Recovery headline", () =>
    expect([80, 79, 67, 66, 34, 33].map(recoveryHeadline)).toEqual(
      ["Well recovered", "Recovered", "Recovered", "Partly recovered", "Partly recovered", "Not recovered"]));
  it("Sleep headline", () => expect([80, 79, 60, 59].map(sleepHeadline)).toEqual(["Good night", "OK night", "OK night", "Poor night"]));
  it("area labels", () => expect([70, 69, 40, 39].map(areaLabel)).toEqual(["Fresh", "A bit tired", "A bit tired", "Tired"]));
  it("muscles labels", () =>
    expect([80, 79, 60, 59, 40, 39].map(musclesLabel)).toEqual(["Fresh", "Mostly fresh", "Mostly fresh", "A bit tired", "A bit tired", "Tired"]));
  it("a sentence per headline", () => {
    expect(recoverySentence(88)).toBe("Your body handled the last few days well. A hard session is fine today.");
    for (const s of [70, 50, 20]) expect(recoverySentence(s)).toMatch(/\.$/);
  });
});

describe("muscles", () => {
  it("freshness points", () => expect([0, 3, 6, 12, 20].map(freshness)).toEqual([100, 80, 50, 0, 0]));
  it("10 quad sets, finished 24 h before 06:00 → quads freshness 60", () => {
    const logs = [lift("a", hoursBefore6(24), [ex("sq", "Squat (Barbell)", Array.from({ length: 10 }, () => set()))])];
    const m = muscleState(logs, LOOKUP, DAY);
    expect(m.sets.quads).toBeCloseTo(5);
    expect(m.fresh.quads).toBeCloseTo(60);
    expect(m.sets.glutes).toBeCloseTo(2.5); // other muscles count half
  });
  it("no logs in the last 7 days → 100, all Fresh", () => {
    const m = muscleState([lift("old", hoursBefore6(7 * 24 + 1), [ex("sq", "Squat (Barbell)", [set(), set(), set()])])], LOOKUP, DAY);
    expect(m.part).toBe(100);
    expect([m.legs, m.push, m.pull]).toEqual([100, 100, 100]);
  });
  it("deleted and unfinished logs are ignored", () => {
    const heavy = [ex("sq", "Squat (Barbell)", Array.from({ length: 12 }, () => set()))];
    const logs = [lift("d", hoursBefore6(2), heavy, { deleted: true }), lift("p", hoursBefore6(2), heavy, { status: "in_progress" })];
    expect(muscleState(logs, LOOKUP, DAY).part).toBe(100);
  });
  it("a session logged today does not change today's score (state at 06:00); it counts tomorrow", () => {
    const today = lift("t", new Date(at6(DAY) + 3 * 3600e3).toISOString(), [ex("sq", "Squat (Barbell)", Array.from({ length: 12 }, () => set()))]);
    expect(muscleState([today], LOOKUP, DAY).part).toBe(100);
    expect(muscleState([today], LOOKUP, addDays(DAY, 1)).legs).toBeLessThan(100);
  });
  it("without ended_at the time is noon on the date", () => {
    const l = lift("n", null, [ex("sq", "Squat (Barbell)", Array.from({ length: 12 }, () => set()))], { date: addDays(DAY, -1) });
    // noon the day before = 18 h before 06:00
    expect(muscleState([l], LOOKUP, DAY).sets.quads).toBeCloseTo(12 * 0.5 ** (18 / 24));
  });
  it("warm-up sets, undone sets and warm-up / cool-down exercises never count", () => {
    const l = lift("w", hoursBefore6(0.0001), [
      ex("sq", "Squat (Barbell)", [set(true, "warmup"), set(false), set()]),
      ex("bp", "Bench Press (Barbell)", [set(), set()], "warmup"),
      ex("row", "Bent Over Row (Barbell)", [set()], "cooldown"),
    ]);
    const m = muscleState([l], LOOKUP, DAY);
    expect(m.sets.quads).toBeCloseTo(1);
    expect(m.sets.chest).toBe(0);
    expect(m.sets.back).toBe(0);
  });
  it("fades by half every 24 h", () => {
    const l = lift("f", hoursBefore6(48), [ex("sq", "Squat (Barbell)", Array.from({ length: 8 }, () => set()))]);
    expect(muscleState([l], LOOKUP, DAY).sets.quads).toBeCloseTo(2);
  });
  it("areas take their lowest group; push and pull", () => {
    const l = lift("pp", hoursBefore6(24), [
      ex("bp", "Bench Press (Barbell)", Array.from({ length: 6 }, () => set())),
      ex("row", "Bent Over Row (Barbell)", Array.from({ length: 6 }, () => set())),
    ]);
    const m = muscleState([l], LOOKUP, DAY);
    expect(m.push).toBeCloseTo(80); // chest 3 → 80, triceps / shoulders 1.5 → 90
    expect(m.pull).toBeCloseTo(80); // back 3 → 80, biceps 1.5 → 90
    expect(m.legs).toBe(100);
  });
  it("core is a known muscle but no group; unknown exercises are skipped and counted once by name", () => {
    const l = lift("u", hoursBefore6(2), [
      ex("plank", "Plank", [set(), set()]),
      ex(null, "Mystery move", [set(), set()]),
      ex("burpee", "Burpee", [set()]),
      ex(null, "Mystery move", [set()]),
      ex("ski", "Ski Erg", [set()]),
      ex("jj", "Jumping Jacks", [set()]),
    ]);
    const m = muscleState([l], LOOKUP, DAY);
    expect(m.notCounted).toEqual(["Mystery move", "Burpee"]);
    expect(m.sets.shoulders).toBeGreaterThan(0); // plank's other muscle
  });
  it("finds a bank row by name when there is no id", () => {
    const l = lift("nm", hoursBefore6(24), [ex(null, "squat (barbell)", [set(), set()])]);
    expect(muscleState([l], LOOKUP, DAY).sets.quads).toBeCloseTo(1);
  });
  it("runs: km × 0.5 on each leg group, × 0.75 when hard (RPE 7+ or felt hard)", () => {
    const easy = muscleState([run("r", hoursBefore6(24), 10)], LOOKUP, DAY);
    expect(easy.sets.quads).toBeCloseTo(2.5);
    expect(easy.sets.calves).toBeCloseTo(2.5);
    expect(easy.sets.chest).toBe(0);
    const rpe = muscleState([run("r", hoursBefore6(24), 10, { rpe: 7 })], LOOKUP, DAY);
    expect(rpe.sets.hamstrings).toBeCloseTo(3.75);
    const felt = muscleState([run("r", hoursBefore6(24), 10, { payload: { distance_km: 10, feel: "hard" } })], LOOKUP, DAY);
    expect(felt.sets.glutes).toBeCloseTo(3.75);
  });
  it("HYROX: block exercises, stations (grip and core ignored), run items; warm-up and cool-down blocks never count", () => {
    const blocks = [
      { id: "w", name: "Warm-up", section: "main" }, { id: "m", name: "Workout", section: "main" },
      { id: "c", name: "Cool down", section: "main" }, { id: "s", name: "Prep", section: "warmup" },
    ];
    const items = [
      item({ block_id: "w", template_id: "sq", label: "Squat (Barbell)" }),
      item({ block_id: "s", template_id: "sq", label: "Squat (Barbell)" }),
      item({ block_id: "c", segment_type: "run", distance_meters: 4000 }),
      item({ section: "warmup", segment_type: "run", distance_meters: 4000 }),
      item({ block_id: "m", template_id: "bp", label: "Bench Press (Barbell)" }),
      item({ block_id: "m", template_id: "bp", label: "Bench Press (Barbell)", done: false }),
      item({ block_id: "m", segment_type: "station", station: "sled_pull" }),
      item({ block_id: "m", segment_type: "station", station: "farmers_carry" }),
      item({ block_id: "m", segment_type: "station", station: "skierg" }),
      item({ block_id: "m", segment_type: "run", distance_meters: null, ph: { distance_meters: 1000 } }),
      item({ block_id: "m", segment_type: "prep", label: "Jog" }),
    ];
    const m = muscleState([hyrox("h", hoursBefore6(0.0001), items, blocks)], LOOKUP, DAY);
    expect(m.sets.chest).toBeCloseTo(1);
    expect(m.sets.back).toBeCloseTo(1 + 0.5); // sled pull primary + farmers carry secondary
    expect(m.sets.hamstrings).toBeCloseTo(0.5 + 0.5); // sled pull secondary + 1 km run
    expect(m.sets.quads).toBeCloseTo(0.5); // only the run item in the main block
  });
  it("a hard HYROX session makes its run items count × 0.75", () => {
    const m = muscleState([hyrox("h", hoursBefore6(0.0001), [item({ segment_type: "run", distance_meters: 2000 })], [], { rpe: 8 })], LOOKUP, DAY);
    expect(m.sets.quads).toBeCloseTo(1.5);
  });
});

describe("recovery", () => {
  const legs40push80pull80 = [
    run("r", hoursBefore6(24), 28.8),
    lift("l", hoursBefore6(24), [
      ex("bp", "Bench Press (Barbell)", Array.from({ length: 6 }, () => set())),
      ex("row", "Bent Over Row (Barbell)", Array.from({ length: 6 }, () => set())),
    ]),
  ];
  it("HRV 81 / 63, sleeping HR 57 / 62, Legs 40 Push 80 Pull 80 → 88", () => {
    const r = recovery(nights({ hrv: 81, avgSleepingHR: 57 }), legs40push80pull80, LOOKUP, DAY);
    expect(r.state).toBe("ready");
    if (r.state !== "ready") return;
    expect(r.score).toBe(88);
    expect(r.hrv).toMatchObject({ value: 81, normal: 63, part: 100 });
    expect(r.hr).toMatchObject({ value: 57, normal: 62, part: 100 });
    expect(r.muscles.legs).toBeCloseTo(40);
    expect(r.muscles.part).toBeCloseTo(60);
  });
  it("HRV or sleeping HR missing → no score (never re-weighted)", () => {
    expect(recovery(nights({ avgSleepingHR: 57 }), [], LOOKUP, DAY)).toMatchObject({ state: "missing", score: null });
    expect(recovery(nights({ hrv: 81 }), [], LOOKUP, DAY)).toMatchObject({ state: "missing", score: null });
    expect(recovery(nights(null), [], LOOKUP, DAY)).toMatchObject({ state: "missing", score: null });
  });
  it("normal still building → no score, with the nights so far (the fewer of the two)", () => {
    const days = nights({ hrv: 81, avgSleepingHR: 57 }, { hrv: 63, avgSleepingHR: 62 }, 5);
    days[0] = { day: days[0].day, hrv: 63 };
    const r = recovery(days, [], LOOKUP, DAY);
    expect(r).toMatchObject({ state: "building", score: null, nights: 4, need: 7 });
    expect(r.state === "building" && r.text).toBe("Your score shows after 7 nights. 4 of 7 so far.");
  });
});

describe("readiness", () => {
  const ready = (score: number, legs = 100, hrvPct = 0, hrDelta = 0) =>
    ({ state: "ready", score, hrv: { pct: hrvPct }, hr: { delta: hrDelta }, muscles: { legs } }) as unknown as Parameters<typeof readiness>[0];
  it("first match wins", () => {
    expect(readiness({ state: "missing", score: null }, { score: 80, deltaSecs: 0 }).title).toBe("No data last night");
    expect(readiness(ready(33), { score: 90, deltaSecs: 0 }).title).toBe("Rest or keep it very easy");
    expect(readiness(ready(67), { score: 60, deltaSecs: 0 }).title).toBe("Ready to train hard");
    expect(readiness(ready(90), { score: null, deltaSecs: null }).title).toBe("Ready to train hard");
    expect(readiness(ready(90, 39), { score: 90, deltaSecs: 0 }).title).toBe("Ready, but your legs are tired");
    expect(readiness(ready(90), { score: 59, deltaSecs: 0 }).title).toBe("Go easy today");
    expect(readiness(ready(66), { score: 90, deltaSecs: 0 }).title).toBe("Go easy today");
  });
  it("no data: go by how you feel; building: the 7 nights text", () => {
    expect(readiness({ state: "missing", score: null }, { score: null, deltaSecs: null }).line).toBe("Go by how you feel.");
    const b = { state: "building", score: null, nights: 3, need: 7, text: "Your score shows after 7 nights. 3 of 7 so far." } as const;
    expect(readiness(b, { score: 80, deltaSecs: 0 })).toEqual({ title: "No score yet", line: "Your score shows after 7 nights. 3 of 7 so far." });
  });
  it("the line names at most two reasons, furthest from normal first", () => {
    expect(readiness(ready(88, 100, 28, -5), { score: 83, deltaSecs: 45 * 60 }).line).toBe("Well recovered, and you slept longer than usual.");
    expect(readiness(ready(60, 100, -12, 0), { score: 70, deltaSecs: 0 }).line).toBe("Your HRV is lower than normal.");
    expect(readiness(ready(75, 30), { score: 70, deltaSecs: 0 }).line).toBe("Your legs are still tired.");
    expect(readiness(ready(50, 100, -6, 6), { score: 70, deltaSecs: -40 * 60 }).line)
      .toBe("Your sleeping heart rate is higher than normal, and you slept less than usual.");
    expect(readiness(ready(70), { score: 70, deltaSecs: 0 }).line).toBe("Your numbers are close to normal.");
  });
});

describe("Recovery chart", () => {
  it("one score per day, null where a day has no score (a gap)", () => {
    const days = nights({ hrv: 81, avgSleepingHR: 57 }, { hrv: 63, avgSleepingHR: 62 }, 40).filter((d) => d.day !== addDays(DAY, -1));
    const s = recoverySeries(days, [], LOOKUP, DAY, 14);
    expect(s).toHaveLength(14);
    expect(s[12]).toBeNull();
    expect(s[13]).toBe(100);
    expect(s[0]).toBe(77); // at normal: 0.45·67 + 0.25·67 + 0.30·100 = 76.9
  });
  it("percentile is linear between values", () => {
    expect(percentile([1, 2, 3, 4], 0.25)).toBeCloseTo(1.75);
    expect(percentile([10], 0.75)).toBe(10);
  });
  it("usual range = 25th–75th percentile of the 28 days before; hidden with fewer than 7", () => {
    const days = nights({ hrv: 81, avgSleepingHR: 57 }, { hrv: 63, avgSleepingHR: 62 }, 60);
    const r = usualRange(days, [], LOOKUP, DAY);
    expect(r).toEqual([77, 77]);
    expect(usualRange(nights({ hrv: 81, avgSleepingHR: 57 }, { hrv: 63, avgSleepingHR: 62 }, 12), [], LOOKUP, DAY)).toBeNull();
  });
});

describe("Sleep window", () => {
  it("formats durations as 8 h 10 / 31 min", () => {
    expect(fmtHm(8 * 3600 + 10 * 60)).toBe("8 h 10");
    expect(fmtHm(5 * 3600 + 5 * 60)).toBe("5 h 05");
    expect(fmtHm(31 * 60)).toBe("31 min");
    expect(fmtHm(null)).toBe("—");
  });
  it("7 nights ending last night, null where missing", () => {
    const days = nights({ sleepSecs: 29400 }).filter((d) => d.day !== addDays(DAY, -1));
    const n = sleepNights(days, DAY);
    expect(n.map((x) => x.day)).toEqual([-6, -5, -4, -3, -2, -1, 0].map((i) => addDays(DAY, i)));
    expect(n[5].secs).toBeNull();
    expect(n[6].secs).toBe(29400);
  });
  it("sentence compares with the normal, to 5 minutes", () => {
    const ready = { state: "ready", nights: 28, median: 26580, today: 29400, delta: 2820 } as const;
    expect(sleepSentence(29400, ready)).toBe("You slept 8 h 10, about 45 minutes more than usual.");
    expect(sleepSentence(26580 - 70 * 60, ready)).toBe("You slept 6 h 13, about 1 h 10 less than usual.");
    expect(sleepSentence(26580 + 600, ready)).toBe("You slept 7 h 33, about the same as usual.");
    expect(sleepSentence(29400, { state: "building", nights: 3, need: 7, today: 29400 })).toBe("You slept 8 h 10.");
    expect(sleepSentence(null, ready)).toBe("No sleep recorded last night.");
  });
  it("caption: the normal and the nights with no data", () => {
    const ready = { state: "ready", nights: 28, median: 26580, today: 0, delta: 0 } as const;
    const n = (missing: string[]) => [-6, -5, -4, -3, -2, -1, 0].map((i) => addDays(DAY, i)).map((day) => ({ day, secs: missing.includes(day) ? null : 26000 }));
    expect(sleepCaption(n([addDays(DAY, -1)]), ready)).toBe("Dashed line: your normal, 7 h 23. Wednesday has no data.");
    expect(sleepCaption(n([addDays(DAY, -2), addDays(DAY, -1)]), ready)).toBe("Dashed line: your normal, 7 h 23. Tuesday and Wednesday have no data.");
    expect(sleepCaption(n([]), ready)).toBe("Dashed line: your normal, 7 h 23.");
    expect(sleepCaption(n([DAY]), { state: "building", nights: 2, need: 7, today: null })).toBe("Thursday has no data.");
  });
});

describe("Polar line", () => {
  const now = new Date("2026-12-10T08:00:00Z");
  const st = (last_success_at: string | null, last_error: string | null = null): StateRow =>
    ({ source: "polar", last_attempt_at: "2026-12-10T07:00:00Z", last_success_at, last_error });
  it("nothing while Polar is fine", () => expect(polarLine([st("2026-12-10T07:00:00Z")], now)).toBeNull());
  it("stale over 36 h, or an error; never the raw error", () => {
    expect(polarLine([st("2026-12-08T07:00:00Z")], now)).toBe("Polar's last update was 2 days ago.");
    expect(polarLine([st("2026-12-10T05:00:00Z", "auth: Polar token rejected")], now)).toBe("Polar's last update was 3 hours ago.");
    expect(polarLine([st("2026-12-10T07:30:00Z", "network: x")], now)).toBe("Polar's last update was less than an hour ago.");
    expect(polarLine([st("2026-12-08T19:00:00Z")], now)).toBe("Polar's last update was 1 day ago.");
    expect(polarLine([st(null, "config: x")], now)).toBe("Polar hasn't sent any data yet.");
    expect(polarLine([], now)).toBeNull();
  });
});
