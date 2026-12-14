import { beforeEach, describe, expect, it, vi } from "vitest";
import { CACHE_KEY, WINDOW_DAYS, loadCache, readWellness, refreshWellness, saveCache } from "./wellnessdata";

// Vitest runs in node: an in-memory localStorage.
const mem = new Map<string, string>();
vi.stubGlobal("localStorage", {
  getItem: (k: string) => mem.get(k) ?? null, setItem: (k: string, v: string) => void mem.set(k, v), clear: () => mem.clear(),
});

function fakeClient(days: unknown[], states: unknown[], err: unknown = null) {
  const calls: string[] = [];
  const q = (data: unknown[]) => {
    const b: any = { select: () => b, gte: (c: string, v: string) => { calls.push(`gte ${c} ${v}`); return b; },
      order: () => b, then: (ok: any) => Promise.resolve({ data, error: err }).then(ok) };
    return b;
  };
  return { calls, from: (t: string) => { calls.push(`from ${t}`); return q(t === "wellness_days" ? days : states); },
    functions: { invoke: vi.fn(async () => ({ data: null, error: new Error("boom") })) } } as any;
}

describe("wellnessdata", () => {
  beforeEach(() => localStorage.clear());
  it("reads 120 days and the sync state", async () => {
    const c = fakeClient([{ day: "2026-12-09", vals: { hrv: 60 }, src: {}, rejected: {}, resolved_at: "x" }], [{ source: "polar" }]);
    const w = await readWellness(c, "2026-12-09");
    expect(WINDOW_DAYS).toBe(120);
    expect(c.calls).toContain("gte day 2026-08-11");
    expect(w.days).toHaveLength(1);
    expect(w.states).toHaveLength(1);
  });
  it("throws on a read error (caller keeps the cache)", async () => {
    await expect(readWellness(fakeClient([], [], new Error("offline")), "2026-12-09")).rejects.toThrow("offline");
  });
  it("refresh never throws", async () => {
    const c = fakeClient([], []);
    await expect(refreshWellness(c)).resolves.toBeUndefined();
    expect(c.functions.invoke).toHaveBeenCalledWith("wellness", { body: {} });
  });
  it("cache round-trip; bad JSON = no cache", () => {
    saveCache({ days: [], states: [], readAt: "t" });
    expect(loadCache()).toEqual({ days: [], states: [], readAt: "t" });
    localStorage.setItem(CACHE_KEY, "{");
    expect(loadCache()).toBeNull();
  });
});
