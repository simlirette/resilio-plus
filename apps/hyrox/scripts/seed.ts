// One-off seed: creates the athlete's login + athlete row, loads the plan export, all Hevy
// workouts (source=hevy) and the v0 prototype logs if present. Idempotent (upserts).
//
//   pnpm --filter @resilio/hyrox seed            # reads config/secrets.local.yaml → hyrox_app
//   HYROX_SUPABASE_URL=… HYROX_SERVICE_ROLE_KEY=… HYROX_ATHLETE_EMAIL=… pnpm --filter @resilio/hyrox seed
//
// Uses the secret (service-role) key: run on this machine only, never in the browser.
import { createClient, type SupabaseClient } from "@supabase/supabase-js";
import { createHash } from "node:crypto";
import { existsSync, readdirSync, readFileSync, statSync } from "node:fs";
import { dirname, join, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { parse as parseYaml } from "yaml";
import type { Plan, SessionLog } from "../src/lib/types";
import { hevyToLog, planRows, v0ToLog, type HevyWorkout, type V0Log } from "./seed-map";

interface V0Feedback { text: string; at?: string; screen?: string }

const ROOT = resolve(dirname(fileURLToPath(import.meta.url)), "..", "..", "..");

interface Config { url: string; serviceKey: string; email: string; name: string }

function loadConfig(): Config {
  const file = join(ROOT, "config", "secrets.local.yaml");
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

function arg(name: string, fallback: string): string {
  const i = process.argv.indexOf(`--${name}`);
  return resolve(i > 0 ? process.argv[i + 1] : join(ROOT, fallback));
}

function walk(dir: string): string[] {
  if (!existsSync(dir)) return [];
  return readdirSync(dir).flatMap((f) => {
    const p = join(dir, f);
    return statSync(p).isDirectory() ? walk(p) : /\.ya?ml$/.test(f) ? [p] : [];
  });
}

const ok = <T>(res: { data: T; error: { message: string } | null }, what: string): T => {
  if (res.error) throw new Error(`${what}: ${res.error.message}`);
  return res.data;
};

async function ensureUser(db: SupabaseClient, email: string): Promise<string> {
  for (let page = 1; ; page++) {
    const { data, error } = await db.auth.admin.listUsers({ page, perPage: 200 });
    if (error) throw new Error(`list users: ${error.message}`);
    const hit = data.users.find((u) => u.email?.toLowerCase() === email.toLowerCase());
    if (hit) return hit.id;
    if (data.users.length < 200) break;
  }
  const { data, error } = await db.auth.admin.createUser({ email, email_confirm: true });
  if (error) throw new Error(`create user: ${error.message}`);
  return data.user.id;
}

async function ensureAthlete(db: SupabaseClient, userId: string, name: string): Promise<string> {
  const found = ok(await db.from("athletes").select("id").eq("auth_user_id", userId).maybeSingle(), "find athlete");
  if (found) return (found as { id: string }).id;
  const row = ok(await db.from("athletes").insert({ auth_user_id: userId, name }).select("id").single(), "create athlete");
  return (row as { id: string }).id;
}

async function upsertChunks(db: SupabaseClient, table: string, rows: object[], onConflict: string) {
  for (let i = 0; i < rows.length; i += 200)
    ok(await db.from(table).upsert(rows.slice(i, i + 200), { onConflict }), `upsert ${table}`);
}

async function main() {
  const cfg = loadConfig();
  const db = createClient(cfg.url, cfg.serviceKey, { auth: { persistSession: false, autoRefreshToken: false } });
  const planPath = arg("plan", "apps/hyrox-v0/export/plan.json");
  const workoutsDir = arg("workouts", "data/lifting/workouts");
  const v0Path = arg("v0-logs", "apps/hyrox-v0/export/v0_logs.json");

  const userId = await ensureUser(db, cfg.email);
  const athleteId = await ensureAthlete(db, userId, cfg.name);
  console.log(`athlete ok (login linked)`);

  const plan = JSON.parse(readFileSync(planPath, "utf8")) as Plan;
  const { meta, weeks, sessions } = planRows(plan, athleteId, new Date().toISOString());
  await upsertChunks(db, "plan_meta", [meta], "athlete_id");
  await upsertChunks(db, "plan_weeks", weeks, "athlete_id,plan_id,week_number");
  await upsertChunks(db, "plan_sessions", sessions, "athlete_id,id");
  // A re-seed with a newer plan export drops rows of the old plan.
  ok(await db.from("plan_weeks").delete().eq("athlete_id", athleteId).neq("plan_id", plan.plan_id), "clean weeks");
  ok(await db.from("plan_sessions").delete().eq("athlete_id", athleteId).neq("plan_id", plan.plan_id), "clean sessions");
  console.log(`plan ${plan.plan_id}: ${weeks.length} weeks, ${sessions.length} sessions`);

  const hevy: SessionLog[] = walk(workoutsDir).map((f) => hevyToLog(parseYaml(readFileSync(f, "utf8")) as HevyWorkout));
  await upsertChunks(db, "session_logs", hevy.map((l) => ({ ...l, athlete_id: athleteId })), "athlete_id,id");
  console.log(`hevy: ${hevy.length} workouts`);

  if (existsSync(v0Path)) {
    // Either the bare "Copy all logs" array/map, or the export {logs, feedback, import_notes}.
    const raw = JSON.parse(readFileSync(v0Path, "utf8")) as
      V0Log[] | Record<string, V0Log> | { logs: V0Log[] | Record<string, V0Log>; feedback?: V0Feedback[] };
    const logsRaw = "logs" in raw && typeof raw.logs === "object" ? raw.logs : (raw as V0Log[] | Record<string, V0Log>);
    const list = Array.isArray(logsRaw) ? logsRaw : Object.values(logsRaw);
    const v0 = list.map((v) => v0ToLog(v, plan)).filter((l): l is SessionLog => !!l);
    await upsertChunks(db, "session_logs", v0.map((l) => ({ ...l, athlete_id: athleteId })), "athlete_id,id");
    const fb = ("feedback" in raw && Array.isArray(raw.feedback) ? raw.feedback : []).filter((f) => f?.text);
    if (fb.length) {
      // Deterministic ids so a re-seed doesn't duplicate the notes.
      const rows = fb.map((f) => {
        const h = createHash("sha1").update(`${f.at}|${f.text}`).digest("hex");
        const id = `${h.slice(0, 8)}-${h.slice(8, 12)}-5${h.slice(13, 16)}-8${h.slice(17, 20)}-${h.slice(20, 32)}`;
        return { id, athlete_id: athleteId, text: f.text, screen: f.screen ?? null, created_at: f.at ?? new Date().toISOString() };
      });
      await upsertChunks(db, "app_feedback", rows, "id");
    }
    console.log(`v0 logs: ${v0.length}, v0 notes: ${fb.length}`);
  } else console.log("v0 logs: none (no v0_logs.json)");

  const { count } = await db.from("session_logs").select("id", { count: "exact", head: true }).eq("athlete_id", athleteId);
  console.log(`session_logs in database: ${count}`);
}

main().catch((e) => { console.error(`seed failed: ${e instanceof Error ? e.message : e}`); process.exit(1); });
