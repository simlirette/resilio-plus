import { describe, expect, it } from "vitest";
import {
  DAYS, ageOn, ageText, cleanInjury, garminRow, garminWindow, goalLines, injuryText, parseBirthday, parseWeight, polarRow, polarWindow,
  stepMinutes, stravaRow,
  signinActions, signinPage, stravaWindow, toggleDay, trainingText, validateWeek, watchRow, weightRow, weightText,
} from "./profile";

const NOW = new Date(2026, 11, 27, 9, 0); // Sun 27 Dec 2026, 09:00 local
const at = (d: number, h: number, m: number) => new Date(2026, 11, d, h, m).toISOString();

describe("About you rows", () => {
  it("age comes from the birthday, on today's date; Add when missing", () => {
    expect(ageOn("2002-05-10", "2026-12-27")).toBe(24);
    expect(ageOn("2002-12-27", "2026-12-27")).toBe(24); // birthday today
    expect(ageOn("2002-12-28", "2026-12-27")).toBe(23); // tomorrow
    expect(ageOn("2004-02-29", "2027-02-28")).toBe(22); // leap day: not yet
    expect(ageText(null, "2026-12-27")).toBe("Add");
    expect(ageText("2002-05-10", "2026-12-27")).toBe("24");
  });
  it("body weight: date + value in the chosen unit, one decimal only when needed", () => {
    expect(weightRow(null, "kg")).toEqual({ date: null, value: "Add" });
    expect(weightRow({ day: "2026-12-20", kg: 75 }, "kg")).toEqual({ date: "20 Dec", value: "75 kg" });
    expect(weightRow({ day: "2026-12-20", kg: 74.5 }, "kg")).toEqual({ date: "20 Dec", value: "74.5 kg" });
    expect(weightRow({ day: "2026-12-20", kg: 74.84 }, "lbs")).toEqual({ date: "20 Dec", value: "165 lbs" });
    expect(weightRow({ day: "2026-12-20", kg: 75 }, "lbs").value).toBe("165.3 lbs");
    expect(weightText(74.84, "kg")).toBe("74.8");
    expect(weightText(74.84, "lbs")).toBe("165");
    expect(weightText(null, "lbs")).toBe("");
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
  it("birthday: a real date that makes you 13 to 100", () => {
    expect(parseBirthday("2002-05-10", "2026-12-27")).toEqual({ ok: true, value: "2002-05-10" });
    expect(parseBirthday("2013-12-27", "2026-12-27")).toEqual({ ok: true, value: "2013-12-27" }); // 13 today
    const err = { ok: false, error: "Choose a birthday that makes you 13 to 100." };
    expect(parseBirthday("1926-12-27", "2026-12-27")).toEqual({ ok: true, value: "1926-12-27" }); // 100
    for (const bad of ["", "2013-12-28", "1925-12-27", "2002-02-30", "abc"]) expect(parseBirthday(bad, "2026-12-27")).toEqual(err);
  });
  it("body weight in kg: comma or point, one decimal, 35-200", () => {
    expect(parseWeight("75", "kg")).toEqual({ ok: true, value: 75 });
    expect(parseWeight("74,5", "kg")).toEqual({ ok: true, value: 74.5 });
    expect(parseWeight("74.56", "kg")).toEqual({ ok: true, value: 74.6 });
    expect(parseWeight("200", "kg")).toEqual({ ok: true, value: 200 });
    for (const bad of ["", "34.9", "201", "7a", "1,2,3"]) expect(parseWeight(bad, "kg")).toEqual({ ok: false, error: "Enter a weight from 35 to 200 kg." });
  });
  it("body weight in lbs: stored as kg (2 decimals), 78-440 lbs (inside 35-200 kg)", () => {
    expect(parseWeight("165", "lbs")).toEqual({ ok: true, value: 74.84 });
    expect(parseWeight("165,5", "lbs")).toEqual({ ok: true, value: 75.07 });
    expect(parseWeight("440", "lbs")).toEqual({ ok: true, value: 199.58 });
    for (const bad of ["", "77", "441"]) expect(parseWeight(bad, "lbs")).toEqual({ ok: false, error: "Enter a weight from 78 to 440 lbs." });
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

describe("Garmin row and window (phase 4)", () => {
  it("row: Connected, Problem, Not connected, a dash when the status could not be read", () => {
    expect(garminRow({ state: "connected", last_success_at: "2026-12-30T06:00:00Z" })).toEqual({ ok: true, text: "Connected" });
    expect(garminRow({ state: "problem", last_success_at: null })).toEqual({ ok: false, text: "Problem" });
    expect(garminRow({ state: "none", last_success_at: null })).toEqual({ ok: false, text: "Not connected" });
    expect(garminRow(null)).toEqual({ ok: false, text: "—" });
  });
  it("window: what Garmin gives, the expired key in the handoff's words", () => {
    expect(garminWindow({ state: "none", last_success_at: null })).toEqual({
      status: "Not connected", line: "Garmin gives your VO2max to the Fitness score. Your runs still come from Strava.", askKey: true });
    expect(garminWindow({ state: "problem", last_success_at: null })).toEqual({
      status: "Problem", line: "Your Garmin key has expired. Create a new one.", askKey: true });
    expect(garminWindow({ state: "connected", last_success_at: null })).toEqual({
      status: "Connected", line: "Garmin sends your VO2max every morning. Your runs still come from Strava.", askKey: false });
  });
});

describe("Polar and Strava sign-in (phase 4, part C)", () => {
  const none = { state: "none" as const, last_success_at: null };
  const on = { state: "connected" as const, last_success_at: null };
  it("not connected: one button to connect, nothing to disconnect", () => {
    expect(signinActions("polar", none)).toEqual({ button: "CONNECT POLAR", note: null, confirm: null, keep: null });
    expect(signinActions("strava", none).button).toBe("CONNECT STRAVA");
  });
  it("connected or a problem: SIGN IN AGAIN, and a disconnect that asks once", () => {
    expect(signinActions("polar", on)).toEqual({
      button: "SIGN IN AGAIN", note: "Disconnecting keeps the nights already saved.",
      confirm: "Disconnect Polar? Your saved nights stay. Sleep and Recovery wait until you sign in again.", keep: "KEEP POLAR",
    });
    expect(signinActions("strava", { state: "problem", last_success_at: null })).toEqual({
      button: "SIGN IN AGAIN", note: "Disconnecting keeps the runs already saved.",
      confirm: "Disconnect Strava? Your saved runs stay. Your coach can't read new runs until you sign in again.", keep: "KEEP STRAVA",
    });
  });
  it("the page the phone comes back to", () => {
    expect(signinPage("?signin=polar&result=ok")).toEqual({ title: "Polar is connected.", line: "You can go back to the app." });
    expect(signinPage("?signin=strava&result=ok")?.title).toBe("Strava is connected.");
    expect(signinPage("?signin=strava&result=scope")).toEqual({
      title: "Strava needs access to your activities.", line: "Nothing was saved. Sign in again from the app and leave every box ticked.",
    });
    expect(signinPage("?signin=polar&result=cancelled")).toEqual({ title: "Sign-in cancelled.", line: "Nothing changed. You can go back to the app." });
    expect(signinPage("?signin=strava&result=expired")).toEqual({ title: "This sign-in link has expired.", line: "Start again from the app." });
    expect(signinPage("?signin=polar&result=failed")).toEqual({ title: "Could not connect Polar.", line: "Nothing changed. Try again from the app." });
  });
  it("anything unexpected reads as a failure; no signin in the address = the app as usual", () => {
    expect(signinPage("?signin=app&result=failed")).toEqual({ title: "Could not finish the sign-in.", line: "Nothing changed. Try again from the app." });
    expect(signinPage("?signin=polar&result=<b>x</b>")?.title).toBe("Could not connect Polar.");
    expect(signinPage("")).toBeNull();
    expect(signinPage("?tab=today")).toBeNull();
  });
});
