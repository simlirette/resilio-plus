import { afterEach, describe, expect, it, vi } from "vitest";

const KEYS = ["HYROX_SUPABASE_URL", "HYROX_SERVICE_ROLE_KEY", "HYROX_ATHLETE_EMAIL", "HYROX_ATHLETE_NAME"] as const;

vi.mock("node:fs", async (orig) => ({ ...(await orig<typeof import("node:fs")>()), existsSync: () => false }));

afterEach(() => { for (const k of KEYS) delete process.env[k]; });

describe("loadConfig", () => {
  it("takes the environment when no secrets file is there", async () => {
    Object.assign(process.env, { HYROX_SUPABASE_URL: "http://127.0.0.1:54321", HYROX_SERVICE_ROLE_KEY: "k", HYROX_ATHLETE_EMAIL: "a@b.c" });
    const { loadConfig } = await import("./config");
    expect(loadConfig()).toEqual({ url: "http://127.0.0.1:54321", serviceKey: "k", email: "a@b.c", name: "Athlete" });
  });

  it("names every missing field instead of failing later", async () => {
    process.env.HYROX_SUPABASE_URL = "http://127.0.0.1:54321";
    const { loadConfig } = await import("./config");
    expect(() => loadConfig()).toThrow(/serviceKey, email/);
  });
});
