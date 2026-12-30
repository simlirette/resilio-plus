import { beforeEach, describe, expect, it, vi } from "vitest";
import { CACHE_KEY, FITNESS_DAYS, loadCache, readFitness, saveCache } from "./fitnessdata";

// Vitest runs in node: an in-memory localStorage.
const mem = new Map<string, string>();
vi.stubGlobal("localStorage", {
  getItem: (k: string) => mem.get(k) ?? null, setItem: (k: string, v: string) => void mem.set(k, v), clear: () => mem.clear(),
});

function fakeClient(tables: Record<string, unknown>, err: Record<string, unknown> = {}) {
  const calls: string[] = [];
  const q = (t: string) => {
    const b: any = {
      select: (c: string) => { calls.push(`select ${t} ${c}`); return b; },
      gte: (c: string, v: string) => { calls.push(`gte ${t} ${c} ${v}`); return b; },
      order: () => b, limit: () => b,
      maybeSingle: () => Promise.resolve({ data: tables[t] ?? null, error: err[t] ?? null }),
      then: (ok: any) => Promise.resolve({ data: tables[t] ?? [], error: err[t] ?? null }).then(ok),
    };
    return b;
  };
  return { calls, from: (t: string) => q(t) } as any;
}

const ROW = { day: "2026-12-20", vdot: 46, confidence: "medium", source: "coach_estimate", race_distance: "10k", race_time_s: 2665, max_hr: 196, max_hr_day: "2026-12-06" };

describe("fitnessdata", () => {
  beforeEach(() => localStorage.clear());

  it("reads the fitness rows of the last 400 days, every body weight and the birthday", async () => {
    const c = fakeClient({
      fitness_inputs: [ROW], body_weights: [{ day: "2026-12-20", kg: "80.00" }], athlete_profile: { birth_date: "2002-05-01" },
    });
    const f = await readFitness(c, "2026-12-27");
    expect(FITNESS_DAYS).toBe(400);
    expect(c.calls).toContain("gte fitness_inputs day 2025-11-22");
    expect(f.rows).toEqual([{ ...ROW, vo2max: null }]);
    expect(f.weights).toEqual([{ day: "2026-12-20", kg: 80 }]); // numeric comes back as text
    expect(f.birth).toBe("2002-05-01");
  });

  it("a Garmin-only day keeps its empty running estimate empty, never 0", async () => {
    const g = { day: "2026-12-25", vdot: null, confidence: null, source: null, race_distance: null, race_time_s: null, max_hr: null, max_hr_day: null, vo2max: "46.0" };
    const f = await readFitness(fakeClient({ fitness_inputs: [g] }), "2026-12-27");
    expect(f.rows[0]).toMatchObject({ vdot: null, vo2max: 46 });
  });

  it("has no birthday and no weights before the Profile is filled in", async () => {
    const f = await readFitness(fakeClient({ fitness_inputs: [] }), "2026-12-27");
    expect(f).toMatchObject({ rows: [], weights: [], birth: null });
  });

  it("throws on a read error (caller keeps the cache)", async () => {
    await expect(readFitness(fakeClient({}, { fitness_inputs: new Error("offline") }), "2026-12-27")).rejects.toThrow("offline");
    await expect(readFitness(fakeClient({}, { athlete_profile: new Error("offline") }), "2026-12-27")).rejects.toThrow("offline");
  });

  it("cache round-trip; bad JSON = no cache", () => {
    saveCache({ rows: [], weights: [], birth: null, readAt: "t" });
    expect(loadCache()).toEqual({ rows: [], weights: [], birth: null, readAt: "t" });
    localStorage.setItem(CACHE_KEY, "{");
    expect(loadCache()).toBeNull();
  });
});
