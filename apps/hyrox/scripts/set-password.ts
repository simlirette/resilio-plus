// Sets the athlete's app password (sign-in = email + password; no email is sent).
// Run it yourself in a terminal so the password is typed hidden and goes straight to Supabase:
//   pnpm --filter @resilio/hyrox set-password
// HYROX_ATHLETE_PASSWORD=… skips the prompt (local test stack only).
import { adminClient, findUserId, loadConfig } from "./config";

const MIN = 8;

function askHidden(prompt: string): Promise<string> {
  const stdin = process.stdin;
  if (!stdin.isTTY) throw new Error("Run this in a terminal (it asks for the password with hidden typing).");
  process.stdout.write(prompt);
  stdin.setRawMode(true);
  stdin.resume();
  stdin.setEncoding("utf8");
  return new Promise((resolveP) => {
    let s = "";
    const done = () => { stdin.setRawMode(false); stdin.pause(); stdin.off("data", onData); };
    const onData = (chunk: string) => {
      for (const c of chunk) {
        if (c === "\r" || c === "\n") { done(); process.stdout.write("\n"); resolveP(s); return; }
        if (c === "\u0003") { done(); process.stdout.write("\n"); process.exit(130); }
        if (c === "\u007f" || c === "\b") { if (s) { s = s.slice(0, -1); process.stdout.write("\b \b"); } continue; }
        s += c;
        process.stdout.write("*");
      }
    };
    stdin.on("data", onData);
  });
}

async function main() {
  const cfg = loadConfig();
  let pw = process.env.HYROX_ATHLETE_PASSWORD ?? "";
  if (!pw) {
    pw = await askHidden(`New app password for ${cfg.email} (at least ${MIN} characters): `);
    const again = await askHidden("Type it again: ");
    if (pw !== again) throw new Error("The two passwords differ. Nothing changed.");
  }
  if (pw.length < MIN) throw new Error(`Too short: at least ${MIN} characters. Nothing changed.`);
  const db = adminClient(cfg);
  const id = await findUserId(db, cfg.email);
  if (!id) throw new Error(`No login for ${cfg.email}. Run the seed first.`);
  const { error } = await db.auth.admin.updateUserById(id, { password: pw });
  if (error) throw new Error(`Supabase refused it: ${error.message}`);
  console.log(`Password set for ${cfg.email}. Sign in on the phone with it.`);
}

main().catch((e) => { console.error(e instanceof Error ? e.message : e); process.exit(1); });
