import { describe, expect, it } from "vitest";
import { log } from "./fixtures";
import { logMeta } from "./logview";
import { hashCode, makeCode, usedText } from "./watchcodes";

describe("watch codes", () => {
  it("makeCode: >= 32 URL-safe characters, different each time", () => {
    const a = makeCode(), b = makeCode();
    expect(a).toMatch(/^[A-Za-z0-9_-]{43}$/);
    expect(a).not.toBe(b);
  });
  it("hashCode is the sha-256 hex the functions compare", async () => {
    expect(await hashCode("abc")).toBe("ba7816bf8f01cfea414140de5dae2223b00361a396177a9cb410ff61f20015ad");
  });
  it("usedText", () => {
    const f = (s: string) => s.slice(0, 10);
    expect(usedText({ last_used_at: null, revoked_at: null }, f)).toBe("Never used");
    expect(usedText({ last_used_at: "2026-12-02T10:00:00Z", revoked_at: null }, f)).toBe("Last used 2026-12-02");
    expect(usedText({ last_used_at: "2026-12-02T10:00:00Z", revoked_at: "2026-12-03T10:00:00Z" }, f)).toBe("Revoked 2026-12-03");
  });
  it("a watch log row reads steps, not stations", () => {
    const l = log({ kind: "hyrox", source: "watch", status: "done", rpe: 7, payload: { steps: [{ i: 0, k: "run", s: 262 }, { i: 1, k: "stn", s: 240 }] } });
    expect(logMeta(l)).toContain("2 steps");
    expect(logMeta(l)).toContain("RPE 7");
  });
});
