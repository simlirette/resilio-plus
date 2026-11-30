// V1 gate, automated on the local stack: sign in with email + password, start today's gym session,
// see "last time" from Hevy, go offline, log + finish, reload offline, come back online → row in DB.
// Needs: `supabase start`, seed + set-password with HYROX_ATHLETE_EMAIL=athlete@hyrox.test and
// HYROX_ATHLETE_PASSWORD=local-e2e-password against the local stack (see the V1 plan).
import { expect, test } from "@playwright/test";
import { execSync } from "node:child_process";

const API = "http://127.0.0.1:54321";
const EMAIL = "athlete@hyrox.test";
const PASSWORD = "local-e2e-password"; // local test stack only (set by the local seed)
// The local stack's secret key, read from the running stack. Never a hosted key, never in git.
const SECRET: string = process.env.HYROX_LOCAL_SECRET ??
  JSON.parse(execSync("pnpm dlx supabase status -o json", { encoding: "utf8" }).replace(/^[^{]*/, "")).SECRET_KEY;

const rest = (path: string, init: RequestInit = {}) =>
  fetch(`${API}/rest/v1/${path}`, { ...init, headers: { apikey: SECRET, "Content-Type": "application/json", ...(init.headers ?? {}) } });

async function signIn(page: import("@playwright/test").Page) {
  await page.goto("/");
  await page.getByLabel("Email").fill(EMAIL);
  await page.getByLabel("Password").fill(PASSWORD);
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
  await page.getByRole("button", { name: "Finish", exact: true }).click();
  await page.getByRole("button", { name: "Finish session" }).click();
  await expect.poll(async () => {
    const rows = await (await rest("session_logs?source=eq.app&select=kind,status,payload")).json();
    return rows[0] ? [rows[0].kind, rows[0].status, rows[0].payload.items?.[0]?.station, rows[0].payload.duration_seconds >= 2] : null;
  }, { timeout: 15_000 }).toEqual(["hyrox", "done", "wall_balls", true]);
});

test("log a gym session offline and sync it when back online", async ({ page, context }) => {
  await rest("session_logs?source=eq.app", { method: "DELETE" });
  await rest("app_feedback?text=like.e2e*", { method: "DELETE" });
  await page.clock.setSystemTime(new Date("2026-11-30T12:00:00"));
  // Wrong password first: clear message, no sign-in.
  await page.goto("/");
  await page.getByLabel("Email").fill(EMAIL);
  await page.getByLabel("Password").fill("not-the-password");
  await page.getByRole("button", { name: "Sign in" }).click();
  await expect(page.getByText("Wrong email or password.")).toBeVisible();
  await signIn(page);

  // Today: plan loaded from Supabase.
  await expect(page.getByText(/days to HYROX/)).toBeVisible();
  await expect(page.getByRole("status").getByText("Saved", { exact: true })).toBeVisible();
  await page.evaluate(async () => { await navigator.serviceWorker.ready; });

  await page.screenshot({ path: "test-results/screens/1-today.png", fullPage: true });
  // Start the gym session; "last time" comes from the Hevy import.
  const card = page.locator(".card", { hasText: "Legs + abs" });
  await card.getByRole("button", { name: "Start" }).click();
  // Blocks, sticky workout clock; the current exercise (Air Bike) is open, the others folded.
  for (const h of ["Warm-up", "Workout", "Cool-down"]) await expect(page.getByRole("heading", { name: h, exact: true })).toBeVisible();
  await expect(page.getByRole("timer", { name: "Workout time" })).toBeVisible();
  await expect(page.getByRole("button", { name: /^Air Bike set 1 timer/ })).toHaveText("▶ 4:00");
  // Bodyweight placeholder; "last time" comes from the Hevy import.
  await page.getByRole("button", { name: /^Nordic Hamstrings Curls/, expanded: false }).click();
  await expect(page.getByLabel("Nordic Hamstrings Curls set 1 kg")).toHaveAttribute("placeholder", "BW");
  await page.getByRole("button", { name: /^Goblet Squat/, expanded: false }).click();
  await expect(page.locator(".last")).toContainText(/^Last: .+ \(\d+ \w+\)$/);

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
  await page.getByRole("button", { name: "Finish", exact: true }).click();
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
  await page.getByRole("button", { name: "History", exact: true }).click();
  await expect(page.getByRole("button", { name: /^Mon 30 Nov Legs \+ abs/ })).toBeVisible();
  await expect(page.getByText(/· Hevy/).first()).toBeVisible();

  await page.screenshot({ path: "test-results/screens/3-history.png", fullPage: true });
  // ✎ note reaches app_feedback.
  await page.getByRole("button", { name: "Note about the app" }).click();
  await page.getByLabel("Note about the app").last().fill("e2e note");
  await page.getByRole("button", { name: "Save note" }).click();
  await expect.poll(async () => (await (await rest("app_feedback?text=eq.e2e%20note&select=screen")).json()).length).toBe(1);
});

