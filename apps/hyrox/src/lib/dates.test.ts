import { describe, expect, it } from "vitest";
import { addDays, cap, dayLabel, daysBetween, fmtHMS, fmtS, parseDuration, roundKg, shortDate, toIso } from "./dates";

describe("dates", () => {
  it("formats a local date as ISO", () => {
    expect(toIso(new Date(2026, 10, 30, 23, 59))).toBe("2026-11-30");
  });
  it("adds days across month ends", () => {
    expect(addDays("2026-11-30", 1)).toBe("2026-12-01");
    expect(addDays("2027-01-01", -1)).toBe("2026-12-31");
  });
  it("labels days Monday-first", () => {
    expect(dayLabel("2026-11-30")).toBe("Mon 30 Nov");
    expect(shortDate("2026-11-28")).toBe("28 Nov");
    expect(shortDate("2026-09-14")).toBe("14 Sep");
  });
  it("counts days between", () => {
    expect(daysBetween("2026-11-30", "2027-04-17")).toBe(138);
  });
  it("formats seconds", () => {
    expect(fmtS(0)).toBe("0:00");
    expect(fmtS(125)).toBe("2:05");
    expect(fmtS(3725)).toBe("62:05");
    expect(fmtS(null)).toBe("0:00");
  });
  it("parses durations", () => {
    expect(parseDuration("23:30")).toBe(1410);
    expect(parseDuration("1:02:03")).toBe(3723);
    expect(parseDuration("25")).toBe(1500);
    expect(parseDuration("")).toBeNull();
    expect(parseDuration("abc")).toBeNull();
  });
  it("formats the workout clock", () => {
    expect(fmtHMS(42)).toBe("0:42");
    expect(fmtHMS(4935)).toBe("1:22:15");
  });
  it("rounds kg to 0.5", () => {
    expect(roundKg(77.11079460405875)).toBe(77);
    expect(roundKg(23.3)).toBe(23.5);
    expect(roundKg(22.5)).toBe(22.5);
    expect(roundKg(null)).toBeNull();
  });
  it("capitalises snake case", () => {
    expect(cap("farmers_carry")).toBe("Farmers carry");
  });
});
