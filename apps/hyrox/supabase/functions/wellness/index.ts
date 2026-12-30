// `wellness` Edge Function: fetch Polar AccessLink + Intervals.icu, resolve, store (logic in
// ../_shared/wellness.ts). Deployed with verify_jwt false; authenticates itself:
//   x-cron-secret == WELLNESS_CRON_SECRET → every athlete with a polar_tokens row (privileged); also the Garmin
//     VO2max of every athlete with a Garmin key (../_shared/garmin.ts, the morning schedule of phase 4 part B)
//   Bearer <service role key>, body.athlete_id → that athlete (privileged; coach CLI)
//   Bearer <user JWT> → the caller's athlete (throttled to 15 min)
// Function secrets: WELLNESS_CRON_SECRET, INTERVALS_ICU_API_KEY, INTERVALS_ICU_ATHLETE_ID.
import { createClient, type SupabaseClient } from "npm:@supabase/supabase-js@2";
import { runWellness, type DayRow, type RawRow, type StateRow, type WellnessRequest, type WellnessStore } from "../_shared/wellness.ts";
import { garminSync, type GarminKeyRow, type GarminStore } from "../_shared/garmin.ts";

const CORS = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Headers": "authorization, x-client-info, apikey, content-type",
  "Access-Control-Allow-Methods": "POST, OPTIONS",
};
const json = (status: number, body: unknown) =>
  new Response(JSON.stringify(body), { status, headers: { ...CORS, "Content-Type": "application/json" } });

function storeFor(admin: SupabaseClient, athleteId: string): WellnessStore {
  const fail = (what: string, e: { message: string } | null) => { if (e) throw new Error(`${what}: db error`); };
  return {
    async polarToken() {
      const { data, error } = await admin.from("polar_tokens").select("access_token").eq("athlete_id", athleteId).maybeSingle();
      fail("token", error);
      return (data as { access_token: string } | null)?.access_token ?? null;
    },
    async state() {
      const { data, error } = await admin.from("wellness_sync_state").select("source,last_attempt_at,last_success_at,last_error").eq("athlete_id", athleteId);
      fail("state", error);
      return (data ?? []) as StateRow[];
    },
    async upsertRaw(rows: RawRow[]) {
      const { error } = await admin.from("wellness_raw").upsert(rows.map((r) => ({ athlete_id: athleteId, ...r })), { onConflict: "athlete_id,source,day,grp" });
      fail("raw", error);
    },
    async rawFor(days) {
      // Hosted PostgREST caps a response (max_rows 1000): page with a stable order.
      const PAGE = 1000;
      const read = async (inDays: string[] | null) => {
        const out: RawRow[] = [];
        for (let from = 0; ; from += PAGE) {
          let q = admin.from("wellness_raw").select("source,day,grp,vals,provider_id,device,fetched_at").eq("athlete_id", athleteId);
          if (inDays) q = q.in("day", inDays);
          const { data, error } = await q.order("day").order("source").order("grp").range(from, from + PAGE - 1);
          fail("raw read", error);
          const page = (data ?? []) as RawRow[];
          out.push(...page);
          if (page.length < PAGE) return out;
        }
      };
      if (days === "all") return read(null);
      const out: RawRow[] = [];
      for (let i = 0; i < days.length; i += 200) out.push(...await read(days.slice(i, i + 200)));
      return out;
    },
    async upsertDays(rows: DayRow[]) {
      for (let i = 0; i < rows.length; i += 500) {
        const { error } = await admin.from("wellness_days").upsert(rows.slice(i, i + 500).map((r) => ({ athlete_id: athleteId, ...r })), { onConflict: "athlete_id,day" });
        fail("days", error);
      }
    },
    async saveState(row: StateRow) {
      const { error } = await admin.from("wellness_sync_state").upsert({ athlete_id: athleteId, ...row }, { onConflict: "athlete_id,source" });
      fail("state save", error);
    },
  };
}

