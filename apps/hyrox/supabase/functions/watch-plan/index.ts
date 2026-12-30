// GET /functions/v1/watch-plan: the next 3 days for the Garmin watch (docs/watch-api.md).
// verify_jwt = false (config.jsonc): the watch sends X-Watch-Token, checked against watch_tokens.
import { createClient } from "npm:@supabase/supabase-js@2";
import { handlePlan, lastBySteps, resultsFromLog, zoneAt, type HyroxPayload, type PlanDeps, type PlannedRow, type ResultLog, type ZoneChange } from "../_shared/watch.ts";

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
    async timezone(a, atMs) {
      const { data } = await db.from("athletes").select("timezone,time_zones").eq("id", a).maybeSingle();
      const z = data as { timezone?: string; time_zones?: ZoneChange[] | null } | null;
      return zoneAt(z?.time_zones, z?.timezone ?? "Europe/Prague", atMs);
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
    // `ls`: derived from the athlete's done HYROX logs (phone + watch), newest 60.
    async lastActuals(a) {
      const { data } = await db.from("session_logs").select("id,date,kind,status,deleted,source,started_at,payload,planned_session_id")
        .eq("athlete_id", a).eq("kind", "hyrox").eq("status", "done").eq("deleted", false).order("date", { ascending: false }).limit(60);
      const logs = (data ?? []) as (ResultLog & { planned_session_id: string | null })[];
      const ids = [...new Set(logs.filter((l) => l.source === "watch" && l.planned_session_id).map((l) => l.planned_session_id!))];
      const plans = new Map<string, HyroxPayload>();
      if (ids.length) {
        const { data: rows } = await db.from("plan_sessions").select("id,payload").eq("athlete_id", a).in("id", ids);
        for (const r of (rows ?? []) as { id: string; payload: HyroxPayload }[]) plans.set(r.id, r.payload);
      }
      return lastBySteps(logs.flatMap((l) => resultsFromLog(l, l.planned_session_id ? plans.get(l.planned_session_id) : null)));
    },
  };
  try {
    const out = await handlePlan(req.headers.get("x-watch-token"), deps);
    return json(out.status, out.body);
  } catch (e) {
    console.error("watch-plan", e);
    return json(500, { ok: false, error: "server", message: "Could not build the plan." });
  }
});
