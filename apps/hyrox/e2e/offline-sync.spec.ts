// V1 gate, automated on the local stack: sign in with the email code, start today's gym session,
// see "last time" from Hevy, go offline, log + finish, reload offline, come back online → row in DB.
// Needs: `supabase start` + seed with HYROX_ATHLETE_EMAIL=athlete@hyrox.test (see the V1 plan).
import { expect, test } from "@playwright/test";
import { execSync } from "node:child_process";

const API = "http://127.0.0.1:54321";
const MAIL = "http://127.0.0.1:54324";
const EMAIL = "athlete@hyrox.test";
// The local stack's secret key, read from the running stack. Never a hosted key, never in git.
const SECRET: string = process.env.HYROX_LOCAL_SECRET ??
  JSON.parse(execSync("pnpm dlx supabase status -o json", { encoding: "utf8" }).replace(/^[^{]*/, "")).SECRET_KEY;

const rest = (path: string, init: RequestInit = {}) =>
  fetch(`${API}/rest/v1/${path}`, { ...init, headers: { apikey: SECRET, "Content-Type": "application/json", ...(init.headers ?? {}) } });

async function latestCode(): Promise<string | null> {
  const list = await (await fetch(`${MAIL}/api/v1/messages?limit=1`)).json();
  const id = list.messages?.[0]?.ID;
  if (!id) return null;
  const msg = await (await fetch(`${MAIL}/api/v1/message/${id}`)).json();
  return /\b(\d{6})\b/.exec(`${msg.Text ?? ""} ${msg.HTML ?? ""}`)?.[1] ?? null;
}

async function signIn(page: import("@playwright/test").Page) {
  await fetch(`${MAIL}/api/v1/messages`, { method: "DELETE" });
  await page.goto("/");
  await page.getByLabel("Your email").fill(EMAIL);
  await page.getByRole("button", { name: "Send me a code" }).click();
  await expect(page.getByText(/Code sent/)).toBeVisible();
  let code: string | null = null;
  await expect.poll(async () => (code = await latestCode()), { timeout: 15_000 }).not.toBeNull();
  await page.getByLabel("Code from the email").fill(code!);
  await page.getByRole("button", { name: "Sign in" }).click();
  await expect(page.getByRole("status").getByText("Saved", { exact: true })).toBeVisible();
}

test("real clock: the workout clock runs; an extra session can be Gym or HYROX", async ({ page }) => {
  await rest("session_logs?source=eq.app", { method: "DELETE" });
  await signIn(page);
  await page.getByRole("button", { name: "+ Log an extra session" }).click();
  await page.getByRole("button", { name: "HYROX", exact: true }).click();
  await expect(page.getByRole("heading", { name: "Extra HYROX session" })).toBeVisible();
  const clock = page.getByRole("timer", { name: "Workout time" });
  await expect(clock).toHaveText("0:00");
  await expect(clock).toHaveText(/^0:0[2-9]$/, { timeout: 8_000 });
  await page.getByLabel("Station name").fill("Wall balls");
  await page.getByRole("button", { name: "+ Add station" }).click();
  await expect(page.getByRole("heading", { name: "Wall balls" })).toBeVisible();
  await page.getByRole("button", { name: "Finish session" }).click();
  await expect.poll(async () => {
    const rows = await (await rest("session_logs?source=eq.app&select=kind,status,payload")).json();
    return rows[0] ? [rows[0].kind, rows[0].status, rows[0].payload.items?.[0]?.station, rows[0].payload.duration_seconds >= 2] : null;
  }, { timeout: 15_000 }).toEqual(["hyrox", "done", "wall_balls", true]);
});

test("log a gym session offline and sync it when back online", async ({ page, context }) => {
  await rest("session_logs?source=eq.app", { method: "DELETE" });
  await rest("app_feedback?text=like.e2e*", { method: "DELETE" });
  await fetch(`${MAIL}/api/v1/messages`, { method: "DELETE" });
  await page.clock.setSystemTime(new Date("2026-11-30T12:00:00"));

  // Sign in with the code from the email.
  await page.goto("/");
  await page.getByLabel("Your email").fill(EMAIL);
  await page.getByRole("button", { name: "Send me a code" }).click();
  await expect(page.getByText(/Code sent/)).toBeVisible();
  let code: string | null = null;
  await expect.poll(async () => (code = await latestCode()), { timeout: 15_000 }).not.toBeNull();
  await page.getByLabel("Code from the email").fill(code!);
  await page.getByRole("button", { name: "Sign in" }).click();

  // Today: plan loaded from Supabase.
  await expect(page.getByText(/days to HYROX/)).toBeVisible();
  await expect(page.getByRole("status").getByText("Saved", { exact: true })).toBeVisible();
  await page.evaluate(async () => { await navigator.serviceWorker.ready; });

  await page.screenshot({ path: "test-results/screens/1-today.png", fullPage: true });
  // Start the gym session; "last time" comes from the Hevy import.
  const card = page.locator(".card", { hasText: "Legs + abs" });
  await card.getByRole("button", { name: "Start" }).click();
  await expect(page.locator(".last").filter({ hasText: "Last (" }).first()).toBeVisible();
  // Blocks, sticky workout clock, bodyweight placeholder.
  for (const h of ["Warm-up", "Workout", "Cool-down"]) await expect(page.getByRole("heading", { name: h, exact: true })).toBeVisible();
  await expect(page.getByRole("timer", { name: "Workout time" })).toBeVisible();
  await expect(page.getByLabel("Nordic Hamstrings Curls set 1 kg")).toHaveAttribute("placeholder", "BW");
  await expect(page.getByRole("button", { name: /^Air Bike set 1 timer/ })).toHaveText("▶ 4:00");

  await page.screenshot({ path: "test-results/screens/2-log.png", fullPage: true });
  // Offline: one control per set (start → stop = done, empty fields take the plan), undo prompt, RPE, notes, finish.
  await context.setOffline(true);
  const goblet1 = page.getByRole("button", { name: /^Goblet Squat set 1 timer/ });
  await goblet1.click();
  await expect(goblet1).toHaveText(/^■ /);
  await goblet1.click();
  await expect(page.locator(".rest")).toBeVisible();
  await expect(goblet1).toHaveAccessibleName(/done/);
  await expect(page.getByLabel("Goblet Squat set 1 kg")).toHaveValue("25");
  await goblet1.click();
  await expect(page.getByText("Undo this set?")).toBeVisible();
  await page.getByRole("button", { name: "Keep" }).click();
  await page.getByLabel("Exercise name (cooldown)").fill("Couch stretch");
  await page.getByRole("button", { name: "+ Add exercise" }).last().click();
  await expect(page.getByRole("heading", { name: "Couch stretch" })).toBeVisible();
  await page.screenshot({ path: "test-results/screens/2b-log-done-set.png", fullPage: false });
  await page.getByRole("button", { name: "7", exact: true }).click();
  await page.getByLabel("Notes for the coach").fill("e2e offline");
  await page.getByRole("button", { name: "Finish session" }).click();
  await expect(page.getByText("Offline · saved on this phone")).toBeVisible();
  await expect(card.getByText("Done", { exact: true })).toBeVisible();
  expect(await (await rest("session_logs?source=eq.app&select=id")).json()).toEqual([]);

  // Reload while offline: the service worker serves the app, IndexedDB the data.
  await page.reload();
  await expect(page.locator(".card", { hasText: "Legs + abs" }).getByText("Done", { exact: true })).toBeVisible();

  // Back online: the outbox flushes.
  await context.setOffline(false);
  await page.evaluate(() => window.dispatchEvent(new Event("online")));
  await expect.poll(async () => {
    const rows = await (await rest("session_logs?source=eq.app&select=status,rpe,notes,payload")).json();
    const r = rows[0];
    if (!r) return null;
    const goblet = r.payload.exercises.find((e: { title: string }) => e.title === "Goblet Squat");
    const set1 = goblet.sets.find((s: { type: string }) => s.type === "normal");
    return {
      status: r.status, rpe: r.rpe, notes: r.notes, timed: typeof r.payload.duration_seconds === "number",
      firstSection: r.payload.exercises[0].section, lastSection: r.payload.exercises.at(-1).section,
      set1: { done: set1.done, weight_kg: set1.weight_kg, reps: typeof set1.reps === "number" },
    };
  }, { timeout: 20_000 }).toEqual({
    status: "done", rpe: 7, notes: "e2e offline", timed: true, firstSection: "warmup", lastSection: "cooldown",
    set1: { done: true, weight_kg: 25, reps: true },
  });
  await expect(page.getByRole("status").getByText("Saved", { exact: true })).toBeVisible();

  // History shows it next to the Hevy imports.
  await page.getByRole("button", { name: "History" }).click();
  await expect(page.getByRole("button", { name: /^Mon 30 Nov Legs \+ abs/ })).toBeVisible();
  await expect(page.getByText(/· Hevy/).first()).toBeVisible();

  await page.screenshot({ path: "test-results/screens/3-history.png", fullPage: true });
  // ✎ note reaches app_feedback.
  await page.getByRole("button", { name: "Note about the app" }).click();
  await page.getByLabel("Note about the app").last().fill("e2e note");
  await page.getByRole("button", { name: "Save note" }).click();
  await expect.poll(async () => (await (await rest("app_feedback?text=eq.e2e%20note&select=screen")).json()).length).toBe(1);
});
