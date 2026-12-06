// Coach-side config for the HYROX app scripts: config/secrets.local.yaml → hyrox_app, env overrides.
// Holds the secret (service-role) key: these scripts run on this machine only, never in the browser.
import { createClient, type SupabaseClient } from "@supabase/supabase-js";
import { existsSync, readFileSync } from "node:fs";
import { dirname, join, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { parse as parseYaml } from "yaml";

export const ROOT = resolve(dirname(fileURLToPath(import.meta.url)), "..", "..", "..");

export interface Config { url: string; serviceKey: string; email: string; name: string }

export function loadConfig(path?: string): Config {
  const file = path ?? join(ROOT, "config", "secrets.local.yaml");
  const y = existsSync(file) ? (parseYaml(readFileSync(file, "utf8"))?.hyrox_app ?? {}) : {};
  const cfg = {
    url: process.env.HYROX_SUPABASE_URL ?? y.supabase_url,
    serviceKey: process.env.HYROX_SERVICE_ROLE_KEY ?? y.service_role_key,
    email: process.env.HYROX_ATHLETE_EMAIL ?? y.athlete_email,
    name: process.env.HYROX_ATHLETE_NAME ?? y.athlete_name ?? "Athlete",
  };
  const missing = Object.entries(cfg).filter(([, v]) => !v).map(([k]) => k);
  if (missing.length) throw new Error(`Missing config (hyrox_app in config/secrets.local.yaml): ${missing.join(", ")}`);
  return cfg as Config;
}

export const adminClient = (cfg: Config): SupabaseClient =>
  createClient(cfg.url, cfg.serviceKey, { auth: { persistSession: false, autoRefreshToken: false } });

/** The auth user id for an email, or null. */
export async function findUserId(db: SupabaseClient, email: string): Promise<string | null> {
  for (let page = 1; ; page++) {
    const { data, error } = await db.auth.admin.listUsers({ page, perPage: 200 });
    if (error) throw new Error(`list users: ${error.message}`);
    const hit = data.users.find((u) => u.email?.toLowerCase() === email.toLowerCase());
    if (hit) return hit.id;
    if (data.users.length < 200) return null;
  }
}
