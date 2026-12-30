import { describe, expect, it, vi } from "vitest";
import { connectGarmin, disconnectGarmin, readConnections } from "./profiledata";

const client = (impl: (name: string, o: { body: unknown }) => Promise<unknown>) => ({ functions: { invoke: vi.fn(impl) } }) as any;
const httpError = (status: number, body: unknown) => ({ data: null, error: { name: "FunctionsHttpError", context: new Response(JSON.stringify(body), { status }) } });

describe("Garmin calls", () => {
  it("connect sends the key once and returns the new status", async () => {
    const c = client(async () => ({ data: { garmin: { state: "connected", last_success_at: "t" } }, error: null }));
    expect(await connectGarmin(c, "k1")).toEqual({ ok: true, garmin: { state: "connected", last_success_at: "t" } });
    expect(c.functions.invoke).toHaveBeenCalledWith("connections", { body: { action: "garmin_connect", key: "k1" } });
  });
  it("a refused key: the function's own words", async () => {
    const c = client(async () => httpError(400, { error: "bad_key", message: "This key doesn't work. Create a new one and try again." }));
    expect(await connectGarmin(c, "k1")).toEqual({ ok: false, message: "This key doesn't work. Create a new one and try again." });
  });
  it("offline: plain words, never a raw error", async () => {
    const c = client(async () => { throw new TypeError("Failed to fetch"); });
    expect(await disconnectGarmin(c)).toEqual({ ok: false, message: "Could not reach Garmin. Are you online?" });
  });
  it("status from a function not yet updated: Garmin reads as not connected", async () => {
    const c = client(async () => ({ data: { polar: { state: "none", last_success_at: null }, strava: { state: "none", last_success_at: null } }, error: null }));
    expect((await readConnections(c))?.garmin).toEqual({ state: "none", last_success_at: null });
  });
});
