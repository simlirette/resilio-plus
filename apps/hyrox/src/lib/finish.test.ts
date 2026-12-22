import { describe, expect, it } from "vitest";
import { log } from "./fixtures";
import { setFeel, setPain, patchLog } from "./logs";
import { rpeBand } from "./rpe";
import { outboxLabel } from "./syncview";

const T = "2026-12-02T10:00:00.000Z";

describe("rpeBand", () => {
  it("words by band", () => {
    expect([1, 3, 4, 6, 7, 8, 9, 10].map((n) => rpeBand(n)!.word)).toEqual(["Easy", "Easy", "Moderate", "Moderate", "Hard", "Hard", "All out", "All out"]);
    expect(rpeBand(null)).toBeNull();
    expect(rpeBand(11)).toBeNull();
  });
});

describe("feel and pain set the coach flag", () => {
  const base = () => log({ kind: "strength", status: "in_progress" });
  it("Too hard flags, and taking it back removes only the automatic flag", () => {
    const hard = setFeel(base(), "hard", T);
    expect(hard.flag_for_coach).toBe(true);
    expect(setFeel(hard, "right", T).flag_for_coach).toBe(false);
    const manual = patchLog(setFeel(base(), "right", T), { flag_for_coach: true }, T);
    expect(setFeel(manual, "hard", T).flag_for_coach).toBe(true);
    expect(setFeel(setFeel(manual, "hard", T), "easy", T).flag_for_coach).toBe(true); // the athlete's own flag stays
  });
  it("Just right and Too easy do not flag", () => {
    expect(setFeel(base(), "right", T).flag_for_coach).toBe(false);
    expect(setFeel(base(), "easy", T).flag_for_coach).toBe(false);
  });
  it("any pain flags, even with no area picked yet", () => {
    const p = setPain(base(), [], T);
    expect(p.payload.pain).toEqual([]);
    expect(p.flag_for_coach).toBe(true);
    expect(setPain(p, ["knee", "hip"], T).payload.pain).toEqual(["knee", "hip"]);
    const off = setPain(p, null, T);
    expect(off.payload.pain).toBeUndefined();
    expect(off.flag_for_coach).toBe(false);
  });
  it("pain and hard together: pain off keeps the flag", () => {
    const l = setPain(setFeel(base(), "hard", T), ["back"], T);
    expect(setPain(l, null, T).flag_for_coach).toBe(true);
  });
});

describe("outboxLabel", () => {
  it("words for each queued kind", () => {
    expect(outboxLabel({ key: "log:a", type: "log", stamp: T, row: log({ title: "Legs", date: "2026-12-01", status: "done" }) }).sub).toBe("2026-12-01 · done");
    expect(outboxLabel({ key: "log:p", type: "log", stamp: T, row: log({ date: "2026-12-03", status: "planned" }) }).sub).toBe("2026-12-03 · planned");
    expect(outboxLabel({ key: "ov:a", type: "override", stamp: T, row: { planned_session_id: "a", new_date: "2026-12-04", moved_at: T, note: "", deleted: false, updated_at: T } }).title).toBe("Moved session");
    expect(outboxLabel({ key: "fb:a", type: "feedback", stamp: T, row: { id: "a", text: "x", screen: "Workout · Legs", created_at: T } }).title).toBe("Note for the coach");
  });
});
