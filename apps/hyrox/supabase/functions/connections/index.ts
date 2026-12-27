// `connections` Edge Function: the Profile tab's "Apps and devices" status (phase 2: status only, no connect or
// disconnect). Same auth as `strava`: the caller must be signed in and linked to an athlete. Token tables are read
// with the service role and only checked for a row; nothing from them is returned.
//
//   POST { action: "status" } → { polar: S, strava: S }
//   S = { state: "connected" | "problem" | "none", last_success_at: string | null }
import { createClient } from "npm:@supabase/supabase-js@2";
import { connectionStatus, type PolarStateRow } from "../_shared/connections.ts";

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
  let body: { action?: unknown };
  try { body = await req.json(); } catch { return json(400, { error: "bad_request", message: "JSON body expected." }); }

  const exists = async (table: string) => {
    const { count, error } = await admin.from(table).select("athlete_id", { count: "exact", head: true }).eq("athlete_id", athleteId);
    if (error) throw new Error("read");
    return (count ?? 0) > 0;
  };
  try {
    const out = await connectionStatus(body, {
      hasPolarToken: () => exists("polar_tokens"),
      hasStravaToken: () => exists("strava_tokens"),
      polarState: async () => {
        const { data, error } = await admin.from("wellness_sync_state").select("last_success_at,last_error")
          .eq("athlete_id", athleteId).eq("source", "polar").maybeSingle();
        if (error) throw new Error("read");
        return (data as PolarStateRow | null) ?? null;
      },
      now: () => new Date(),
    });
    return json(out.status, out.body);
  } catch {
    return json(500, { error: "internal", message: "Could not read the connections." });
  }
});
