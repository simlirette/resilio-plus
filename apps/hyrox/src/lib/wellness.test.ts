import { describe, expect, it } from "vitest";
import {
  BOUNDS, DEFAULT_PRIORITY, FIELDS, hrvNormal, normalizeIntervals, normalizePolarActivities,
  normalizePolarNights, normalizePolarRecharges, normalOf, resolveDay, type RawRow,
} from "../../supabase/functions/_shared/wellness";
import sleep from "./__fixtures__/wellness/sleep.json";
import recharge from "./__fixtures__/wellness/nightly_recharge.json";
import activities from "./__fixtures__/wellness/activities.json";

const raw = (source: RawRow["source"], vals: Record<string, unknown>): Pick<RawRow, "source" | "vals"> =>
  ({ source, vals: vals as RawRow["vals"] });

describe("normalisers", () => {
  it("nights: stages summed, missing stays missing, wake date", () => {
    const rows = normalizePolarNights(sleep.nights, "t");
    expect(rows.map((r) => r.day)).toEqual(["2030-01-02", "2030-01-03"]);
    expect(rows[0]).toMatchObject({ source: "polar", grp: "sleep", device: "SYNTH-1", fetched_at: "t", provider_id: "sleep:2030-01-02" });
    expect(rows[0].vals).toEqual({ lightSecs: 15000, deepSecs: 5000, remSecs: 5400, sleepScore: 79, interruptionSecs: 1200, sleepSecs: 25400 });
    expect(rows[1].vals).not.toHaveProperty("sleepSecs");
    expect(rows[1].vals).not.toHaveProperty("deepSecs");
  });
  it("recharges map to slice-1 names", () => {
    expect(normalizePolarRecharges(recharge.recharges, "t")[0].vals).toEqual(
      { hrv: 63, avgSleepingHR: 58, breathingRate: 14.2, ansCharge: 3.1, rechargeStatus: 4 });
  });
  it("activities: bare list keyed by start_time, bad dates skipped", () => {
    const rows = normalizePolarActivities(activities, "t");
    expect(rows.map((r) => [r.day, r.vals])).toEqual([
      ["2030-01-02", { steps: 9100, activeKcal: 610 }], ["2030-01-03", { steps: 0, activeKcal: 120 }]]);
  });
  it("intervals keeps only known fields and skips empty days", () => {
    const rows = normalizeIntervals([{ id: "2030-01-15", restingHR: 58, hrv: null, ctl: 9, vo2max: 46 }, { id: "2030-01-16" }, "x"], "t");
    expect(rows).toEqual([{ source: "intervals", day: "2030-01-15", grp: "wellness", vals: { restingHR: 58, vo2max: 46 },
      provider_id: null, device: null, fetched_at: "t" }]);
  });
  it("same day twice: the last row wins, output sorted by day", () => {
    const acts = normalizePolarActivities([
      { start_time: "2030-01-02T08:00:00", steps: 100 }, { start_time: "2030-01-01T08:00:00", steps: 5 },
      { start_time: "2030-01-02T18:00:00", steps: 200 }], "t");
    expect(acts.map((r) => [r.day, r.vals.steps])).toEqual([["2030-01-01", 5], ["2030-01-02", 200]]);
    const iv = normalizeIntervals([{ id: "2030-01-02", hrv: 1 }, { id: "2030-01-02", hrv: 2 }], "t");
    expect(iv.map((r) => r.vals.hrv)).toEqual([2]);
    expect(normalizePolarNights([{ date: "2030-01-02", light_sleep: 1 }, { date: "2030-01-02", light_sleep: 2 }], "t").map((r) => r.vals.lightSecs)).toEqual([2]);
    expect(normalizePolarRecharges([{ date: "2030-01-02", heart_rate_avg: 50 }, { date: "2030-01-02", heart_rate_avg: 51 }], "t").map((r) => r.vals.avgSleepingHR)).toEqual([51]);
  });
  it("invalid calendar dates are skipped", () => {
    expect(normalizePolarRecharges([{ date: "2030-02-30", heart_rate_avg: 58 }], "t")).toEqual([]);
  });
});

