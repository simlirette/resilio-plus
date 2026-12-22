import { describe, expect, it } from "vitest";
import type { SupabaseClient } from "@supabase/supabase-js";
import { supabaseRemote } from "./supabase";

const fakeClient = (error: { code: string; message: string } | null) =>
  ({ from: () => ({ upsert: async () => ({ data: null, error }) }) }) as unknown as SupabaseClient;
const row = { athlete_id: "a", id: "t_1", kind: "strength" as const, title: "Push A", payload: {}, deleted: false, updated_at: "2026-12-01T08:00:00.000Z" };

describe("upsertTemplates", () => {
  it("a missing session_templates table (before the migration) is reported (false), never thrown, so it never blocks the outbox", async () => {
    await expect(supabaseRemote(fakeClient({ code: "PGRST205", message: "not found" })).upsertTemplates([row])).resolves.toBe(false);
    await expect(supabaseRemote(fakeClient({ code: "42P01", message: "undefined table" })).upsertTemplates([row])).resolves.toBe(false);
    await expect(supabaseRemote(fakeClient(null)).upsertTemplates([row])).resolves.toBe(true);
  });

  it("any other error still fails the push (it is retried)", async () => {
    await expect(supabaseRemote(fakeClient({ code: "42501", message: "denied" })).upsertTemplates([row])).rejects.toThrow("denied");
  });
});
