import { describe, expect, it } from "vitest";
import type { DayRow } from "../../supabase/functions/_shared/wellness";
import { byDay, flat, val } from "./wellnessview";

const row = (day: string, vals: Record<string, number>): DayRow =>
  ({ day, vals, src: {}, rejected: {}, resolved_at: "2026-12-09T07:00:00Z" });

describe("wellness rows", () => {
  const rows = [row("2026-12-07", { hrv: 50 }), row("2026-12-09", { hrv: 60, sleepSecs: 26000 })];
  it("val: the day's value, null when the day or the field is missing (never 0)", () => {
    const idx = byDay(rows);
    expect(val(idx, "2026-12-09", "hrv")).toBe(60);
    expect(val(idx, "2026-12-08", "hrv")).toBeNull();
    expect(val(idx, "2026-12-07", "sleepSecs")).toBeNull();
  });
  it("flat puts the values next to the day", () =>
    expect(flat(rows)).toEqual([{ day: "2026-12-07", hrv: 50 }, { day: "2026-12-09", hrv: 60, sleepSecs: 26000 }]));
});
