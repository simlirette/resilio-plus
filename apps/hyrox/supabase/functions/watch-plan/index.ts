// GET /functions/v1/watch-plan: the next 3 days for the Garmin watch (docs/watch-api.md).
// verify_jwt = false (config.jsonc): the watch sends X-Watch-Token, checked against watch_tokens.
import { createClient } from "npm:@supabase/supabase-js@2";
import { handlePlan, type PlanDeps, type PlannedRow } from "../_shared/watch.ts";

const json = (status: number, body: unknown) =>
  new Response(JSON.stringify(body), { status, headers: { "Content-Type": "application/json" } });

Deno.serve(async (req) => {
  if (req.method !== "GET") return json(405, { ok: false, error: "method", message: "GET only." });
  const db = createClient(Deno.env.get("SUPABASE_URL")!, Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")!);
  const cols = "id,date,kind,title,time_of_day,payload";
  const deps: PlanDeps = {
    nowMs: () => Date.now(),
    log: (m) => console.warn(m),
    async findToken(hash) {
      const { data } = await db.from("watch_tokens").select("id,athlete_id,revoked_at").eq("token_hash", hash).maybeSingle();
      return data ?? null;
    },
    async touch(id) { await db.from("watch_tokens").update({ last_used_at: new Date().toISOString() }).eq("id", id); },
    async timezone(a) {
      const { data } = await db.from("athletes").select("timezone").eq("id", a).maybeSingle();
      return (data as { timezone?: string } | null)?.timezone ?? "Europe/Prague";
    },
    async sessionsInRange(a, from, to) {
      const { data, error } = await db.from("plan_sessions").select(cols).eq("athlete_id", a).gte("date", from).lte("date", to);
      if (error) throw new Error(error.message);
      return (data ?? []) as PlannedRow[];
    },
    async sessionsByIds(a, ids) {
      const { data, error } = await db.from("plan_sessions").select(cols).eq("athlete_id", a).in("id", ids);
      if (error) throw new Error(error.message);
      return (data ?? []) as PlannedRow[];
    },
    async overrides(a) {
      const { data } = await db.from("session_overrides").select("planned_session_id,new_date").eq("athlete_id", a).eq("deleted", false);
      return data ?? [];
    },
    async lastActuals() { return {}; }, // Phase I3: read from the station results
  };
  try {
    const out = await handlePlan(req.headers.get("x-watch-token"), deps);
    return json(out.status, out.body);
  } catch (e) {
    console.error("watch-plan", e);
    return json(500, { ok: false, error: "server", message: "Could not build the plan." });
  }
});
