// Read-only: prints every app note (✎ sheet, table app_feedback) as JSON. Never edits or deletes.
//   pnpm --filter @resilio/hyrox feedback            # reads config/secrets.local.yaml → hyrox_app
// The secret key stays in memory; only note rows are printed.
// HYROX_SECRETS_FILE points at another secrets file (e.g. the main checkout from a worktree).
import { adminClient, loadConfig } from "./config";

async function main(): Promise<void> {
  const db = adminClient(loadConfig(process.env.HYROX_SECRETS_FILE));
  const { data, error } = await db
    .from("app_feedback")
    .select("id, created_at, screen, text")
    .order("created_at", { ascending: true });
  if (error) throw new Error(`read app_feedback: ${error.message}`);
  process.stdout.write(JSON.stringify(data, null, 2) + "\n");
}

main().catch((e: unknown) => {
  process.stderr.write(`${e instanceof Error ? e.message : String(e)}\n`);
  process.exit(1);
});
