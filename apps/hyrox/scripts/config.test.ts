import { mkdtempSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, describe, expect, it, vi } from "vitest";

const KEYS = ["HYROX_SUPABASE_URL", "HYROX_SERVICE_ROLE_KEY", "HYROX_ATHLETE_EMAIL", "HYROX_ATHLETE_NAME"] as const;

// No secrets file by default; a test can let one real file through.
const exists = vi.hoisted(() => ({ allow: null as string | null }));
vi.mock("node:fs", async (orig) => {
  const fs = await orig<typeof import("node:fs")>();
  return { ...fs, existsSync: (p: string) => p === exists.allow && fs.existsSync(p) };
});

afterEach(() => { for (const k of KEYS) delete process.env[k]; exists.allow = null; });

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

  it("reads the secrets file given as a path (a worktree reading the main checkout)", async () => {
    const file = join(mkdtempSync(join(tmpdir(), "hyrox-cfg-")), "app.yaml");
    writeFileSync(file, "hyrox_app:\n  supabase_url: http://127.0.0.1:54321\n  service_role_key: k\n  athlete_email: a@b.c\n  athlete_name: Sam\n");
    exists.allow = file;
    const { loadConfig } = await import("./config");
    expect(loadConfig(file)).toEqual({ url: "http://127.0.0.1:54321", serviceKey: "k", email: "a@b.c", name: "Sam" });
  });
});
