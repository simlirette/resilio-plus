import { describe, expect, it, vi } from "vitest";
import { connectGarmin, disconnectGarmin, disconnectProvider, readConnections, signinAddress } from "./profiledata";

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

describe("Polar and Strava sign-in calls", () => {
  it("asks for the sign-in address with the app's own address to come back to", async () => {
    const c = client(async () => ({ data: { url: "https://flow.polar.com/oauth2/authorization?state=s" }, error: null }));
    expect(await signinAddress(c, "polar", "https://hyrox-theta.vercel.app"))
      .toEqual({ ok: true, url: "https://flow.polar.com/oauth2/authorization?state=s" });
    expect(c.functions.invoke).toHaveBeenCalledWith("connections",
      { body: { action: "signin_url", provider: "polar", return_to: "https://hyrox-theta.vercel.app" } });
  });
  it("only an https address of the provider is opened", async () => {
    const c = client(async () => ({ data: { url: "javascript:alert(1)" }, error: null }));
    expect(await signinAddress(c, "strava", "o")).toEqual({ ok: false, message: "Could not reach Strava. Are you online?" });
  });
  it("not set up on the server: the function's words", async () => {
    const c = client(async () => httpError(503, { error: "not_configured", message: "Polar sign-in is not set up on the server yet." }));
    expect(await signinAddress(c, "polar", "o")).toEqual({ ok: false, message: "Polar sign-in is not set up on the server yet." });
  });
  it("disconnect returns the new status of that provider", async () => {
    const c = client(async () => ({ data: { strava: { state: "none", last_success_at: null } }, error: null }));
    expect(await disconnectProvider(c, "strava")).toEqual({ ok: true, conn: { state: "none", last_success_at: null } });
    expect(c.functions.invoke).toHaveBeenCalledWith("connections", { body: { action: "disconnect", provider: "strava" } });
    const off = client(async () => { throw new TypeError("Failed to fetch"); });
    expect(await disconnectProvider(off, "polar")).toEqual({ ok: false, message: "Could not reach Polar. Are you online?" });
  });
});