test("workout mode: one exercise open, fold/unfold, rest cue, minimised bar, HYROX", async ({ page }) => {
  await rest("session_logs?source=eq.app", { method: "DELETE" });
  await page.clock.setSystemTime(new Date("2026-11-30T12:00:00"));
  await signIn(page);
  await page.locator(".card", { hasText: "Legs + abs" }).getByRole("button", { name: "Start" }).click();

  // Full screen: tabs hidden. Current = Air Bike (first unfinished set), open; the rest folded with a preview.
  await expect(page.getByRole("button", { name: "History", exact: true })).toHaveCount(0);
  const bike = page.getByRole("button", { name: /^Air Bike set 1 timer/ });
  await expect(bike).toBeVisible();
  await expect(page.getByRole("button", { name: /^Goblet Squat/, expanded: false })).toContainText("2×6–8");

  // Air Bike done → folds to one line with ✓, Goblet Squat opens by itself.
  await bike.click();
  await bike.click();
  await expect(page.getByRole("button", { name: /^Air Bike .*✓/, expanded: false })).toBeVisible();
  await expect(page.getByRole("heading", { name: "Goblet Squat", exact: true })).toBeVisible();
  await expect(page.getByRole("region", { name: "Warm-up" }).getByText("1 / 1 exercise")).toBeVisible();

  // Tapping a folded exercise opens it and folds the current one; tapping back returns.
  await page.getByRole("button", { name: /^Kettlebell Swing/, expanded: false }).click();
  await expect(page.getByRole("heading", { name: "Kettlebell Swing", exact: true })).toBeVisible();
  await expect(page.getByRole("button", { name: /^Goblet Squat/, expanded: false })).toBeVisible();
  await page.getByRole("button", { name: /^Goblet Squat/, expanded: false }).click();

  // Warm-up set done, set 1 running: one current row, outlined.
  const gw = page.getByRole("button", { name: /^Goblet Squat set W timer/ });
  await gw.click();
  await gw.click();
  const g1 = page.getByRole("button", { name: /^Goblet Squat set 1 timer/ });
  await g1.click();
  await expect(g1).toHaveText(/^■ /);
  await expect(page.locator(".set.cur")).toHaveCount(1);
  await page.screenshot({ path: "test-results/screens/ui-1-mid-workout.png" });

  // Stop → rest bar; −15 until it runs out → it turns to overtime and the next set's ▶ pulses.
  await g1.click();
  await expect(page.locator(".rest")).toBeVisible();
  await page.screenshot({ path: "test-results/screens/ui-2-resting.png" });
  for (let i = 0; i < 9; i++) await page.getByRole("button", { name: "Rest minus 15 seconds" }).click();
  await expect(page.locator(".rest.over")).toBeVisible();
  const g2 = page.getByRole("button", { name: /^Goblet Squat set 2 timer/ });
  await expect(g2).toHaveClass(/pulse/);
  await page.getByRole("button", { name: "Skip" }).click();
  await expect(g2).toHaveClass(/pulse/); // until tapped
  await g2.click();
  await expect(g2).not.toHaveClass(/pulse/);
  await g2.click();
  await page.getByRole("button", { name: "Skip" }).click();

  // ⌄ minimises: tabs back, slim "Workout in progress" bar with the clock; the session keeps running.
  await page.getByRole("button", { name: "Minimise workout" }).click();
  const bar = page.getByRole("button", { name: /^Workout in progress/ });
  await expect(bar).toContainText(/\d+:\d\d/);
  await page.getByRole("button", { name: "Plan", exact: true }).click();
  await expect(bar).toBeVisible();
  await page.screenshot({ path: "test-results/screens/ui-4-minimised.png" });
  await bar.click();
  await expect(page.getByRole("button", { name: "History", exact: true })).toHaveCount(0);
  await expect(page.getByRole("button", { name: /^Goblet Squat .*✓/, expanded: false })).toBeVisible();

  // Finish sheet.
  await page.getByRole("button", { name: "Finish", exact: true }).click();
  await expect(page.getByRole("button", { name: "Finish session" })).toBeVisible();
  await page.screenshot({ path: "test-results/screens/ui-5-finish-sheet.png" });
  await page.getByRole("button", { name: "Keep going" }).click();

  // HYROX: rounds as sections, stations as exercises, same timer button.
  await page.getByRole("button", { name: "Minimise workout" }).click();
  await page.getByRole("button", { name: "Plan", exact: true }).click();
  await page.getByRole("button", { name: /HYROX technique/ }).click();
  await expect(page.getByRole("heading", { name: "Round 1" })).toBeVisible();
  await expect(page.getByRole("heading", { name: "Round 2" })).toBeVisible();
  const first = page.locator(".tbtn").first();
  await first.click();
  await expect(first).toHaveText(/^■ /);
  await page.evaluate(() => window.scrollTo(0, 0));
  await page.screenshot({ path: "test-results/screens/ui-3-hyrox.png" });
  await first.click();
  await expect(page.locator(".ex.done")).toHaveCount(1);
  await expect(page.locator(".rest")).toBeVisible();
});
