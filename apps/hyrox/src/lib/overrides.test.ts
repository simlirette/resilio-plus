import { describe, expect, it } from "vitest";
import { PLAN } from "./fixtures";
import { applyOverrides, mergeOverrides, mondayOf, moveDays, moveOverride, movedLine, moveWarning } from "./overrides";
import { sessionsOn, weekProgress } from "./plan";
import type { OverrideMap, SessionOverride } from "./types";

const T = "2026-12-01T08:00:00.000Z";
const ov = (planned_session_id: string, new_date: string, over: Partial<SessionOverride> = {}): SessionOverride =>
  ({ planned_session_id, new_date, moved_at: T, note: "", deleted: false, updated_at: T, ...over });
const map = (...o: SessionOverride[]): OverrideMap => Object.fromEntries(o.map((x) => [x.planned_session_id, x]));
const run = (plan = PLAN, date = "2026-12-01") => sessionsOn(plan, {}, date).find((s) => s.kind === "run")!;

describe("plan + overrides → what the app shows", () => {
  it("no override: the plan as it is (same object)", () => {
    expect(applyOverrides(PLAN, {})).toBe(PLAN);
    expect(applyOverrides(PLAN, map(ov("w_1", "2026-12-03", { deleted: true })))).toBe(PLAN);
  });

  it("a moved run shows on its new day with 'Moved from', not on the planned day", () => {
    const p = applyOverrides(PLAN, map(ov("w_1", "2026-12-03")));
    expect(sessionsOn(p, {}, "2026-12-01").filter((s) => s.kind === "run")).toEqual([]);
    const moved = run(p, "2026-12-03");
    expect(moved).toMatchObject({ id: "w_1", date: "2026-12-03", movedFrom: "2026-12-01", logId: "log_w_1" });
    expect(movedLine(moved)).toBe("Moved from Tue 1 Dec");
    expect(PLAN.weeks[0].workouts[0].date).toBe("2026-12-01"); // the coach's plan is not edited
  });

  it("moved back to the planned day = not moved", () => {
    const s = run(applyOverrides(PLAN, map(ov("w_1", "2026-12-01"))));
    expect(s.movedFrom).toBeNull();
    expect(movedLine(s)).toBeNull();
  });

  it("an override for a session not in the plan is ignored; the week still counts the moved session", () => {
    const p = applyOverrides(PLAN, map(ov("gone", "2026-12-03"), ov("w_1", "2026-12-04")));
    expect(weekProgress(p.weeks[0], {}).planned).toBe(3);
  });

  it("moveOverride keeps the planned session id and the new date", () => {
    expect(moveOverride(run(), "2026-12-05", T)).toEqual(ov("w_1", "2026-12-05"));
  });
});

describe("move sheet", () => {
  it("lists Mon–Sun of the session's week: past days off, today and the planned day marked, what is there", () => {
    const days = moveDays(PLAN, {}, run(), "2026-12-01");
    expect(days.map((d) => d.date)).toEqual(["2026-11-30", "2026-12-01", "2026-12-02", "2026-12-03", "2026-12-04", "2026-12-05", "2026-12-06"]);
    expect(days[0]).toMatchObject({ label: "Mon 30 Nov", past: true, sessions: [{ kind: "strength", title: "Legs + abs" }] });
    expect(days[1]).toMatchObject({ today: true, planned: true, current: true, sessions: [] });
    expect(days[2].sessions).toEqual([{ kind: "hyrox", title: "HYROX technique #1" }]);
    expect(mondayOf("2026-12-06")).toBe("2026-11-30");
  });

  it("after a move: the planned day stays marked, the run is 'here' on the new day", () => {
    const p = applyOverrides(PLAN, map(ov("w_1", "2026-12-04")));
    const days = moveDays(p, {}, run(p, "2026-12-04"), "2026-12-01");
    expect(days[1]).toMatchObject({ planned: true, current: false });
    expect(days[4]).toMatchObject({ planned: false, current: true });
  });

  it("soft warning only for a day with a run or a legs / lower-body session", () => {
    const two = structuredClone(PLAN);
    two.weeks[0].workouts.push({ ...two.weeks[0].workouts[0], id: "w_2", date: "2026-12-04", distance_km: 6 });
    two.weeks[0].strength_sessions.push({ ...two.weeks[0].strength_sessions[0], id: "s_2", date: "2026-12-05", title: "Push" });
    const r = run(two);
    expect(moveWarning(two, {}, r, "2026-11-30")).toBe("Already planned that day: Legs + abs");
    expect(moveWarning(two, {}, r, "2026-12-04")).toBe("Already planned that day: Easy run · 6 km");
    expect(moveWarning(two, {}, r, "2026-12-05")).toBeNull(); // upper body
    expect(moveWarning(two, {}, r, "2026-12-02")).toBeNull(); // HYROX technique
    expect(moveWarning(two, {}, r, "2026-12-03")).toBeNull(); // rest
  });
});

describe("mergeOverrides", () => {
  it("newer wins; a pending local move is kept", () => {
    const local = map(ov("w_1", "2026-12-03", { updated_at: "2026-12-01T09:00:00.000Z" }));
    const older = ov("w_1", "2026-12-04", { updated_at: "2026-12-01T08:00:00.000Z" });
    const newer = ov("w_1", "2026-12-05", { updated_at: "2026-12-01T10:00:00.123456+00:00" });
    expect(mergeOverrides(local, [older], new Set()).w_1.new_date).toBe("2026-12-03");
    expect(mergeOverrides(local, [newer], new Set()).w_1.new_date).toBe("2026-12-05");
    expect(mergeOverrides(local, [newer], new Set(["w_1"])).w_1.new_date).toBe("2026-12-03");
    expect(mergeOverrides({}, [older], new Set()).w_1.new_date).toBe("2026-12-04");
  });
});
