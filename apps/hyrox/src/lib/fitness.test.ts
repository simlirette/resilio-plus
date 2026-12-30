// Fitness score (docs/design/hyrox-ui/scores/phase-3-fitness.md): the pure module shared with the coach side.
import { describe, expect, it } from "vitest";
import {
  ENDURANCE_MAX_AGE_DAYS, FITNESS_WEIGHTS, FRIEND_MEN, STRENGTH_LIFTS, STRENGTH_TABLE, ageOn, endurance, endurancePct,
  fitnessScore, fitnessView, fmtRaceTime, liftScore, oneRm, raceLabel, strengthAreas, strengthScore, weightOn,
  type FitLog, type FitnessInput, type FitnessRow, type Resolve,
} from "../../supabase/functions/_shared/fitness";

const TODAY = "2026-12-27";
const addDays = (day: string, n: number) => {
  const [y, m, d] = day.split("-").map(Number);
  return new Date(Date.UTC(y, m - 1, d + n)).toISOString().slice(0, 10);
};

// Bank ids of the counted lifts, plus one that never counts.
const SQUAT = "D04AC939", DEADLIFT = "C6272009", BENCH = "79D0BB3A", OHP = "7B8D84E8", MILITARY = "073032BB";
const ROW = "55E6546F", PULLDOWN = "6A6C31A5", DB_BENCH = "3601968B";
const NAMES: Record<string, string> = {
  "squat (barbell)": SQUAT, "back squat (barbell)": SQUAT, "bench press (barbell)": BENCH, "bench press (dumbbell)": DB_BENCH,
};
const resolve: Resolve = (id, title) => id ?? NAMES[title.toLowerCase()] ?? null;

type Set = { type?: string; done?: boolean; weight_kg: number | null; reps: number | null };
const set = (weight_kg: number | null, reps: number | null, o: Partial<Set> = {}) => ({ type: "normal", done: true, weight_kg, reps, ...o });
const ex = (template_id: string | null, sets: ReturnType<typeof set>[], o: { title?: string; section?: string } = {}) =>
  ({ template_id, title: o.title ?? "x", section: o.section ?? "main", sets });
let n = 0;
const log = (date: string, exercises: ReturnType<typeof ex>[], o: Partial<FitLog> = {}): FitLog =>
  ({ id: `l${++n}`, date, status: "done", deleted: false, payload: { exercises }, ...o });

const row = (day: string, vdot: number, o: Partial<FitnessRow> = {}): FitnessRow => ({
  day, vdot, confidence: "medium", source: "coach_estimate", race_distance: "10k", race_time_s: 2665, max_hr: 196, max_hr_day: "2026-12-06", ...o,
});

// A full set of lifts done 3 days ago: leg, press and pull.
const allLifts = (date = addDays(TODAY, -3)) => log(date, [
  ex(SQUAT, [set(100, 5)]), ex(BENCH, [set(80, 5)]), ex(ROW, [set(70, 8)]),
]);

describe("endurance: VO2max vs men of the same age (FRIEND, treadmill)", () => {
  it("handoff checks: 48 at 20–29 is the 50th, 46 is 43.7 before rounding", () => {
    expect(endurancePct(48, 24)).toBe(50);
    expect(endurancePct(46, 24)).toBeCloseTo(43.67, 2);
  });
  it("is clamped to 5–95 and uses the 30–39 row", () => {
    expect(endurancePct(20, 24)).toBe(5);
    expect(endurancePct(80, 24)).toBe(95);
    expect(endurancePct(42.4, 33)).toBe(50);
  });
  it("has no comparison outside 20–39", () => {
    expect(endurancePct(48, 19)).toBeNull();
    expect(endurancePct(48, 40)).toBeNull();
  });
  it("keeps the table's seven columns", () => {
    expect(FRIEND_MEN.map((r) => r.vo2.length)).toEqual([7, 7]);
  });
  it("uses the median of the last 3 rows up to the day", () => {
    const rows = [row("2026-11-01", 60), row("2026-12-01", 40), row("2026-12-10", 50), row("2026-12-20", 46), row(addDays(TODAY, 1), 70)];
    expect(endurance(rows, "2002-05-01", TODAY)).toEqual({ score: endurancePct(46, 24), vo2: 46, why: null });
  });
  it("says why it is missing", () => {
    expect(endurance([], "2002-05-01", TODAY).why).toBe("no_rows");
    expect(endurance([row("2026-12-20", 46)], null, TODAY).why).toBe("no_age");
    expect(endurance([row("2026-12-20", 46)], "1980-01-01", TODAY).why).toBe("age");
    const old = addDays(TODAY, -(ENDURANCE_MAX_AGE_DAYS + 1));
    expect(endurance([row(old, 46)], "2002-05-01", TODAY)).toEqual({ score: null, vo2: null, why: "old" });
    expect(endurance([row(addDays(TODAY, -ENDURANCE_MAX_AGE_DAYS), 46)], "2002-05-01", TODAY).score).not.toBeNull();
  });
  it("counts the age on the day", () => {
    expect(ageOn("2002-12-28", TODAY)).toBe(23);
    expect(ageOn("2002-12-27", TODAY)).toBe(24);
  });
});

