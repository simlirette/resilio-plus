import { describe, expect, it } from "vitest";
import type { DayRow, StateRow } from "../../supabase/functions/_shared/wellness";
import {
  RECHARGE_LABEL, STALE_MS, deltaText, fmtDur, fmtDurShort, hrvBars, pageState, rejectionLines, ringFraction,
  signed, sourceHealth, sourceLabel, sparkPath, sparkPoints, tileRejection, timeLabel, vo2Footer, yRange, byDay, normalFooter,
} from "./wellnessview";

const row = (day: string, vals: Record<string, number>, extra: Partial<DayRow> = {}): DayRow => ({
  day, vals, src: Object.fromEntries(Object.keys(vals).map((k) => [k, "polar"])) as DayRow["src"], rejected: {},
  resolved_at: "2026-12-09T07:00:00Z", ...extra,
});
const st = (source: "polar" | "intervals", last_success_at: string | null, last_error: string | null = null): StateRow =>
  ({ source, last_attempt_at: last_success_at, last_success_at, last_error });

describe("format", () => {
  it("fmtDur", () => {
    expect(fmtDur(25440)).toBe("7h 04m");
    expect(fmtDur(1080)).toBe("18m");
    expect(fmtDur(undefined)).toBe("—");
    expect(fmtDurShort(25440)).toBe("7h 04");
    expect(fmtDurShort(1080)).toBe("18m");
  });
  it("signed uses a real minus", () => {
    expect(signed(3.1, 1)).toBe("+3.1");
    expect(signed(-7, 0)).toBe("−7");
    expect(signed(0, 0)).toBe("0");
  });
  it("deltaText", () => {
    expect(deltaText(5, "ms")).toBe("5 ms above your normal");
    expect(deltaText(-3.4, "ms")).toBe("3 ms below your normal");
    expect(deltaText(0.6, "ms")).toBe("At your normal");
  });
  it("recharge labels follow Polar's 6-step scale", () => {
    expect([1, 2, 3, 4, 5, 6].map((i) => RECHARGE_LABEL[i])).toEqual(["Very poor", "Poor", "Compromised", "OK", "Good", "Very good"]);
  });
  it("timeLabel: HH:MM today, weekday + time otherwise", () => {
    const t = new Date(2026, 11, 9, 7, 2).toISOString();
    expect(timeLabel(t, "2026-12-09")).toBe("07:02");
    expect(timeLabel(t, "2026-12-10")).toBe("Wed 07:02");
    expect(timeLabel(t, "2026-12-16")).toBe("9 Dec 07:02"); // a week on, the weekday alone is ambiguous
    expect(timeLabel(null, "2026-12-10")).toBe("never");
  });
});

describe("ringFraction", () => {
  it("puts the normal at 80%", () => expect(ringFraction(58, 58)).toBeCloseTo(0.8));
  it("clamps", () => { expect(ringFraction(200, 58)).toBe(1); expect(ringFraction(0, 58)).toBe(0); });
  it("is null without a value or a normal (building)", () => {
    expect(ringFraction(null, 58)).toBeNull();
    expect(ringFraction(60, null)).toBeNull();
  });
});

describe("sourceLabel", () => {
  it("maps provider + field to the device", () => {
    expect(sourceLabel("hrv", "polar")).toBe("POLAR");
    expect(sourceLabel("restingHR", "intervals")).toBe("VIA INTERVALS"); // Garmin by day, Polar once it syncs there
    expect(sourceLabel("vo2max", "intervals")).toBe("GARMIN");
    expect(sourceLabel("hrv", "intervals")).toBe("POLAR · VIA INTERVALS");
    expect(sourceLabel("steps", "intervals")).toBe("VIA INTERVALS");
    expect(sourceLabel("hrv", undefined)).toBeNull();
  });
});

describe("rejections", () => {
  const r = row("2026-12-09", {}, { rejected: { restingHR: [{ value: 123, source: "intervals", reason: "outside 30-100" }] } });
  it("tile text", () => expect(tileRejection("restingHR", r)).toBe("Intervals.icu sent 123 bpm. Ignored: outside 30–100."));
  it("sources lines", () => expect(rejectionLines(r)).toEqual(["Resting HR 123 from Intervals.icu ignored: outside 30–100"]));
  it("none", () => { expect(tileRejection("hrv", r)).toBeNull(); expect(rejectionLines(undefined)).toEqual([]); });
});

