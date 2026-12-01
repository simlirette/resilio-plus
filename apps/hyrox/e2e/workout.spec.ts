// Workout mode (UI1): timer button states + undo, ⓘ coach note, fold/unfold, rest bar, minimise → live
// bar, ✎ app note, finish sheet; the HYROX rounds. Saves the screenshots compared with the design files.
import { expect, test, type Page } from "@playwright/test";
import { rest, shot, signIn } from "./stack";

/** Start → stop a set or station, then skip the rest. */
async function doSet(page: Page, name: string, wait = 0) {
  await page.getByRole("button", { name: `Start ${name}`, exact: true }).click();
  if (wait) await page.waitForTimeout(wait);
  await page.getByRole("button", { name: `Stop ${name}`, exact: true }).click();
  const skip = page.getByRole("button", { name: "SKIP" });
  if (await skip.isVisible()) await skip.click();
}

test.beforeEach(async () => {
  await rest("session_logs?source=eq.app", { method: "DELETE" });
});

test("lifting: timer states, undo, ⓘ, fold/unfold, rest bar, minimise, app note, finish sheet", async ({ page }) => {
  await page.clock.setSystemTime(new Date("2026-11-30T17:00:00"));
  await signIn(page);
  await page.locator(".card", { hasText: "Legs + abs" }).getByRole("button", { name: "Start" }).click();

  // Session coach note: one collapsed row above WARM-UP.
  const sessionNote = page.getByRole("button", { name: "Session coach note" });
  await expect(page.getByText(/Romanian Deadlift replaces Glute/)).toHaveCount(0);
  await sessionNote.click();
  await expect(sessionNote).toHaveAttribute("aria-expanded", "true");
  await expect(page.getByText(/Romanian Deadlift replaces Glute/)).toBeVisible();
  await sessionNote.click();
  await expect(page.getByText(/Romanian Deadlift replaces Glute/)).toHaveCount(0);

  // No tab bar in workout mode; ✎ next to FINISH.
  await expect(page.getByRole("button", { name: "Today" })).toHaveCount(0);
  await expect(page.getByRole("button", { name: "Note about the app" })).toBeVisible();

  // Timer button: ▶ → ■ (no running time) → final time; the current set row is the orange one.
  const bike = "Air Bike set 1";
  await page.getByRole("button", { name: `Start ${bike}` }).click();
  const stop = page.getByRole("button", { name: `Stop ${bike}` });
  await expect(stop).toBeVisible();
  await expect(stop).toHaveText("");
  await page.waitForTimeout(1100);
  await stop.click();
  // Exercise done → folds to one line with ✓; the next one opens.
  await expect(page.getByRole("button", { name: /^Air Bike · 0:0\d Done$/ })).toBeVisible();
  await expect(page.getByRole("heading", { name: "Goblet Squat" })).toBeVisible();
  await expect(page.getByRole("timer", { name: "Rest" })).toContainText("REST · NEXT GOBLET SQUAT");
  await page.getByRole("button", { name: "SKIP" }).click();

  for (const s of ["Goblet Squat warm-up set", "Goblet Squat set 1", "Goblet Squat set 2"]) await doSet(page, s);
  await doSet(page, "Bulgarian Split Squat (Dumbbell) warm-up set");
  await page.getByRole("button", { name: "Start Bulgarian Split Squat (Dumbbell) set 1" }).click();
  await page.getByRole("button", { name: "Stop Bulgarian Split Squat (Dumbbell) set 1" }).click();
  await expect(page.getByRole("timer", { name: "Rest" })).toContainText("REST · NEXT SET 2");
  await shot(page, "01-workout-lifting-resting", true);
  await page.getByRole("button", { name: "SKIP" }).click();
  await shot(page, "01-workout-lifting-ready", true);

  // ⓘ: the coach note is hidden until tapped.
  const info = page.getByRole("button", { name: "Coach note", exact: true });
  await expect(page.getByText(/Knee: stop if pain/)).toHaveCount(0);
  await info.click();
  await expect(info).toHaveAttribute("aria-expanded", "true");
  await expect(page.getByText(/Knee: stop if pain/)).toBeVisible();
  await info.click();
  await expect(page.getByText(/Knee: stop if pain/)).toHaveCount(0);

  await page.getByRole("button", { name: "Start Bulgarian Split Squat (Dumbbell) set 2" }).click();
  await shot(page, "01-workout-lifting-running", true);

  // Fold / unfold: tap a done exercise → it opens, the current one folds; tap it back.
  await page.getByRole("button", { name: /^Goblet Squat · 25 kg/ }).click();
  await expect(page.getByRole("heading", { name: "Goblet Squat" })).toBeVisible();
  await expect(page.getByRole("heading", { name: "Bulgarian Split Squat (Dumbbell)" })).toHaveCount(0);
  // Undo a done set: back to ▶, time cleared.
  await page.getByRole("button", { name: /^Goblet Squat set 2 done/ }).click();
  await expect(page.getByText("Undo this set?")).toBeVisible();
  await page.getByRole("button", { name: "UNDO SET" }).click();
  await expect(page.getByRole("button", { name: "Start Goblet Squat set 2" })).toBeVisible();
  // The undone set made Goblet the current exercise again; redo it, Bulgarian is current again.
  await page.getByRole("button", { name: "Start Goblet Squat set 2" }).click();
  await page.getByRole("button", { name: "Stop Goblet Squat set 2" }).click();
  await expect(page.getByRole("heading", { name: "Bulgarian Split Squat (Dumbbell)" })).toBeVisible();

  // ✎ app note shows the screen it was opened on.
  await page.getByRole("button", { name: "Note about the app" }).click();
  await expect(page.getByText("On: Workout · Legs + abs")).toBeVisible();
  await shot(page, "13-app-note-sheet");
  await page.getByRole("button", { name: "CANCEL" }).click();

  // Minimise → live bar above the tabs on every tab → tap → back.
  await page.getByRole("button", { name: "Minimise workout" }).click();
  const live = page.getByRole("button", { name: /^Workout in progress: Legs \+ abs · bulgarian split squat \(dumbbell\), set 2/ });
  await expect(live).toBeVisible();
  await page.getByRole("button", { name: "Log", exact: true }).click();
  await expect(live).toBeVisible();
  await shot(page, "14-workout-minimised");
  await live.click();
  await expect(page.getByRole("heading", { name: "Bulgarian Split Squat (Dumbbell)" })).toBeVisible();

  // Finish sheet: KEEP GOING closes it, the session keeps running.
  await page.getByRole("button", { name: "FINISH" }).click();
  const sheet = page.getByRole("dialog", { name: "Finish session" });
  await expect(sheet.getByText("Working sets")).toBeVisible();
  await expect(sheet.getByText(/not done · they stay in your log as skipped/)).toBeVisible();
  await sheet.getByRole("button", { name: "7", exact: true }).click();
  await expect(sheet.getByRole("button", { name: "7", exact: true })).toHaveAttribute("aria-pressed", "true");
  await shot(page, "06-finish-sheet");
  await sheet.getByRole("button", { name: "KEEP GOING" }).click();
  await expect(sheet).toHaveCount(0);
  await expect(page.getByRole("timer", { name: "Workout time" })).toBeVisible();

  // ✕ asks first: KEEP leaves it, REMOVE takes it out.
  const bss = page.getByRole("heading", { name: "Bulgarian Split Squat (Dumbbell)" });
  await page.getByRole("button", { name: "Remove Bulgarian Split Squat (Dumbbell)" }).click();
  await expect(page.getByText("Remove this exercise?")).toBeVisible();
  await shot(page, "01-remove-exercise-sheet");
  await page.getByRole("button", { name: "KEEP" }).click();
  await expect(bss).toBeVisible();
  await page.getByRole("button", { name: "Remove Bulgarian Split Squat (Dumbbell)" }).click();
  await page.getByRole("button", { name: "REMOVE", exact: true }).click();
  await expect(bss).toHaveCount(0);
  await expect(page.getByRole("button", { name: /^Bulgarian Split Squat/ })).toHaveCount(0);
});

