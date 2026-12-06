import { describe, expect, it } from "vitest";
import { dropTarget, LONG_PRESS_MS, pressMoved } from "./drag";

// Three sections stacked: Warm-up (one row), Workout (three rows), Cool-down (empty).
const SECS = [
  { section: "warmup" as const, top: 0, mids: [40] },
  { section: "main" as const, top: 100, mids: [140, 200, 260] },
  { section: "cooldown" as const, top: 320, mids: [] },
];

describe("dropTarget", () => {
  it("counts the rows above the finger in the section under it", () => {
    expect(dropTarget(SECS, 120)).toEqual({ section: "main", pos: 0 });
    expect(dropTarget(SECS, 170)).toEqual({ section: "main", pos: 1 });
    expect(dropTarget(SECS, 300)).toEqual({ section: "main", pos: 3 });
    expect(dropTarget(SECS, 30)).toEqual({ section: "warmup", pos: 0 });
    expect(dropTarget(SECS, 60)).toEqual({ section: "warmup", pos: 1 });
  });

  it("an empty section takes a drop anywhere inside it; above the first section = its top", () => {
    expect(dropTarget(SECS, 400)).toEqual({ section: "cooldown", pos: 0 });
    expect(dropTarget(SECS, -50)).toEqual({ section: "warmup", pos: 0 });
  });
});

describe("long press", () => {
  it("a finger that moves more than a few pixels is a scroll, not a press", () => {
    expect(pressMoved({ x: 10, y: 10 }, { x: 13, y: 14 })).toBe(false);
    expect(pressMoved({ x: 10, y: 10 }, { x: 10, y: 22 })).toBe(true);
    expect(LONG_PRESS_MS).toBeGreaterThanOrEqual(400);
  });
});