describe("strength: best recent lift per area vs Strength Level at the body weight", () => {
  it("one-rep max: weight × (1 + reps / 30)", () => {
    expect(oneRm(90, 1)).toBeCloseTo(93);
    expect(oneRm(60, 12)).toBeCloseTo(84);
  });
  it("handoff check: 75 kg, bench one-rep max 91.5 → 50", () => {
    expect(liftScore("bench", 91.5, 75)).toBeCloseTo(50, 6);
  });
  it("is clamped to 5–95 and to the table's body weights", () => {
    expect(liftScore("bench", 10, 75)).toBe(5);
    expect(liftScore("bench", 400, 75)).toBe(95);
    expect(liftScore("bench", 56, 55)).toBe(liftScore("bench", 56, 60));
    expect(liftScore("bench", 120, 120)).toBe(liftScore("bench", 120, 100));
  });
  it("counts only the listed lifts, each in its area", () => {
    expect(Object.keys(STRENGTH_LIFTS).sort()).toEqual(
      ["073032BB", "2B4B7310", "55E6546F", "6A6C31A5", "79D0BB3A", "7B8D84E8", "C6272009", "C7973E0E", "D04AC939"].sort());
    expect(STRENGTH_LIFTS[OHP].lift).toBe("shoulder_press");
    expect(STRENGTH_LIFTS[MILITARY].lift).toBe("shoulder_press");
    expect(Object.values(STRENGTH_TABLE).every((t) => t.length === 5 && t.every((r) => r.length === 5))).toBe(true);
  });
  it("takes the best lift of the area over 8 weeks, from finished working sets of 1 to 12 reps", () => {
    const logs = [log(addDays(TODAY, -10), [
      ex(SQUAT, [set(100, 5), set(60, 10, { type: "warmup" }), set(200, 3, { done: false }), set(150, 13)]),
      ex(DEADLIFT, [set(140, 3)]),
      ex(DB_BENCH, [set(40, 8)]),
    ])];
    const a = strengthAreas(logs, resolve, 80, TODAY);
    expect(a.leg).toEqual({
      score: Math.max(liftScore("back_squat", oneRm(100, 5), 80), liftScore("deadlift", oneRm(140, 3), 80)), old: false, day: addDays(TODAY, -10),
    });
    expect(a.press).toBeNull(); // a dumbbell bench never counts
    expect(a.pull).toBeNull();
    expect(strengthScore(a)).toBeNull();
  });
  it("ignores warm-up sections, deleted logs, unfinished logs and later days", () => {
    const logs = [
      log(addDays(TODAY, -2), [ex(BENCH, [set(100, 5)], { section: "warmup" })]),
      log(addDays(TODAY, -2), [ex(BENCH, [set(100, 5)])], { deleted: true }),
      log(addDays(TODAY, -2), [ex(BENCH, [set(100, 5)])], { status: "planned" }),
      log(addDays(TODAY, 1), [ex(BENCH, [set(100, 5)])]),
    ];
    expect(strengthAreas(logs, resolve, 80, TODAY).press).toBeNull();
  });
  it("finds a lift by its name when it has no bank id", () => {
    const a = strengthAreas([log(addDays(TODAY, -1), [ex(null, [set(100, 5)], { title: "Squat (Barbell)" })])], resolve, 80, TODAY);
    expect(a.leg?.score).toBeCloseTo(liftScore("back_squat", oneRm(100, 5), 80));
  });
  it("keeps an area's last score, marked old, when nothing was lifted in the last 8 weeks", () => {
    const then = addDays(TODAY, -70);
    const logs = [log(then, [ex(PULLDOWN, [set(70, 8)])]), log(addDays(then, -20), [ex(ROW, [set(90, 8)])])];
    const a = strengthAreas(logs, resolve, 80, TODAY);
    // the 8 weeks ending on the last pull day: the row 20 days earlier is in, so it is the best
    expect(a.pull).toEqual({ score: liftScore("row", oneRm(90, 8), 80), old: true, day: then });
  });
  it("is the average of leg, press and pull", () => {
    expect(strengthScore({ leg: { score: 60, old: false, day: TODAY }, press: { score: 70, old: true, day: TODAY }, pull: { score: 80, old: false, day: TODAY } })).toBe(70);
  });
  it("uses the newest body weight on or before the day, else the first one", () => {
    const w = [{ day: "2026-12-01", kg: 80 }, { day: "2026-12-20", kg: 78.5 }];
    expect(weightOn(w, TODAY)).toBe(78.5);
    expect(weightOn(w, "2026-12-10")).toBe(80);
    expect(weightOn(w, "2026-11-01")).toBe(80);
    expect(weightOn([], TODAY)).toBeNull();
  });
});

