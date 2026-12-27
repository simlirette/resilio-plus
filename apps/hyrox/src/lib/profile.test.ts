import { describe, expect, it } from "vitest";
import {
  DAYS, ageText, cleanInjury, goalLines, injuryText, parseAge, parseKg, polarRow, polarWindow, stepMinutes, stravaRow, stravaWindow,
  toggleDay, trainingText, validateWeek, watchRow, weightRow,
} from "./profile";

const NOW = new Date(2026, 11, 27, 9, 0); // Sun 27 Dec 2026, 09:00 local
const at = (d: number, h: number, m: number) => new Date(2026, 11, d, h, m).toISOString();

describe("About you rows", () => {
  it("age: Add when missing", () => { expect(ageText(null)).toBe("Add"); expect(ageText(24)).toBe("24"); });
  it("body weight: date + kg, one decimal only when needed", () => {
    expect(weightRow(null)).toEqual({ date: null, value: "Add" });
    expect(weightRow({ day: "2026-12-20", kg: 75 })).toEqual({ date: "20 Dec", value: "75 kg" });
    expect(weightRow({ day: "2026-12-20", kg: 74.5 })).toEqual({ date: "20 Dec", value: "74.5 kg" });
  });
  it("training week", () => {
    expect(trainingText(null)).toBe("Add");
    expect(trainingText({ train_days: null, max_session_min: null })).toBe("Add");
    expect(trainingText({ train_days: DAYS.slice(0, 6), max_session_min: 90 })).toBe("6 days, up to 90 min");
    expect(trainingText({ train_days: ["monday"], max_session_min: 45 })).toBe("1 day, up to 45 min");
    expect(trainingText({ train_days: DAYS.slice(0, 3), max_session_min: null })).toBe("3 days");
    expect(trainingText({ train_days: null, max_session_min: 100 })).toBe("Up to 100 min");
  });
  it("injuries: None when empty, else the text (one line on screen)", () => {
    expect(injuryText("")).toBe("None");
    expect(injuryText("   ")).toBe("None");
    expect(injuryText(null)).toBe("Add");
    const long = "Left knee, sore since Monday after the lunges, worse going down stairs";
    expect(injuryText(long)).toBe(long);
  });
});

describe("edit windows", () => {
  it("age: a whole number from 13 to 100", () => {
    expect(parseAge("24")).toEqual({ ok: true, value: 24 });
    expect(parseAge(" 100 ")).toEqual({ ok: true, value: 100 });
    for (const bad of ["", "12", "101", "24.5", "abc"]) expect(parseAge(bad)).toEqual({ ok: false, error: "Enter a whole number from 13 to 100." });
  });
  it("body weight: comma or point, one decimal, 35-200", () => {
    expect(parseKg("75")).toEqual({ ok: true, value: 75 });
    expect(parseKg("74,5")).toEqual({ ok: true, value: 74.5 });
    expect(parseKg("74.56")).toEqual({ ok: true, value: 74.6 });
    expect(parseKg("200")).toEqual({ ok: true, value: 200 });
    for (const bad of ["", "34.9", "201", "7a", "1,2,3"]) expect(parseKg(bad)).toEqual({ ok: false, error: "Enter a weight from 35 to 200 kg." });
  });
  it("longest session: steps of 15 from 30 to 180; an odd value moves to the next step", () => {
    expect(stepMinutes(90, 1)).toBe(105);
    expect(stepMinutes(90, -1)).toBe(75);
    expect(stepMinutes(100, 1)).toBe(105);
    expect(stepMinutes(100, -1)).toBe(90);
    expect(stepMinutes(30, -1)).toBe(30);
    expect(stepMinutes(180, 1)).toBe(180);
    expect(stepMinutes(175, 1)).toBe(180);
  });
  it("days: toggle keeps the week order; at least one", () => {
    expect(toggleDay(["friday", "monday"], "wednesday")).toEqual(["monday", "wednesday", "friday"]);
    expect(toggleDay(["monday"], "monday")).toEqual([]);
    expect(validateWeek([])).toBe("Choose at least one day.");
    expect(validateWeek(["sunday"])).toBeNull();
  });
  it("injury: trimmed, at most 300 characters, empty = none", () => {
    expect(cleanInjury("  knee  ")).toBe("knee");
    expect(cleanInjury("   ")).toBe("");
    expect(cleanInjury("x".repeat(320))).toHaveLength(300);
  });
});

