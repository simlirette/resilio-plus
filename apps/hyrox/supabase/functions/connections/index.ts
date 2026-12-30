// `connections` Edge Function: the Profile tab's "Apps and devices". Same auth as `strava`: the caller must be signed
// in and linked to an athlete. Token and key tables are read with the service role; nothing secret is returned.
//
//   POST { action: "status" }                → { polar: S, strava: S, garmin: S }
//   POST { action: "garmin_connect", key }   → tests the Garmin key (token + 90 days of VO2max), stores it only then
//   POST { action: "garmin_disconnect" }     → deletes the Garmin key (saved VO2max values stay)
//   POST { action: "signin_url", provider, return_to } → { url }: Polar's or Strava's sign-in address (one-time state)
//   POST { action: "disconnect", provider }  → deletes the Polar or Strava token (saved nights and runs stay)
//   S = { state: "connected" | "problem" | "none", last_success_at: string | null }
import { createClient } from "npm:@supabase/supabase-js@2";
import { handleConnections, type PolarStateRow } from "../_shared/connections.ts";
import { garminConnect, garminDisconnect, type GarminKeyRow, type GarminStore } from "../_shared/garmin.ts";
import { credsFrom, providerDisconnect, signinUrl } from "../_shared/oauth.ts";

const CORS = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Headers": "authorization, x-client-info, apikey, content-type",
  "Access-Control-Allow-Methods": "POST, OPTIONS",
};
const json = (status: number, body: unknown) =>
  new Response(JSON.stringify(body), { status, headers: { ...CORS, "Content-Type": "application/json" } });

Deno.serve(async (req) => {
  if (req.method === "OPTIONS") return new Response("ok", { headers: CORS });
  if (req.method !== "POST") return json(405, { error: "method", message: "POST only." });
  const url = Deno.env.get("SUPABASE_URL")!;
  const auth = req.headers.get("Authorization") ?? "";
  const user = createClient(url, Deno.env.get("SUPABASE_ANON_KEY")!, { global: { headers: { Authorization: auth } } });
  const admin = createClient(url, Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")!);
  const { data: me } = await user.auth.getUser();
  if (!me?.user) return json(401, { error: "auth", message: "Sign in first." });
  const { data: athlete } = await user.from("athletes").select("id").maybeSingle();
  if (!athlete) return json(403, { error: "auth", message: "This login is not linked to an athlete." });
  const athleteId = (athlete as { id: string }).id;
  let body: { action?: unknown; key?: unknown; provider?: unknown; return_to?: unknown };
  try { body = await req.json(); } catch { return json(400, { error: "bad_request", message: "JSON body expected." }); }

  const exists = async (table: string) => {
    const { count, error } = await admin.from(table).select("athlete_id", { count: "exact", head: true }).eq("athlete_id", athleteId);
    if (error) throw new Error("read");
    return (count ?? 0) > 0;
  };
  const store: GarminStore = {
    async getKey() {
      const { data, error } = await admin.from("provider_keys").select("secret,last_ok_at,last_error_kind")
        .eq("athlete_id", athleteId).eq("provider", "garmin").maybeSingle();
      if (error) throw new Error("read");
      return (data as GarminKeyRow | null) ?? null;
    },
    async saveKey(secret, now) {
      const { error } = await admin.from("provider_keys").upsert(
        { athlete_id: athleteId, provider: "garmin", secret, created_at: now, last_ok_at: now, last_error_kind: null },
        { onConflict: "athlete_id,provider" });
      if (error) throw new Error("write");
    },
    async markOk(now) {
      await admin.from("provider_keys").update({ last_ok_at: now, last_error_kind: null }).eq("athlete_id", athleteId).eq("provider", "garmin");
    },
    async markError(kind) {
      await admin.from("provider_keys").update({ last_error_kind: kind }).eq("athlete_id", athleteId).eq("provider", "garmin");
    },
    async deleteKey() {
      const { error } = await admin.from("provider_keys").delete().eq("athlete_id", athleteId).eq("provider", "garmin");
      if (error) throw new Error("write");
    },
    async upsertVo2(rows) {
      const now = new Date().toISOString();
      const { error } = await admin.from("fitness_inputs").upsert(
        rows.map((r) => ({ athlete_id: athleteId, day: r.day, vo2max: r.vo2max, updated_at: now })), { onConflict: "athlete_id,day" });
      if (error) throw new Error("write");
    },
  };
  try {
    const out = await handleConnections(body, {
      hasPolarToken: () => exists("polar_tokens"),
      hasStravaToken: () => exists("strava_tokens"),
      polarState: async () => {
        const { data, error } = await admin.from("wellness_sync_state").select("last_success_at,last_error")
          .eq("athlete_id", athleteId).eq("source", "polar").maybeSingle();
        if (error) throw new Error("read");
        return (data as PolarStateRow | null) ?? null;
      },
      garminKey: async () => {
        const row = await store.getKey();
        return row ? { last_ok_at: row.last_ok_at, last_error_kind: row.last_error_kind } : null;
      },
      now: () => new Date(),
    }, {
      connect: (req) => garminConnect(req, { fetch, store, now: () => new Date() }),
      disconnect: () => garminDisconnect(store),
      signin: (r) => signinUrl(r, {
        athleteId, supabaseUrl: url, creds: credsFrom((k) => Deno.env.get(k)), now: () => new Date(),
        async saveState(row) {
          // a day-old address is long dead: keep the table small
          await admin.from("oauth_states").delete().eq("athlete_id", athleteId).lt("created_at", new Date(Date.now() - 864e5).toISOString());
          const { error } = await admin.from("oauth_states").insert(row);
          if (error) throw new Error("write");
        },
      }),
      providerDisconnect: (r) => providerDisconnect(r, async (p) => {
        const { error } = await admin.from(p === "polar" ? "polar_tokens" : "strava_tokens").delete().eq("athlete_id", athleteId);
        if (error) throw new Error("write");
      }),
    });
    return json(out.status, out.body);
  } catch {
    return json(500, { error: "internal", message: "Could not reach your connections. Try again later." });
  }
});