describe("resolveDay (ported from tests/unit/test_wellness_resolve.py)", () => {
  it("polar wins, src recorded", () => {
    const d = resolveDay([raw("polar", { hrv: 60 }), raw("intervals", { hrv: 55, restingHR: 50 })])!;
    expect(d.vals).toEqual({ hrv: 60, restingHR: 50 });
    expect(d.src).toEqual({ hrv: "polar", restingHR: "intervals" });
  });
  it("falls back when polar is missing", () => {
    expect(resolveDay([raw("intervals", { hrv: 55 })])!.src.hrv).toBe("intervals");
  });
  it("out of bounds rejected, falls back", () => {
    const d = resolveDay([raw("polar", { hrv: 400 }), raw("intervals", { hrv: 55, restingHR: 123 })])!;
    expect(d.vals).toEqual({ hrv: 55 });
    expect(d.rejected.hrv[0]).toEqual({ value: 400, source: "polar", reason: "outside 5-250" });
    expect(d.rejected.restingHR).toEqual([{ value: 123, source: "intervals", reason: "outside 30-100" }]);
  });
  it("zero steps = not worn", () => {
    expect(resolveDay([raw("polar", { steps: 0 }), raw("intervals", { steps: 8000 })])!.vals.steps).toBe(8000);
  });
  it("non-numbers and NaN rejected", () => {
    const d = resolveDay([raw("polar", { hrv: "n/a", sleepScore: Number.NaN })])!;
    expect(d.rejected.hrv[0].reason).toBe("not a number");
    expect(d.rejected.sleepScore[0].reason).toBe("not a number");
  });
  it("vo2max and restingHR only from intervals", () => {
    expect(resolveDay([raw("polar", { vo2max: 50, restingHR: 45 })])).toBeNull();
  });
  it("ansCharge and rechargeStatus bounds", () => {
    expect(resolveDay([raw("polar", { ansCharge: 15, rechargeStatus: 7 })])!.vals).toEqual({});
  });
  it("nothing at all → null", () => {
    expect(resolveDay([])).toBeNull();
  });
  it("catalogue covers priority and bounds", () => {
    for (const f of [...Object.keys(DEFAULT_PRIORITY), ...Object.keys(BOUNDS)]) expect(FIELDS).toHaveProperty(f);
  });
});

describe("hrvNormal", () => {
  const nights = (n: number, from = "2030-01-01") =>
    Array.from({ length: n }, (_, i) => ({ day: new Date(Date.parse(from) + i * 864e5).toISOString().slice(0, 10), hrv: 50 + i }));
  it("building below 7 nights", () => {
    expect(hrvNormal(nights(3), "2030-01-04")).toEqual({ state: "building", nights: 3, need: 7, today: null });
  });
  it("median of the 28 nights before the day, delta vs today", () => {
    const days = [...nights(10), { day: "2030-01-11", hrv: 70 }];
    expect(hrvNormal(days, "2030-01-11")).toEqual({ state: "ready", nights: 10, median: 54.5, today: 70, delta: 15.5 });
  });
  it("ignores nights older than 28 days and missing hrv", () => {
    const days = [{ day: "2029-11-01", hrv: 999 }, ...nights(7, "2030-01-01"), { day: "2030-01-08", hrv: null }];
    expect(hrvNormal(days, "2030-01-09")).toMatchObject({ state: "ready", nights: 7, median: 53 });
  });
});

describe("normalOf", () => {
  const days = (field: string, vals: (number | null)[], end = "2026-12-09") =>
    vals.map((v, i) => {
      const d = new Date(Date.parse(`${end}T00:00:00Z`) - (vals.length - 1 - i) * 864e5).toISOString().slice(0, 10);
      return v == null ? { day: d } : { day: d, [field]: v };
    });

  it("is the median of the prior values of any field, today excluded", () => {
    const n = normalOf(days("restingHR", [50, 52, 54, 56, 58, 60, 62, 99]), "restingHR", "2026-12-09");
    expect(n).toEqual({ state: "ready", nights: 7, median: 56, today: 99, delta: 43 });
  });
  it("skips missing nights and stays building under 7", () => {
    const n = normalOf(days("breathingRate", [14, null, 14.2, 14.4, null, 14.1, 14.3, 14.0]), "breathingRate", "2026-12-09");
    expect(n).toEqual({ state: "building", nights: 5, need: 7, today: 14 });
  });
  it("only looks 28 calendar days back", () => {
    const old = { day: "2026-11-01", sleepSecs: 1 };
    const n = normalOf([old, ...days("sleepSecs", [25000, 25000, 25000, 25000, 25000, 25000, 25000, 26000])], "sleepSecs", "2026-12-09");
    expect(n.state === "ready" && n.median).toBe(25000);
  });
  it("hrvNormal is normalOf(hrv)", () => {
    const d = days("hrv", [50, 52, 54, 56, 58, 60, 62, 63]);
    expect(hrvNormal(d, "2026-12-09")).toEqual(normalOf(d, "hrv", "2026-12-09"));
  });
});