describe("goal card", () => {
  it("headline, else name, else the type in words; race date + days left, else no race", () => {
    expect(goalLines({ type: "hyrox", target_date: "2027-04-17", headline: "First HYROX, Men Doubles", name: "HYROX Paris" }, "2026-12-27"))
      .toEqual({ title: "First HYROX, Men Doubles", sub: "17 Apr 2027 · 111 days left" });
    expect(goalLines({ type: "hyrox", target_date: "2027-04-17", name: "HYROX Paris" }, "2026-12-27").title).toBe("HYROX Paris");
    expect(goalLines({ type: "half_marathon", target_date: "2026-12-28" }, "2026-12-27"))
      .toEqual({ title: "Half marathon", sub: "28 Dec 2026 · 1 day left" });
    expect(goalLines({ type: "10k", target_date: "2026-12-27" }, "2026-12-27").sub).toBe("27 Dec 2026 · today");
    expect(goalLines({ type: "general_fitness", target_date: "2027-01-03" }, "2026-12-27"))
      .toEqual({ title: "General fitness", sub: "No race chosen yet" });
    expect(goalLines(null, "2026-12-27")).toEqual({ title: "No goal yet", sub: "No race chosen yet" });
  });
});

describe("connections", () => {
  it("Polar row: check + time, Problem, Not connected", () => {
    expect(polarRow({ state: "connected", last_success_at: at(27, 7, 2) }, NOW)).toEqual({ ok: true, text: "Today, 07:02" });
    expect(polarRow({ state: "connected", last_success_at: at(26, 7, 2) }, NOW)).toEqual({ ok: true, text: "Yesterday, 07:02" });
    expect(polarRow({ state: "connected", last_success_at: at(20, 7, 2) }, NOW)).toEqual({ ok: true, text: "20 Dec, 07:02" });
    expect(polarRow({ state: "problem", last_success_at: at(25, 7, 2) }, NOW)).toEqual({ ok: false, text: "Problem" });
    expect(polarRow({ state: "none", last_success_at: null }, NOW)).toEqual({ ok: false, text: "Not connected" });
    expect(polarRow(null, NOW)).toEqual({ ok: false, text: "—" });
  });
  it("Strava row", () => {
    expect(stravaRow({ state: "connected", last_success_at: null })).toEqual({ ok: true, text: "Connected" });
    expect(stravaRow({ state: "problem", last_success_at: null })).toEqual({ ok: false, text: "Problem" });
    expect(stravaRow({ state: "none", last_success_at: null })).toEqual({ ok: false, text: "Not connected" });
    expect(stravaRow(null)).toEqual({ ok: false, text: "—" });
  });
  it("watch row: a used code that is not revoked", () => {
    const c = (last_used_at: string | null, revoked_at: string | null = null) =>
      ({ id: "x", label: "Garmin watch", created_at: at(1, 9, 0), last_used_at, revoked_at });
    expect(watchRow([c(at(26, 8, 0))])).toEqual({ ok: true, text: "Connected" });
    expect(watchRow([c(at(26, 8, 0), at(26, 9, 0)), c(null)])).toEqual({ ok: false, text: "No code yet" });
    expect(watchRow([])).toEqual({ ok: false, text: "No code yet" });
    expect(watchRow(null)).toEqual({ ok: false, text: "—" });
  });
  it("Polar window: status and one line; a problem says since when", () => {
    expect(polarWindow({ state: "connected", last_success_at: at(27, 7, 2) }, NOW))
      .toEqual({ status: "Connected", line: "Last update today at 07:02." });
    expect(polarWindow({ state: "problem", last_success_at: at(25, 7, 0) }, NOW))
      .toEqual({ status: "Problem", line: "Polar stopped sending data 2 days ago." });
    expect(polarWindow({ state: "problem", last_success_at: at(26, 20, 0) }, NOW).line).toBe("Polar stopped sending data 13 hours ago.");
    expect(polarWindow({ state: "problem", last_success_at: null }, NOW).line).toBe("Polar hasn't sent any data yet.");
    expect(polarWindow({ state: "none", last_success_at: null }, NOW)).toEqual({ status: "Not connected", line: "Polar isn't connected yet." });
  });
  it("Strava window", () => {
    expect(stravaWindow({ state: "connected", last_success_at: null })).toEqual({ status: "Connected", line: "Your finished runs come from Strava." });
    expect(stravaWindow({ state: "none", last_success_at: null })).toEqual({ status: "Not connected", line: "Strava isn't connected yet." });
  });
});
