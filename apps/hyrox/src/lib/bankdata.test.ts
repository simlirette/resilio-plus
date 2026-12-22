// src/lib/bankdata.test.ts
import { beforeEach, describe, expect, it, vi } from "vitest";
import { BANK_CACHE_KEY, fetchBank, loadBankCache, saveBankCache } from "./bankdata";
import type { BankRow } from "./bank";

const mem = new Map<string, string>();
vi.stubGlobal("localStorage", {
  getItem: (k: string) => mem.get(k) ?? null, setItem: (k: string, v: string) => void mem.set(k, v),
  removeItem: (k: string) => void mem.delete(k), clear: () => mem.clear(),
});

const row = (i: number): BankRow => ({ id: `b_${i}`, name: `Ex ${i}`, aliases: [], primary_muscle: null, other_muscles: [], equipment: [], kind: "strength" });

function fakeClient(total: number, error: string | null = null) {
  const calls: [number, number][] = [];
  return {
    calls,
    from: (t: string) => ({
      select: () => ({
        order: () => ({
          range: async (a: number, b: number) => {
            expect(t).toBe("exercise_bank");
            calls.push([a, b]);
            if (error) return { data: null, error: { message: error } };
            return { data: Array.from({ length: Math.max(0, Math.min(b, total - 1) - a + 1) }, (_, i) => row(a + i)), error: null };
          },
        }),
      }),
    }),
  };
}

describe("fetchBank", () => {
  it("pages until a short page", async () => {
    const c = fakeClient(1500);
    const rows = await fetchBank(c as never);
    expect(rows).toHaveLength(1500);
    expect(c.calls).toEqual([[0, 999], [1000, 1999]]);
  });
  it("throws on an error", async () => {
    await expect(fetchBank(fakeClient(0, "boom") as never)).rejects.toThrow("boom");
  });
});

describe("bank cache", () => {
  beforeEach(() => localStorage.clear());
  it("round-trips and ignores a broken cache", () => {
    expect(loadBankCache()).toBeNull();
    saveBankCache([row(1)]);
    expect(loadBankCache()?.map((r) => r.id)).toEqual(["b_1"]);
    localStorage.setItem(BANK_CACHE_KEY, "{");
    expect(loadBankCache()).toBeNull();
  });
});
