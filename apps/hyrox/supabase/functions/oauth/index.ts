// `oauth` Edge Function: where Polar and Strava send the phone back after the athlete approves (part C of
// docs/design/hyrox-ui/scores/phase-4-connections.md). Deployed with --no-verify-jwt: Safari doesn't carry the app's
// login, so the one-time `state` (stored hashed by `connections`) is what names the athlete. Core in _shared/oauth.ts.
//
//   GET /functions/v1/oauth/polar?code&state     → 302 to <app>/?signin=polar&result=ok|cancelled|expired|failed
//   GET /functions/v1/oauth/strava?code&state&scope → same, plus result=scope when a box was unticked
//
// Function secrets: POLAR_CLIENT_ID / POLAR_CLIENT_SECRET, STRAVA_CLIENT_ID / STRAVA_CLIENT_SECRET. Logs one short
// line per refusal, never a code, a token or a secret.
import { createClient } from "npm:@supabase/supabase-js@2";
import { PROD_APP, PROVIDERS, credsFrom, oauthCallback, type StateRow } from "../_shared/oauth.ts";

Deno.serve(async (req) => {
  if (req.method !== "GET") return new Response("GET only", { status: 405 });
  const url = Deno.env.get("SUPABASE_URL")!;
  const admin = createClient(url, Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")!);
  const u = new URL(req.url);
  const provider = u.pathname.replace(/\/+$/, "").split("/").pop() ?? "";

  const location = await oauthCallback(provider, u.searchParams, {
    supabaseUrl: url,
    creds: credsFrom((k) => Deno.env.get(k)),
    fetch,
    now: () => new Date(),
    async useState(hash) {
      const { data, error } = await admin.from("oauth_states").update({ used_at: new Date().toISOString() })
        .eq("state_hash", hash).is("used_at", null).select("athlete_id,provider,expires_at,return_to").maybeSingle();
      if (error) throw new Error("read");
      return (data as StateRow | null) ?? null;
    },
    polar: {
      async save(athleteId, rec) {
        const { error } = await admin.from("polar_tokens").upsert({ athlete_id: athleteId, ...rec }, { onConflict: "athlete_id" });
        if (error) throw new Error("write");
      },
      async fresh(athleteId) {
        await admin.from("wellness_sync_state").update({ last_error: null, last_attempt_at: null })
          .eq("athlete_id", athleteId).eq("source", "polar");
      },
    },
    strava: {
      async claim(athleteId, owner) {
        const { data, error } = await admin.rpc("strava_token_claim", { p_athlete: athleteId, p_owner: owner, p_seconds: 30 });
        if (error) throw new Error("claim");
        return ((data as unknown[] | null) ?? []).length > 0;
      },
      async save(athleteId, owner, t) {
        const { data, error } = await admin.rpc("strava_token_save",
          { p_athlete: athleteId, p_owner: owner, p_refresh: t.refresh_token, p_access: t.access_token, p_expires: t.expires_at });
        if (error) throw new Error("save");
        return data === true;
      },
      async put(athleteId, t) {
        const { data, error } = await admin.rpc("strava_token_put",
          { p_athlete: athleteId, p_refresh: t.refresh_token, p_access: t.access_token, p_expires: t.expires_at, p_only_if_missing: true });
        if (error) throw new Error("put");
        return data === true;
      },
      async exists(athleteId) {
        const { count, error } = await admin.from("strava_tokens").select("athlete_id", { count: "exact", head: true }).eq("athlete_id", athleteId);
        if (error) throw new Error("read");
        return (count ?? 0) > 0;
      },
    },
    sleep: (ms) => new Promise((r) => setTimeout(r, ms)),
    log: (line) => console.log(line),
  }).catch(() => {
    console.log(`oauth ${provider}: store unreachable`);
    return `${PROD_APP}/?signin=${(PROVIDERS as readonly string[]).includes(provider) ? provider : "app"}&result=failed`;
  });
  return new Response(null, { status: 302, headers: { Location: location, "Cache-Control": "no-store", "Referrer-Policy": "no-referrer" } });
});