test("HYROX: rounds fold into a strip, station timer + undo, rest names the next station", async ({ page }) => {
  await page.clock.setSystemTime(new Date("2026-12-02T17:00:00"));
  await signIn(page);
  await page.locator(".card", { hasText: "HYROX technique" }).getByRole("button", { name: "Start" }).click();
  await doSet(page, "Farmers carry", 1100);
  for (const s of ["Sandbag lunges", "Burpee broad jump", "Wall balls"]) await doSet(page, s);

  // Session coach note row (technique session, warm-up and cool-down in words).
  await page.getByRole("button", { name: "Session coach note" }).click();
  await expect(page.getByText(/Technique only/)).toBeVisible();
  await page.getByRole("button", { name: "Session coach note" }).click();

  // Round 1 done → one strip of station times.
  const strip = page.getByRole("button", { name: /^Round 1, done in/ });
  await expect(strip).toBeVisible();
  await expect(page.getByRole("heading", { name: "Farmers carry" })).toBeVisible();
  await expect(page.getByText(/^Round 1: 0:0\d$/)).toBeVisible();

  await page.getByRole("button", { name: "Start Farmers carry" }).click();
  await page.getByRole("button", { name: "Stop Farmers carry" }).click();
  await expect(page.getByRole("timer", { name: "Rest" })).toContainText("REST · NEXT SANDBAG LUNGES");
  await shot(page, "07-workout-hyrox-resting", true);
  await page.getByRole("button", { name: "SKIP" }).click();
  await shot(page, "07-workout-hyrox-ready", true);
  await page.getByRole("button", { name: "Start Sandbag lunges" }).click();
  await shot(page, "07-workout-hyrox-running", true);
  await page.getByRole("button", { name: "Stop Sandbag lunges" }).click();
  await page.getByRole("button", { name: "SKIP" }).click();

  // Unfold round 1, undo a station.
  await strip.click();
  await expect(page.getByRole("heading", { name: "Farmers carry" })).toBeVisible();
  await page.getByRole("button", { name: /^Farmers carry done/ }).click();
  await page.getByRole("button", { name: "UNDO", exact: true }).click();
  await expect(page.getByRole("button", { name: "Start Farmers carry" })).toBeVisible();
  await expect(page.getByRole("button", { name: /^Round 1, done in/ })).toHaveCount(0);
});

test("a session without a planned warm-up still shows WARM-UP, empty, to log one", async ({ page }) => {
  await page.clock.setSystemTime(new Date("2026-12-01T17:00:00"));
  await signIn(page);
  await page.locator(".card", { hasText: "Push" }).getByRole("button", { name: "Start" }).click();
  const warm = page.getByRole("region", { name: "Warm-up" });
  await expect(warm.getByRole("heading", { name: "WARM-UP", exact: true })).toBeVisible();
  await expect(warm.getByRole("button")).toHaveCount(1);
  await warm.getByRole("button", { name: "+ Add exercise" }).click();
  await page.getByLabel("Exercise name (warmup)").fill("Rower");
  await page.getByRole("button", { name: "ADD", exact: true }).click();
  await expect(warm.getByRole("heading", { name: "Rower" })).toBeVisible();
  await shot(page, "01-workout-lifting-push-warmup");
});
