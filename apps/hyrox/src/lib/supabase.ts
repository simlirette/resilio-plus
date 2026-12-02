// Supabase client (public URL + anon/publishable key only) and the Remote adapter used by sync.
import { createClient, type SupabaseClient } from "@supabase/supabase-js";
import { assemblePlan, type PlanMetaRow, type PlanSessionRow, type PlanWeekRow } from "./plan";
import type { Remote } from "./sync";
import type { SessionLog, SessionOverride } from "./types";

const url = import.meta.env.VITE_SUPABASE_URL as string | undefined;
const key = import.meta.env.VITE_SUPABASE_ANON_KEY as string | undefined;

export const supabaseConfigured = Boolean(url && key);

export const supabase: SupabaseClient = createClient(url ?? "http://127.0.0.1:54321", key ?? "missing-key", {
  auth: { persistSession: true, autoRefreshToken: true, detectSessionInUrl: true, storageKey: "hyrox-auth" },
});

const LOG_COLUMNS =
  "id,planned_session_id,date,kind,title,status,started_at,ended_at,rpe,notes,flag_for_coach,source,payload,deleted,updated_at";
const PAGE = 1000;

function check<T>(res: { data: T; error: { message: string } | null }): T {
  if (res.error) throw new Error(res.error.message);
  return res.data;
}

export function supabaseRemote(client: SupabaseClient = supabase): Remote {
  return {
    async upsertLogs(rows) {
      check(await client.from("session_logs").upsert(rows, { onConflict: "athlete_id,id" }));
    },
    async upsertOverrides(rows) {
      check(await client.from("session_overrides").upsert(rows, { onConflict: "athlete_id,planned_session_id" }));
    },
    async insertFeedback(rows) {
      check(await client.from("app_feedback").upsert(rows, { onConflict: "id", ignoreDuplicates: true }));
    },
    async fetchAll() {
      const athlete = check(await client.from("athletes").select("id").limit(1).maybeSingle());
      if (!athlete) throw new Error("This login is not linked to an athlete.");
      const meta = check(await client.from("plan_meta").select("plan_id,goal,phases").maybeSingle()) as PlanMetaRow | null;
      let plan = null;
      if (meta) {
        const [weeks, sessions] = await Promise.all([
          client.from("plan_weeks").select("plan_id,week_number,phase,start_date,end_date,target_volume_km,is_recovery_week,notes").eq("plan_id", meta.plan_id),
          client.from("plan_sessions").select("id,plan_id,week_number,kind,payload").eq("plan_id", meta.plan_id),
        ]);
        plan = assemblePlan(meta, check(weeks) as PlanWeekRow[], check(sessions) as PlanSessionRow[]);
      }
      const logs: SessionLog[] = [];
      for (let from = 0; ; from += PAGE) {
        const page = check(await client.from("session_logs").select(LOG_COLUMNS).order("id").range(from, from + PAGE - 1)) as SessionLog[];
        logs.push(...page.map((l) => ({ ...l, notes: l.notes ?? "", payload: l.payload ?? {} })));
        if (page.length < PAGE) break;
      }
      const ov = await client.from("session_overrides").select("planned_session_id,new_date,moved_at,note,deleted,updated_at");
      // Before the run-actions migration reaches a database the table is missing: no moves yet, not an error.
      const missing = ov.error && (ov.error.code === "PGRST205" || ov.error.code === "42P01");
      const overrides = missing ? [] : (check(ov) as SessionOverride[]);
      return { athleteId: (athlete as { id: string }).id, plan, logs, overrides };
    },
  };
}
