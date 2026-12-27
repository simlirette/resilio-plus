import { describe, expect, it } from "vitest";
import type { DayRow, StateRow } from "../../supabase/functions/_shared/wellness";
import type { BankRow } from "./bank";
import { addDays } from "./dates";
import { log } from "./fixtures";
import { bankLookup, recoveryChart, ringDash, sleepBars, stageBar, todayScores } from "./todayscores";

const DAY = "2026-12-10";
const BANK: BankRow[] = [
  { id: "sq", name: "Squat (Barbell)", aliases: ["Back Squat"], primary_muscle: "quadriceps", other_muscles: ["glutes"], equipment: [], kind: "strength" },
];
const row = (day: string, vals: Record<string, number>): DayRow =>
  ({ day, vals, src: {}, rejected: {}, resolved_at: `${day}T07:00:00Z` });
const days = (n: number, last: Record<string, number> | null) => [
  ...Array.from({ length: n }, (_, i) => row(addDays(DAY, i - n), { hrv: 63, avgSleepingHR: 62, sleepSecs: 26580, sleepScore: 75 })),
  ...(last ? [row(DAY, last)] : []),
];
const fresh: StateRow[] = [{ source: "polar", last_attempt_at: "2026-12-10T07:00:00Z", last_success_at: "2026-12-10T07:00:00Z", last_error: null }];
const NOW = new Date("2026-12-10T09:00:00Z");

describe("bankLookup", () => {
  const look = bankLookup(BANK);
  it("finds by id, then by name or alias", () => {
    expect(look("sq", "whatever")?.id).toBe("sq");
    expect(look(null, "back squats")?.id).toBe("sq");
    expect(look("hevy-unknown", "Squat (Barbell)")?.id).toBe("sq");
    expect(look(null, "Nothing like it")).toBeNull();
  });
});

describe("todayScores", () => {
  it("no wellness data: every score missing, nothing shown as 0", () => {
    const t = todayScores(null, {}, BANK, DAY, NOW);
    expect(t.recovery.score).toBeNull();
    expect(t.sleep.score).toBeNull();
    expect(t.fitness).toBeNull();
    expect(t.readiness).toEqual({ title: "No data last night", line: "Go by how you feel." });
  });
  it("reads last night: recovery, Polar's sleep score, readiness, series and range", () => {
    const t = todayScores({ days: days(40, { hrv: 81, avgSleepingHR: 57, sleepSecs: 29400, sleepScore: 83 }), states: fresh, readAt: "" }, {}, BANK, DAY, NOW);
    expect(t.recovery.score).toBe(100);
    expect(t.sleep).toMatchObject({ score: 83, secs: 29400 });
    expect(t.readiness.title).toBe("Ready to train hard");
    expect(t.series).toHaveLength(14);
    expect(t.range).toEqual([77, 77]);
    expect(t.polar).toBeNull();
    expect(t.nights).toHaveLength(7);
  });
  it("counts the athlete's logs in the muscles", () => {
    const sets = Array.from({ length: 12 }, () => ({ type: "normal", weight_kg: 60, reps: 8, duration_seconds: null, distance_meters: null, done: true }));
    const l = log({ id: "l", date: addDays(DAY, -1), kind: "strength", status: "done", ended_at: new Date(2026, 11, 9, 18).toISOString(),
      payload: { exercises: [{ template_id: null, title: "Back Squat", sets }] } });
    const t = todayScores({ days: days(40, { hrv: 63, avgSleepingHR: 62 }), states: fresh, readAt: "" }, { l }, BANK, DAY, NOW);
    expect(t.recovery.state === "ready" && t.recovery.muscles.legs).toBeLessThan(100);
  });
  it("fitness: the score from the coach's rows, the birthday, the body weight and the logged lifts", () => {
    const bank: BankRow[] = [
      { id: "D04AC939", name: "Back Squat (Barbell)", aliases: ["Squat (Barbell)"], primary_muscle: "quadriceps", other_muscles: [], equipment: [], kind: "strength" },
      { id: "79D0BB3A", name: "Bench Press (Barbell)", aliases: [], primary_muscle: "chest", other_muscles: [], equipment: [], kind: "strength" },
      { id: "55E6546F", name: "Bent Over Row (Barbell)", aliases: [], primary_muscle: "upper_back", other_muscles: [], equipment: [], kind: "strength" },
    ];
    const s = (w: number) => [{ type: "normal", weight_kg: w, reps: 5, duration_seconds: null, distance_meters: null, done: true }];
    const l = log({ id: "l", date: addDays(DAY, -2), payload: { exercises: [
      { template_id: null, title: "Squat (Barbell)", sets: s(100) }, { template_id: "79D0BB3A", title: "Bench", sets: s(80) },
      { template_id: "55E6546F", title: "Row", sets: s(75) },
    ] } });
    const fit = {
      rows: [{ day: addDays(DAY, -3), vdot: 46, confidence: "medium", source: "coach_estimate", race_distance: "10k", race_time_s: 2665, max_hr: 196, max_hr_day: "2026-12-06" }],
      weights: [{ day: "2026-12-01", kg: 80 }], birth: "2002-05-01", readAt: "",
    };
    const t = todayScores(null, { l }, bank, DAY, NOW, fit);
    expect(t.fitness).not.toBeNull();
    expect(t.fitness).toBe(t.fit.score);
    expect(t.fit.areas.leg?.old).toBe(false);
    expect(todayScores(null, { l }, bank, DAY, NOW).fit.missing).toContain("Your coach hasn't sent a running estimate yet.");
  });
  it("Polar stale: the line", () => {
    const st: StateRow[] = [{ ...fresh[0], last_success_at: "2026-12-08T07:00:00Z" }];
    expect(todayScores({ days: [], states: st, readAt: "" }, {}, BANK, DAY, NOW).polar).toBe("Polar's last update was 2 days ago.");
  });
});

