// `strava` Edge Function: the app's only way to Strava. Secrets (Supabase function secrets):
// STRAVA_CLIENT_ID, STRAVA_CLIENT_SECRET, STRAVA_REFRESH_TOKEN (seed; the rotated token lives in
// public.strava_tokens, service role only). The caller must be signed in and linked to an athlete.
//
//   POST { action: "runs", days: 3 }              → { runs: RunSummary[] }
//   POST { action: "run", id, log_id? }           → { run: RunDetail }   (409 when attached elsewhere)
import { createClient } from "npm:@supabase/supabase-js@2";
import { handle, type Request as StravaRequest, type TokenRow } from "./lib.ts";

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

  const clientId = Deno.env.get("STRAVA_CLIENT_ID") ?? "";
  const clientSecret = Deno.env.get("STRAVA_CLIENT_SECRET") ?? "";
  const seed = Deno.env.get("STRAVA_REFRESH_TOKEN") ?? "";
  if (!clientId || !clientSecret) return json(503, { error: "strava_not_configured", message: "Strava is not set up on the server yet." });

  let body: StravaRequest;
  try { body = await req.json(); } catch { return json(400, { error: "bad_request", message: "JSON body expected." }); }

  const out = await handle(body, {
    fetch, nowS: () => Math.floor(Date.now() / 1000), clientId, clientSecret,
    async getToken() {
      const { data } = await admin.from("strava_tokens").select("refresh_token,access_token,expires_at").eq("athlete_id", athleteId).maybeSingle();
      if (data) return data as TokenRow;
      return seed ? { refresh_token: seed, access_token: null, expires_at: null } : null;
    },
    async saveToken(t) {
      const { error } = await admin.from("strava_tokens").upsert({ athlete_id: athleteId, ...t, updated_at: new Date().toISOString() });
      if (error) throw new Error(`save token: ${error.message}`);
    },
    async attached() {
      const { data } = await user.from("session_logs").select("id,payload->>strava_id").eq("source", "strava").eq("deleted", false);
      const out: Record<string, string> = {};
      for (const r of (data ?? []) as { id: string; strava_id: string | null }[]) if (r.strava_id) out[r.strava_id] = r.id;
      return out;
    },
  });
  return json(out.status, out.body);
});
