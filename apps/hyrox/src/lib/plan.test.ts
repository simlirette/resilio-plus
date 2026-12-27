import { describe, expect, it } from "vitest";
import { PLAN, log } from "./fixtures";
import { extraRef } from "./logs";
import {
  assemblePlan, currentPhase, exerciseTarget, findPlanned, logIdFor, planNotice, runTitle, segmentTarget,
  sessionSubtitle, sessionsOn, statusOf, weekIndexOf, weekProgress,
} from "./plan";

describe("plan", () => {
  it("lists planned sessions of a day with kind and title", () => {
    const mon = sessionsOn(PLAN, {}, "2026-11-30");
    expect(mon).toHaveLength(1);
    expect(mon[0]).toMatchObject({ id: "s_1", kind: "strength", title: "Legs + abs", time: "17:00", logId: "log_s_1" });
    const tue = sessionsOn(PLAN, {}, "2026-12-01");
    expect(tue[0]).toMatchObject({ id: "w_1", kind: "run", title: "Easy run · 3.5 km" });
    const wed = sessionsOn(PLAN, {}, "2026-12-02");
    expect(wed[0]).toMatchObject({ id: "h_1", kind: "hyrox" });
  });

  it("adds extra app logs on their day, never Hevy imports or deleted logs", () => {
    const logs = {
      x_1: log({ id: "x_1", date: "2026-11-30" }),
      hevy_1: log({ id: "hevy_1", source: "hevy", date: "2026-11-30" }),
      x_2: log({ id: "x_2", date: "2026-11-30", deleted: true }),
    };
    const ids = sessionsOn(PLAN, logs, "2026-11-30").map((s) => s.id);
    expect(ids).toEqual(["s_1", "x_1"]);
  });

  it("derives status from the log or the date", () => {
    const [mon] = sessionsOn(PLAN, {}, "2026-11-30");
    expect(statusOf(mon, {}, "2026-11-30")).toBe("planned");
    expect(statusOf(mon, {}, "2026-12-01")).toBe("unlogged");
    const logs = { log_s_1: log({ id: "log_s_1", planned_session_id: "s_1", status: "missed" }) };
    expect(statusOf(mon, logs, "2026-12-01")).toBe("missed");
    logs.log_s_1.deleted = true;
    expect(statusOf(mon, logs, "2026-12-01")).toBe("unlogged");
  });

  it("finds weeks, phases and planned sessions", () => {
    expect(weekIndexOf(PLAN, "2026-12-08")).toBe(1);
    expect(weekIndexOf(PLAN, "2028-01-01")).toBe(-1);
    expect(currentPhase(PLAN, "2026-12-15").phase).toBe("build");
    expect(currentPhase(PLAN, "2025-01-01").phase).toBe("base");
    expect(findPlanned(PLAN, "h_1")?.title).toBe("HYROX technique #1");
    expect(logIdFor("s_1")).toBe("log_s_1");
  });

  it("counts week progress", () => {
    const logs = { log_w_1: log({ id: "log_w_1", planned_session_id: "w_1", kind: "run" }) };
    expect(weekProgress(PLAN.weeks[0], logs)).toEqual({ planned: 3, done: 1 });
  });

  it("writes target text", () => {
    const ex = PLAN.weeks[0].strength_sessions[0].exercises;
    expect(exerciseTarget(ex[1])).toBe("2×6–8 @ 25 kg · +1 warm-up · RIR 1 · rest 2:00");
    expect(exerciseTarget(ex[0])).toBe("1×4:00 · rest 2:00");
    const seg = PLAN.weeks[0].hyrox_sessions[0].segments;
    expect(segmentTarget(seg[0])).toBe("50 m @ 24 kg");
    expect(segmentTarget(seg[1])).toBe("400 m 5:30/km");
    expect(runTitle({ id: "w", date: "d", workout_type: "long_run", distance_km: 10 })).toBe("Long run · 10 km");
    expect(runTitle({ id: "w", date: "d", workout_type: "tempo", distance_km: 6 })).toBe("Tempo run · 6 km");
  });

  it("assembles a plan from Supabase rows", () => {
    const p = assemblePlan(
      { plan_id: "p", goal: PLAN.goal, phases: PLAN.phases },
      [{ week_number: 1, plan_id: "p", phase: "base", start_date: "2026-11-30", end_date: "2026-12-06", target_volume_km: 14, is_recovery_week: false, notes: null }],
      [
        { id: "w_1", plan_id: "p", week_number: 1, kind: "run", payload: PLAN.weeks[0].workouts[0] },
        { id: "s_1", plan_id: "p", week_number: 1, kind: "strength", payload: PLAN.weeks[0].strength_sessions[0] },
        { id: "old", plan_id: "other", week_number: 1, kind: "run", payload: PLAN.weeks[0].workouts[0] },
      ],
    );
    expect(p.weeks[0].workouts.map((w) => w.id)).toEqual(["w_1"]);
    expect(p.weeks[0].strength_sessions).toHaveLength(1);
    expect(p.weeks[0].hyrox_sessions).toEqual([]);
  });
});