describe("fitness score", () => {
  it("handoff check: endurance 62, strength 70 → 65", () => {
    expect(FITNESS_WEIGHTS).toEqual({ endurance: 0.65, strength: 0.35 });
    expect(fitnessScore(62, 70)).toBe(65);
    expect(fitnessScore(null, 70)).toBeNull();
    expect(fitnessScore(62, null)).toBeNull();
  });
});

const input = (o: Partial<FitnessInput> = {}): FitnessInput => ({
  rows: [row(addDays(TODAY, -7), 46)],
  birth: "2002-05-01",
  weights: [{ day: "2026-12-20", kg: 80 }],
  logs: [allLifts()],
  resolve,
  ...o,
});

describe("Fitness window", () => {
  it("gives the score, its two parts and the three areas", () => {
    const v = fitnessView(input(), TODAY);
    const e = endurancePct(46, 24)!;
    const s = strengthScore(strengthAreas([allLifts()], resolve, 80, TODAY))!;
    expect(v.score).toBe(fitnessScore(e, s));
    expect(v.endurance).toBeCloseTo(e);
    expect(v.strength).toBeCloseTo(s);
    expect(v.areas.leg?.old).toBe(false);
    expect(v.missing).toEqual([]);
  });

  it("lists what is missing, in the handoff's order", () => {
    expect(fitnessView(input({ birth: null }), TODAY).missing).toEqual(["Add your age in Profile."]);
    expect(fitnessView(input({ weights: [] }), TODAY).missing).toEqual(["Add your body weight in Profile."]);
    expect(fitnessView(input({ logs: [] }), TODAY).missing).toEqual(["Log a leg, a press and a pull lift."]);
    expect(fitnessView(input({ rows: [] }), TODAY).missing).toEqual(["Your coach hasn't sent a running estimate yet."]);
    const none = fitnessView(input({ birth: null, weights: [], logs: [], rows: [] }), TODAY);
    expect(none.score).toBeNull();
    expect(none.missing).toEqual([
      "Add your age in Profile.", "Add your body weight in Profile.", "Log a leg, a press and a pull lift.",
      "Your coach hasn't sent a running estimate yet.",
    ]);
  });

  it("says when there is no comparison for the age, or the estimate is too old", () => {
    const v = fitnessView(input({ birth: "1980-01-01" }), TODAY);
    expect(v.score).toBeNull();
    expect(v.endurance).toBeNull();
    expect(v.missing).toEqual(["No comparison for your age yet."]);
    const old = fitnessView(input({ rows: [row(addDays(TODAY, -90), 46)] }), TODAY);
    expect(old.missing).toEqual(["Your coach's running estimate is more than 60 days old."]);
  });

  it("names the lower part, or says they are balanced within 5 points", () => {
    expect(fitnessView(input({ rows: [row(addDays(TODAY, -7), 35)] }), TODAY).sentence).toBe("Your endurance has the most room to grow.");
    expect(fitnessView(input({ rows: [row(addDays(TODAY, -7), 66)] }), TODAY).sentence).toBe("Your strength has the most room to grow.");
    const v = fitnessView(input(), TODAY);
    const close = Math.abs(Math.round(v.endurance!) - Math.round(v.strength!)) <= 5;
    expect(v.sentence === "Endurance and strength are balanced.").toBe(close);
    expect(fitnessView(input({ rows: [] }), TODAY).sentence).toBeNull();
  });

  it("compares with the score 28 days earlier, hidden when there is none", () => {
    const rows = [row(addDays(TODAY, -35), 44), row(addDays(TODAY, -7), 48)];
    const logs = [allLifts(addDays(TODAY, -40))];
    const v = fitnessView(input({ rows, logs }), TODAY);
    const before = fitnessView(input({ rows, logs }), addDays(TODAY, -28));
    expect(v.change).toBe(v.score! - before.score!);
    expect(fitnessView(input(), TODAY).change).toBeNull();
  });

  it("draws one point a week over 12 weeks, from the first row on, never before", () => {
    const v = fitnessView(input({ rows: [row(addDays(TODAY, -15), 46)], logs: [allLifts(addDays(TODAY, -30))] }), TODAY);
    expect(v.trend.map((p) => p.day)).toEqual([addDays(TODAY, -14), addDays(TODAY, -7), TODAY]);
    expect(v.trend.every((p) => p.score !== null)).toBe(true);
    expect(v.trendNote).toBeNull();
    const long = fitnessView(input({ rows: [row(addDays(TODAY, -200), 46), row(addDays(TODAY, -3), 46)], logs: [allLifts(addDays(TODAY, -3))] }), TODAY);
    expect(long.trend).toHaveLength(12);
    expect(long.trend[0].day).toBe(addDays(TODAY, -77));
  });

  it("asks for 3 weeks before showing a trend", () => {
    const v = fitnessView(input(), TODAY); // first row 7 days ago: 2 points
    expect(v.trend.map((p) => p.day)).toEqual([addDays(TODAY, -7), TODAY]);
    expect(v.trendNote).toBe("Your trend shows after 3 weeks.");
  });

  it("shows where you are now from the newest values, each with its date", () => {
    const rows = [
      row("2026-12-13", 45, { race_time_s: 2700, max_hr: 197, max_hr_day: "2026-11-30" }),
      row("2026-12-20", 46, { race_time_s: 2665, max_hr: null, max_hr_day: null }),
    ];
    const v = fitnessView(input({ rows }), TODAY);
    expect(v.now.race).toEqual({ label: "10 km time", time: "44:25", day: "2026-12-20" });
    expect(v.now.vo2).toEqual({ value: 46, day: "2026-12-20", estimated: true });
    expect(v.now.maxHr).toEqual({ bpm: 197, day: "2026-11-30" });
    expect(fitnessView(input({ rows: [] }), TODAY).now).toEqual({ race: null, vo2: null, maxHr: null });
  });

  it("formats race times and names the distances", () => {
    expect(fmtRaceTime(2665)).toBe("44:25");
    expect(fmtRaceTime(5405)).toBe("1:30:05");
    expect(raceLabel("5k")).toBe("5 km time");
    expect(raceLabel("half_marathon")).toBe("Half marathon time");
    expect(raceLabel("marathon")).toBe("Marathon time");
  });
});