function garminStoreFor(admin: SupabaseClient, athleteId: string): GarminStore {
  const keys = () => admin.from("provider_keys");
  return {
    async getKey() {
      const { data, error } = await keys().select("secret,last_ok_at,last_error_kind").eq("athlete_id", athleteId).eq("provider", "garmin").maybeSingle();
      if (error) throw new Error("garmin key: db error");
      return (data as GarminKeyRow | null) ?? null;
    },
    async saveKey() { throw new Error("not used by the morning sync"); },
    async markOk(now) { await keys().update({ last_ok_at: now, last_error_kind: null }).eq("athlete_id", athleteId).eq("provider", "garmin"); },
    async markError(kind) { await keys().update({ last_error_kind: kind }).eq("athlete_id", athleteId).eq("provider", "garmin"); },
    async deleteKey() { throw new Error("not used by the morning sync"); },
    async upsertVo2(rows) {
      const now = new Date().toISOString();
      const { error } = await admin.from("fitness_inputs").upsert(
        rows.map((r) => ({ athlete_id: athleteId, day: r.day, vo2max: r.vo2max, updated_at: now })), { onConflict: "athlete_id,day" });
      if (error) throw new Error("garmin vo2max: db error");
    },
  };
}

/** Garmin VO2max for every athlete with a key. Never fails the wellness run: a problem is kept on the key row. */
async function garminMorning(admin: SupabaseClient): Promise<void> {
  const { data } = await admin.from("provider_keys").select("athlete_id").eq("provider", "garmin");
  for (const { athlete_id } of (data ?? []) as { athlete_id: string }[]) {
    try { await garminSync({ fetch, store: garminStoreFor(admin, athlete_id), now: () => new Date() }); } catch { /* next morning */ }
  }
}

Deno.serve(async (req) => {
  if (req.method === "OPTIONS") return new Response("ok", { headers: CORS });
  if (req.method !== "POST") return json(405, { error: "method", message: "POST only." });
  const url = Deno.env.get("SUPABASE_URL")!;
  const serviceKey = Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")!;
  const admin = createClient(url, serviceKey);
  let body: WellnessRequest & { athlete_id?: string } = {};
  try { body = await req.json(); } catch { body = {}; }

  const cronSecret = Deno.env.get("WELLNESS_CRON_SECRET") ?? "";
  const auth = req.headers.get("Authorization") ?? "";
  let athletes: string[] = [];
  let privileged = false;
  if (cronSecret && req.headers.get("x-cron-secret") === cronSecret) {
    const { data } = await admin.from("polar_tokens").select("athlete_id");
    athletes = ((data ?? []) as { athlete_id: string }[]).map((r) => r.athlete_id);
    privileged = true;
    await garminMorning(admin);
  } else if (auth === `Bearer ${serviceKey}`) {
    if (!body.athlete_id) return json(400, { error: "bad_request", message: "athlete_id required." });
    athletes = [body.athlete_id];
    privileged = true;
  } else {
    const user = createClient(url, Deno.env.get("SUPABASE_ANON_KEY")!, { global: { headers: { Authorization: auth } } });
    const { data: me } = await user.auth.getUser();
    if (!me?.user) return json(401, { error: "auth", message: "Sign in first." });
    const { data: athlete } = await user.from("athletes").select("id").maybeSingle();
    if (!athlete) return json(403, { error: "auth", message: "This login is not linked to an athlete." });
    athletes = [(athlete as { id: string }).id];
  }

  const key = Deno.env.get("INTERVALS_ICU_API_KEY") ?? "";
  const iid = Deno.env.get("INTERVALS_ICU_ATHLETE_ID") ?? "";
  const results: unknown[] = [];
  for (const id of athletes) {
    const out = await runWellness({ force: body.force, rebuild: body.rebuild }, {
      fetch, now: () => new Date(), store: storeFor(admin, id), intervals: key && iid ? { key, athleteId: iid } : null,
    }, { privileged });
    if (athletes.length === 1) return json(out.status, out.body);
    results.push({ athlete_id: id, ...(out.body as object) });
  }
  return json(200, { athletes: results });
});