describe("planNotice (a week the Sunday run left empty)", () => {
  // 2 weeks: 30 Nov-6 Dec planned, 7-13 Dec as given.
  const two = (planned: boolean) => ({ ...PLAN, weeks: [PLAN.weeks[0], {
    ...PLAN.weeks[1], start_date: "2026-12-07", end_date: "2026-12-13", strength_sessions: [], hyrox_sessions: [],
    workouts: planned ? PLAN.weeks[0].workouts : [],
  }] });
  it("waits until Sunday noon, then says next week is empty", () => {
    expect(planNotice(two(false), "2026-12-05", 20)).toBeNull();
    expect(planNotice(two(false), "2026-12-06", 11)).toBeNull();
    expect(planNotice(two(false), "2026-12-06", 12)).toMatchObject({ title: "Next week isn't planned yet" });
  });
  it("keeps saying it once the empty week has started", () =>
    expect(planNotice(two(false), "2026-12-07", 8)).toMatchObject({ title: "This week isn't planned yet" }));
  it("is silent when the week has sessions", () => {
    expect(planNotice(two(true), "2026-12-06", 18)).toBeNull();
    expect(planNotice(two(true), "2026-12-09", 8)).toBeNull();
  });
  it("hides 'This week isn't planned yet' when today has a session; the others always show", () => {
    expect(planNotice(two(false), "2026-12-07", 8, true)).toBeNull();
    expect(planNotice(two(false), "2026-12-07", 8, false)).toMatchObject({ title: "This week isn't planned yet" });
    expect(planNotice(two(false), "2026-12-06", 12, true)).toMatchObject({ title: "Next week isn't planned yet" });
    expect(planNotice(two(true), "2026-12-13", 12, true)).toMatchObject({ title: "Your plan ends today" });
    expect(planNotice(two(true), "2026-12-15", 8, true)).toMatchObject({ title: "Your plan has ended" });
  });
  it("says when the plan is over, and nothing before it starts", () => {
    expect(planNotice(two(true), "2026-12-13", 12)).toMatchObject({ title: "Your plan ends today" });
    expect(planNotice(two(true), "2026-12-15", 8)).toMatchObject({ title: "Your plan has ended" });
    expect(planNotice(two(true), "2026-11-20", 8)).toBeNull();
  });
});

describe("extra run", () => {
  it("lists an unplanned run attached from Strava on its day, but not unplanned watch logs", () => {
    const logs = {
      x_r: log({ id: "x_r", date: "2026-12-01", kind: "run", title: "Extra run", source: "strava" }),
      w_1: log({ id: "w_1", date: "2026-12-01", kind: "run", title: "Watch", source: "watch" }),
    };
    const refs = sessionsOn(PLAN, logs, "2026-12-01").filter((r) => !r.planned);
    expect(refs.map((r) => [r.id, r.kind, r.title])).toEqual([["x_r", "run", "Extra run"]]);
  });

  it("sessionSubtitle says an extra run is not in the plan", () => {
    expect(sessionSubtitle(extraRef("2026-12-01", "x_r", "run"))).toBe("Not in the plan");
    expect(sessionSubtitle(extraRef("2026-12-01", "x_s", "strength"))).toBe("Extra session");
  });
});

describe("planned by you", () => {
  it("a self-planned log is listed on its day, marked byYou, status planned", () => {
    const logs = { x_p: log({ id: "x_p", date: "2026-12-03", title: "Push", status: "planned", started_at: null }) };
    const ref = sessionsOn(PLAN, logs, "2026-12-03").find((r) => r.id === "x_p")!;
    expect(ref).toMatchObject({ title: "Push", byYou: true, planned: null });
    expect(statusOf(ref, logs, "2026-12-01")).toBe("planned");
    expect(sessionsOn(PLAN, { x_1: log({}) }, "2026-11-30").find((r) => r.id === "x_1")!.byYou).toBe(false);
  });
});
