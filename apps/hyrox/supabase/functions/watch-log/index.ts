// POST /functions/v1/watch-log: one finished HYROX session from the Garmin watch (docs/watch-api.md).
// verify_jwt = false (config.jsonc): the watch sends X-Watch-Token, checked against watch_tokens.
import { createClient } from "npm:@supabase/supabase-js@2";
import { handleLog, MAX_LOG_BYTES, zoneAt, type LogDeps, type ZoneChange } from "../_shared/watch.ts";

const json = (status: number, body: unknown) =>
  new Response(JSON.stringify(body), { status, headers: { "Content-Type": "application/json" } });

Deno.serve(async (req) => {
  if (req.method !== "POST") return json(405, { ok: false, error: "method", message: "POST only." });
  const declared = Number(req.headers.get("content-length") ?? 0);
  // Too big to read: answer without buffering it (the token is not checked first, nothing is stored either way).
  if (declared > MAX_LOG_BYTES * 4) return json(413, { ok: false, error: "too_large", message: `Body over ${MAX_LOG_BYTES} bytes.` });
  const db = createClient(Deno.env.get("SUPABASE_URL")!, Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")!);
  const deps: LogDeps = {
    nowMs: () => Date.now(),
    log: (m) => console.warn(m),
    async findToken(hash) {
      const { data } = await db.from("watch_tokens").select("id,athlete_id,revoked_at").eq("token_hash", hash).maybeSingle();
      return data ?? null;
    },
    async touch(id) { await db.from("watch_tokens").update({ last_used_at: new Date().toISOString() }).eq("id", id); },
    async timezone(a, atMs) {
      const { data } = await db.from("athletes").select("timezone,time_zones").eq("id", a).maybeSingle();
      const z = data as { timezone?: string; time_zones?: ZoneChange[] | null } | null;
      return zoneAt(z?.time_zones, z?.timezone ?? "Europe/Prague", atMs);
    },
    async planned(a, sid) {
      const { data } = await db.from("plan_sessions").select("title").eq("athlete_id", a).eq("id", sid).maybeSingle();
      return data ?? null;
    },
    async existsByRid(a, rid) {
      const { data } = await db.from("session_logs").select("id").eq("athlete_id", a).eq("rid", rid).maybeSingle();
      return !!data;
    },
    async existsById(a, id) {
      const { data } = await db.from("session_logs").select("id").eq("athlete_id", a).eq("id", id).maybeSingle();
      return !!data;
    },
    async insert(row) {
      const { data, error } = await db.from("session_logs").upsert(row, { onConflict: "athlete_id,rid", ignoreDuplicates: true }).select("id");
      if (error) throw new Error(error.message);
      return (data ?? []).length > 0;
    },
  };
  try {
    const out = await handleLog(req.headers.get("x-watch-token"), await req.text(), deps);
    return json(out.status, out.body);
  } catch (e) {
    console.error("watch-log", e);
    return json(500, { ok: false, error: "server", message: "Could not store the session." });
  }
});
