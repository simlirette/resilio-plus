// One-off cleanup: the old lifting set timer saved a time on every set. Per-set times stay only on
// exercises planned by duration (Air Bike 4:00); HYROX stations and the session duration are untouched.
// Same rule as the app (dropSetDurations). Dry run by default: lists every change, writes nothing.
//
//   pnpm --filter @resilio/hyrox exec tsx scripts/clean-set-durations.ts           # dry run
//   pnpm --filter @resilio/hyrox exec tsx scripts/clean-set-durations.ts --apply   # write
//
// Uses the secret (service-role) key from config/secrets.local.yaml → hyrox_app. This machine only.
import { dropSetDurations } from "../src/lib/logs";
import type { SessionLog } from "../src/lib/types";
import { adminClient, findUserId, loadConfig } from "./config";

const apply = process.argv.includes("--apply");

async function main() {
  const cfg = loadConfig();
  const db = adminClient(cfg);
  const uid = await findUserId(db, cfg.email);
  if (!uid) throw new Error("no app login for hyrox_app.athlete_email");
  const ath = await db.from("athletes").select("id").eq("auth_user_id", uid).single();
  if (ath.error) throw new Error(`athlete: ${ath.error.message}`);
  const res = await db.from("session_logs").select("*")
    .eq("athlete_id", ath.data.id).eq("kind", "strength").eq("source", "app").order("date");
  if (res.error) throw new Error(`session_logs: ${res.error.message}`);

  const now = new Date().toISOString();
  let total = 0;
  for (const row of res.data as SessionLog[]) {
    const { log, dropped } = dropSetDurations(row);
    console.log(`\n${row.date} ${row.title} (${row.id}, ${row.status}${row.deleted ? ", deleted" : ""}) · session duration ${row.payload.duration_seconds ?? "—"} s kept`);
    if (!dropped.length) { console.log("  nothing to remove"); continue; }
    for (const d of dropped) console.log(`  ${d.exercise} · set ${d.set} · ${d.seconds} s removed`);
    total += dropped.length;
    if (apply) {
      // updated_at = now: the phone's copy is older, so the next pull takes the cleaned one (last write wins).
      const up = await db.from("session_logs").update({ payload: log.payload, updated_at: now })
        .eq("athlete_id", ath.data.id).eq("id", row.id).eq("updated_at", row.updated_at).select("id");
      if (up.error) throw new Error(`update ${row.id}: ${up.error.message}`);
      if (!up.data?.length) throw new Error(`update ${row.id}: changed meanwhile (updated_at moved), re-run`);
      console.log("  → written");
    }
  }
  console.log(`\n${total} set time(s) ${apply ? "removed" : "would be removed (dry run, nothing written)"}.`);
}

main().catch((e) => { console.error(e instanceof Error ? e.message : e); process.exit(1); });
