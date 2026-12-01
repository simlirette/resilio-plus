// HYROX warm-up / cool-down items written by the coach (spec V2, design 07).
import { describe, expect, it } from "vitest";
import { newPlannedLog, stopItemTimer } from "./logs";
import { prepTarget } from "./plan";
import { detailModel } from "./planview";
import type { HyroxSession, SessionRef } from "./types";
import { currentItem, hyroxProgress, prevRoundTime, roundStats, whereText } from "./workout";

const session: HyroxSession = {
  id: "h_9", date: "2026-12-09", title: "HYROX technique", rounds: 2, target_rpe: 5, duration_minutes: 45,
  warmup: [{ title: "Air bike + mobility", duration_seconds: 600, intensity: "easy", notes: "Hips, ankles" }],
  segments: [
    { segment_type: "station", station: "farmers_carry", distance_m: 50, load_kg: 24 },
    { segment_type: "station", station: "wall_balls", reps: 20, load_kg: 6 },
  ],
  cooldown: [{ title: "Air bike, nose breathing", duration_seconds: 720, intensity: "Z2" }],
};
const ref: SessionRef = { id: "h_9", date: "2026-12-09", kind: "hyrox", title: "HYROX technique", time: "17:00", planned: session, logId: "log_h_9" };
const NOW = "2026-12-09T16:00:00.000Z";

describe("HYROX prep items", () => {
  it("target text from duration, distance, reps and cue", () => {
    expect(prepTarget({ title: "x", duration_seconds: 600, intensity: "easy" })).toBe("10:00 · easy");
    expect(prepTarget({ title: "x", distance_m: 500, reps: 10 })).toBe("500 m · 10 reps");
  });

  it("log items: warm-up first, rounds, cool-down last", () => {
    const items = newPlannedLog(ref, {}, NOW).payload.items!;
    expect(items.map((x) => x.section ?? `r${x.round}`)).toEqual(["warmup", "r1", "r1", "r2", "r2", "cooldown"]);
    expect(items[0]).toMatchObject({ label: "Air bike + mobility", target_text: "10:00 · easy", notes: "Hips, ankles", rest_seconds: 0, segment_type: "prep" });
  });

  it("rounds ignore prep items; current item walks them in order", () => {
    let l = newPlannedLog(ref, {}, NOW);
    expect(currentItem(l)).toBe(0);
    expect(whereText(l)).toBe("HYROX technique · warm-up, air bike + mobility");
    const r = stopItemTimer(l, 0, 605, NOW);
    l = r.log;
    expect(r.rest).toBe(0); // no rest bar after a warm-up
    expect(currentItem(l)).toBe(1);
    expect(roundStats(l.payload.items!, 1)).toMatchObject({ done: 0, total: 2 });
    expect(prevRoundTime(l.payload.items!, 0)).toBeNull();
    expect(hyroxProgress(l)).toEqual({ done: 1, total: 6 });
    expect(whereText(l)).toBe("HYROX technique · round 1, farmers carry");
  });

  it("session detail shows WARM-UP and COOL-DOWN around the rounds", () => {
    const d = detailModel(ref);
    expect(d.before).toEqual({ title: "WARM-UP", items: [{ name: "Air bike + mobility", target: "10:00 · easy", sub: "Hips, ankles" }] });
    expect(d.after?.items[0]).toMatchObject({ name: "Air bike, nose breathing", target: "12:00 · Z2" });
    expect(d.items).toHaveLength(2);
  });

  it("a session without prep items is unchanged (never invented)", () => {
    const bare = { ...session, warmup: undefined, cooldown: undefined };
    const items = newPlannedLog({ ...ref, planned: bare }, {}, NOW).payload.items!;
    expect(items.every((x) => !x.section)).toBe(true);
    const d = detailModel({ ...ref, planned: bare });
    expect(d.before).toBeUndefined();
    expect(d.after).toBeUndefined();
  });
});