describe("geometry", () => {
  it("the Fitness trend joins the line to today's dot", () => {
    const apart = recoveryChart([40, 42, 44], null, 100, 50);
    const joined = recoveryChart([40, 42, 44], null, 100, 50, true);
    expect(apart.path.split("L")).toHaveLength(2);
    expect(joined.path.split("L")).toHaveLength(3);
    expect(joined.path.endsWith(`${joined.today!.x} ${joined.today!.y}`)).toBe(true);
  });
  it("ring dash: score / 100 of the circle; null = track only", () => {
    expect(ringDash(50, 40)).toBe(`${(Math.PI * 40).toFixed(1)} ${(2 * Math.PI * 40).toFixed(1)}`);
    expect(ringDash(null, 40)).toBeNull();
  });
  it("Recovery chart: the line breaks at gaps, gaps get a dotted circle, today is the dot", () => {
    const c = recoveryChart([60, 70, null, 80, 75, null, 88], [65, 80], 350, 116);
    expect(c.path.match(/M/g)).toHaveLength(2); // [60,70] and [80,75]; today is not on the line
    expect(c.gaps.map((g) => g.i)).toEqual([2, 5]);
    expect(c.today).not.toBeNull();
    expect(c.band).not.toBeNull();
    expect(c.band!.h).toBeGreaterThan(0);
    const none = recoveryChart([null, null, 50, null], null, 350, 116);
    expect(none.band).toBeNull();
    expect(none.today).toBeNull();
    expect(none.gaps.map((g) => g.i)).toEqual([0, 1, 3]);
  });
  it("sleep bars: heights against the tallest bar or the normal; missing = short dashed box", () => {
    const b = sleepBars([{ day: "a", secs: 20000 }, { day: "b", secs: null }, { day: "c", secs: 30000 }], 26000, 98);
    expect(b.bars.map((x) => x.h)).toEqual([Math.round((20000 / 30000) * 98), null, 98]);
    expect(b.normal).toBe(Math.round((26000 / 30000) * 98));
    expect(sleepBars([{ day: "a", secs: null }], null, 98).normal).toBeNull();
  });
  it("stage bar: deep, REM, light, awake in that order, missing stages left out", () => {
    expect(stageBar({ deepSecs: 5100, remSecs: 6000, lightSecs: 18300, interruptionSecs: 1860 }).map((s) => [s.key, s.secs]))
      .toEqual([["deep", 5100], ["rem", 6000], ["light", 18300], ["awake", 1860]]);
    expect(stageBar({ deepSecs: 5100 }).map((s) => s.key)).toEqual(["deep"]);
  });
});