// ---------------------------------------------------------------- Garmin (phase 4): one source, one switch
const gr = (day: string, vo2max: number): FitnessRow => ({
  day, vdot: null, confidence: null, source: null, race_distance: null, race_time_s: null, max_hr: null, max_hr_day: null, vo2max,
});

describe("Garmin: one source, one switch", () => {
  it("once Garmin sent a value, endurance uses Garmin's VO2max (median of its last 3), not the coach's estimate", () => {
    const rows = [row(addDays(TODAY, -20), 35), gr(addDays(TODAY, -15), 45), gr(addDays(TODAY, -8), 46), row(addDays(TODAY, -3), 35), gr(addDays(TODAY, -2), 47)];
    const e = endurance(rows, "2002-05-01", TODAY);
    expect(e).toEqual({ score: endurancePct(46, 24), vo2: 46, why: null });
  });
  it("Garmin's last value is kept, however old: Fitness never falls back to the coach's estimate by itself", () => {
    const rows = [gr(addDays(TODAY, -200), 46), row(addDays(TODAY, -3), 35)];
    expect(endurance(rows, "2002-05-01", TODAY)).toEqual({ score: endurancePct(46, 24), vo2: 46, why: null });
  });
  it("before the switch day the coach's estimate still scores that day", () => {
    const rows = [row(addDays(TODAY, -30), 35), gr(addDays(TODAY, -5), 46)];
    expect(endurance(rows, "2002-05-01", addDays(TODAY, -10)).vo2).toBe(35);
  });
  it("the trend and the 4-week change start again on the switch day", () => {
    const rows = [row(addDays(TODAY, -60), 35), row(addDays(TODAY, -30), 35), gr(addDays(TODAY, -15), 46)];
    const v = fitnessView(input({ rows, logs: [allLifts(addDays(TODAY, -20))] }), TODAY);
    expect(v.trend.map((p) => p.day)).toEqual([addDays(TODAY, -14), addDays(TODAY, -7), TODAY]);
    expect(v.change).toBeNull(); // 28 days ago is before the switch
  });
  it("where you are now: Garmin's VO2max with its date; the race time still from the coach", () => {
    const rows = [row(addDays(TODAY, -3), 35, { race_time_s: 3300 }), gr(addDays(TODAY, -5), 46)];
    const v = fitnessView(input({ rows }), TODAY);
    expect(v.now.vo2).toEqual({ value: 46, day: addDays(TODAY, -5), estimated: false });
    expect(v.now.race).toEqual({ label: "10 km time", time: "55:00", day: addDays(TODAY, -3) });
  });
  it("Garmin alone, without any coach row: a score, and no 'coach hasn't sent' message", () => {
    const v = fitnessView(input({ rows: [gr(addDays(TODAY, -2), 46)] }), TODAY);
    expect(v.endurance).toBeCloseTo(endurancePct(46, 24)!);
    expect(v.missing).toEqual([]);
    expect(v.now.race).toBeNull();
  });
});