describe("series", () => {
  const idx = byDay([row("2026-12-07", { hrv: 50 }), row("2026-12-09", { hrv: 60 })]);
  it("sparkPoints keeps gaps", () => expect(sparkPoints(idx, "hrv", "2026-12-09", 3)).toEqual([50, null, 60]));
  it("sparkPath breaks the line at a gap", () => {
    expect(sparkPath([1, 2, null, 3, 4], 100, 20)).toBe("M0 20L25 13.33M75 6.67L100 0");
    expect(sparkPath([null, null], 100, 20)).toBe("");
    expect(sparkPath([5, 5], 100, 20)).toBe("M0 10L100 10");
  });
  it("hrvBars ends at the day, missing = null", () =>
    expect(hrvBars(idx, "2026-12-09", 3)).toEqual([{ day: "2026-12-07", hrv: 50 }, { day: "2026-12-08", hrv: null }, { day: "2026-12-09", hrv: 60 }]));
  it("yRange pads 5 and includes the normal", () => {
    expect(yRange([50, 60], 70)).toEqual([45, 75]);
    expect(yRange([], null)).toEqual([0, 100]);
  });
});

describe("footers", () => {
  it("normalFooter", () => {
    expect(normalFooter({ state: "ready", nights: 20, median: 58, today: 56, delta: -2 }, 0)).toBe("Normal 58 · 2 below");
    expect(normalFooter({ state: "ready", nights: 20, median: 14.3, today: 14.2, delta: -0.1 }, 1)).toBe("Normal 14.3 · steady");
    expect(normalFooter({ state: "ready", nights: 20, median: 14.3, today: null, delta: null }, 1)).toBe("Normal 14.3");
    expect(normalFooter({ state: "building", nights: 3, need: 7, today: 50 }, 0)).toBe("Normal after 7 nights");
  });
  it("vo2Footer compares with the value 28 days earlier", () => {
    const idx = byDay([row("2026-11-10", { vo2max: 51 }), row("2026-12-09", { vo2max: 52 })]);
    expect(vo2Footer(idx, "2026-12-09")).toBe("Garmin estimate · +1 in 4 wk");
    expect(vo2Footer(byDay([row("2026-12-09", { vo2max: 52 })]), "2026-12-09")).toBe("Garmin estimate");
  });
});

describe("sourceHealth / pageState", () => {
  const now = new Date("2026-12-09T08:00:00Z");
  it("36 h boundary: exactly 36 h is fine, more is stale", () => {
    expect(sourceHealth(st("polar", new Date(now.getTime() - STALE_MS).toISOString()), now).ok).toBe(true);
    expect(sourceHealth(st("polar", new Date(now.getTime() - STALE_MS - 1000).toISOString()), now).reason).toBe("stale");
  });
  it("an error fails; reconnect only for token/connection errors", () => {
    const e = sourceHealth(st("polar", now.toISOString(), "Polar token rejected: reconnect with `resilio polar auth url`"), now);
    expect([e.ok, e.reason, e.reconnect]).toEqual([false, "error", true]);
    expect(sourceHealth(st("polar", now.toISOString(), "provider returned 500"), now).reconnect).toBe(false);
  });
  const ok = [st("polar", "2026-12-09T07:00:00Z"), st("intervals", "2026-12-09T07:00:00Z")];
  const hist = Array.from({ length: 8 }, (_, i) => row(`2026-12-0${i + 1}`, { hrv: 50 + i, sleepSecs: 25000 }));
  it("last night missing when today has no hrv and no sleep and Polar did not fail", () => {
    expect(pageState(hist, ok, "2026-12-09", now).lastNightMissing).toBe(true);
    expect(pageState([...hist, row("2026-12-09", { hrv: 60 })], ok, "2026-12-09", now).lastNightMissing).toBe(false);
    const failing = [st("polar", "2026-12-09T07:00:00Z", "provider unreachable"), ok[1]];
    expect(pageState(hist, failing, "2026-12-09", now).lastNightMissing).toBe(false);
  });
  it("building under 7 nights; nothingSynced with no rows and no success", () => {
    expect(pageState(hist.slice(0, 3), ok, "2026-12-09", now).building).toBe(true);
    expect(pageState(hist, ok, "2026-12-09", now).building).toBe(false);
    expect(pageState([], [st("polar", null)], "2026-12-09", now).nothingSynced).toBe(true);
  });
  it("lists failing sources", () =>
    expect(pageState(hist, [st("polar", "2026-12-07T07:00:00Z"), ok[1]], "2026-12-09", now).failing.map((f) => f.source)).toEqual(["polar"]));
});
