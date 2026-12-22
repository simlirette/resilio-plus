// Workout mode (UI1): lifting ✓ button + undo, timer only for timed exercises, ⓘ coach note, fold/unfold, rest bar, minimise → live
// bar, ✎ app note, finish sheet; the HYROX rounds. Saves the screenshots compared with the design files.
import { expect, test, type Page } from "@playwright/test";
import { rest, shot, signIn } from "./stack";

type SavedLog = { payload: { exercises: { title: string; sets: { done: boolean; weight_kg: number | null; duration_seconds: number | null }[] }[] } };
const ACCENT = "rgb(255, 214, 10)", GREY = "rgb(141, 141, 147)";
const stroke = (page: Page, name: string | RegExp) =>
  page.getByRole("button", { name }).locator("svg").first().evaluate((el) => getComputedStyle(el).stroke);

/** ✓ a lifting set, then skip the rest. */
async function tick(page: Page, name: string) {
  await page.getByRole("button", { name: `Complete ${name}`, exact: true }).click();
  const skip = page.getByRole("button", { name: "SKIP" });
  if (await skip.isVisible()) await skip.click();
}

/** Start → stop a timed set or station, then skip the rest. */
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

test("lifting: ✓ per set + undo, timed Air Bike, yellow folded ✓, ⓘ, fold/unfold, rest bar, minimise, app note, finish sheet", async ({ page }) => {
  await page.clock.setSystemTime(new Date("2026-11-30T17:00:00"));
  await signIn(page);
  await page.getByRole("button", { name: "START SESSION" }).click();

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

  // Timed exercise (Air Bike 4:00): keeps ▶ → ■ (no running time) → final time; TIME column.
  const bike = "Air Bike set 1";
  await page.getByRole("button", { name: `Start ${bike}` }).click();
  const stop = page.getByRole("button", { name: `Stop ${bike}` });
  await expect(stop).toBeVisible();
  await expect(stop).toHaveText("");
  await expect(page.getByText("TIME", { exact: true })).toBeVisible();
  await expect(page.getByText("COMPLETE", { exact: true })).toHaveCount(0);
  await shot(page, "01-workout-timed-running");
  await page.waitForTimeout(1100);
  await stop.click();
  // Exercise done → folds to one line with an yellow ✓; the next one opens.
  const bikeRow = page.getByRole("button", { name: /^Air Bike · 0:0\d Done$/ });
  await expect(bikeRow).toBeVisible();
  expect(await bikeRow.getByRole("img", { name: "Done" }).evaluate((el) => getComputedStyle(el).stroke)).toBe(ACCENT);
  await expect(page.getByRole("heading", { name: "Goblet Squat" })).toBeVisible();
  await expect(page.getByRole("timer", { name: "Rest" })).toContainText("REST · NEXT GOBLET SQUAT");
  await page.getByRole("button", { name: "SKIP" }).click();

  // Lifting sets: COMPLETE column, ✓ per set, no timer. Not done = grey ✓; the current set keeps the yellow outline.
  await expect(page.getByText("COMPLETE", { exact: true })).toBeVisible();
  await expect(page.getByRole("button", { name: /^Start Goblet Squat/ })).toHaveCount(0);
  const gw = page.getByRole("button", { name: "Complete Goblet Squat warm-up set", exact: true });
  expect(await stroke(page, "Complete Goblet Squat warm-up set")).toBe(GREY);
  expect(await gw.evaluate((el) => getComputedStyle(el).backgroundColor)).toBe("rgb(30, 30, 33)");
  expect(await gw.evaluate((el) => getComputedStyle(el).borderTopColor)).toBe(ACCENT);
  expect(await page.getByRole("button", { name: "Complete Goblet Squat set 1", exact: true })
    .evaluate((el) => getComputedStyle(el).borderTopColor)).not.toBe(ACCENT);
  // Tap ✓: done, empty kg / reps take the plan, rest starts, ✓ turns yellow, no time saved.
  await gw.click();
  await expect(page.getByRole("timer", { name: "Rest" })).toContainText("REST · NEXT SET 1");
  await page.getByRole("button", { name: "SKIP" }).click();
  const gwDone = page.getByRole("button", { name: "Goblet Squat warm-up set done, tap to undo", exact: true });
  await expect(gwDone).toHaveAttribute("aria-pressed", "true");
  expect(await stroke(page, "Goblet Squat warm-up set done, tap to undo")).toBe(ACCENT);
  expect(await gwDone.evaluate((el) => getComputedStyle(el).backgroundColor)).toBe("rgb(30, 30, 33)"); // stays dark
  await expect(page.getByLabel("Goblet Squat warm-up set kg")).toHaveValue("15");
  for (const s of ["Goblet Squat set 1", "Goblet Squat set 2"]) await tick(page, s);
  await tick(page, "Bulgarian Split Squat (Dumbbell) warm-up set");
  await page.getByRole("button", { name: "Complete Bulgarian Split Squat (Dumbbell) set 1" }).click();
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

  // Fold / unfold: tap a done exercise → it opens, the current one folds; tap it back.
  const gobletRow = page.getByRole("button", { name: /^Goblet Squat · 25 kg × 8, 8 Done$/ });
  expect(await gobletRow.getByRole("img", { name: "Done" }).evaluate((el) => getComputedStyle(el).stroke)).toBe(ACCENT);
  await gobletRow.click();
  await expect(page.getByRole("heading", { name: "Goblet Squat" })).toBeVisible();
  await expect(page.getByRole("heading", { name: "Bulgarian Split Squat (Dumbbell)" })).toHaveCount(0);
  // Undo a done set: "Undo this set?" → back to a grey ✓.
  await page.getByRole("button", { name: /^Goblet Squat set 2 done/ }).click();
  await expect(page.getByText("Undo this set?")).toBeVisible();
  await expect(page.getByText("It goes back to not done. What you typed stays.")).toBeVisible();
  await page.getByRole("button", { name: "UNDO SET" }).click();
  await expect(page.getByRole("button", { name: "Complete Goblet Squat set 2" })).toBeVisible();
  expect(await stroke(page, "Complete Goblet Squat set 2")).toBe(GREY);
  // The undone set made Goblet the current exercise again; redo it, Bulgarian is current again.
  await page.getByRole("button", { name: "Complete Goblet Squat set 2" }).click();
  await page.getByRole("button", { name: "SKIP" }).click();
  await expect(page.getByRole("heading", { name: "Bulgarian Split Squat (Dumbbell)" })).toBeVisible();

  // No per-set time saved for lifting sets; the timed Air Bike keeps its time.
  await expect.poll(async () => {
    const [row] = await (await rest("session_logs?source=eq.app&kind=eq.strength&select=payload")).json() as SavedLog[];
    const exs = row?.payload.exercises ?? [];
    const lifted = exs.filter((e) => e.title !== "Air Bike").flatMap((e) => e.sets);
    return {
      bike: (exs.find((e) => e.title === "Air Bike")?.sets[0].duration_seconds ?? 0) > 0,
      liftedDone: lifted.filter((x) => x.done).length,
      liftedTimes: lifted.filter((x) => x.duration_seconds !== null).length,
    };
  }).toEqual({ bike: true, liftedDone: 5, liftedTimes: 0 });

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
  await page.getByRole("button", { name: "START SESSION" }).click();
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
  await page.getByRole("button", { name: "START SESSION" }).click();
  const warm = page.getByRole("region", { name: "Warm-up" });
  await expect(warm.getByRole("heading", { name: "WARM-UP", exact: true })).toBeVisible();
  await expect(warm.getByRole("button")).toHaveCount(1);
  await warm.getByRole("button", { name: "+ Add exercise" }).click();
  const add = page.getByRole("dialog", { name: "Add exercise" });
  await add.getByLabel("Exercise name (warmup)").fill("Rower");
  await add.getByRole("button", { name: "ADD", exact: true }).click();
  await expect(warm.getByRole("heading", { name: "Rower" })).toBeVisible();
  await shot(page, "01-workout-lifting-push-warmup");
});

test("band warm-up: no KG column, reps only; dips keep the BW kg box; done rows fold with an yellow ✓", async ({ page }) => {
  await page.clock.setSystemTime(new Date("2026-12-01T17:00:00"));
  await signIn(page);
  await page.getByRole("button", { name: "START SESSION" }).click();
  const warm = page.getByRole("region", { name: "Warm-up" });
  for (const name of ["Band Pullaparts", "Overhead Band"]) {
    await warm.getByRole("button", { name: "+ Add exercise" }).click();
    const add = page.getByRole("dialog", { name: "Add exercise" });
    await add.getByLabel("Exercise name (warmup)").fill(name);
    await add.getByRole("button", { name: "ADD", exact: true }).click();
  }
  // Band card: SET · REPS · COMPLETE, no kg input, target without "@ 0 kg", last time as reps only.
  await expect(warm.getByRole("heading", { name: "Band Pullaparts" })).toBeVisible();
  await expect(warm.getByText("COMPLETE", { exact: true })).toBeVisible();
  await expect(warm.getByText("KG", { exact: true })).toHaveCount(0);
  await expect(page.getByLabel("Band Pullaparts set 1 kg")).toHaveCount(0);
  await expect(page.getByLabel("Band Pullaparts set 1 reps")).toHaveAttribute("placeholder", "15");
  await expect(warm.locator(".ex-target")).toHaveText("2 × 15");
  await expect(warm.locator(".ex-last")).toHaveText("Last 4 Nov: 15");
  await expect(warm.getByRole("button", { name: "Overhead Band 2 × 15", exact: true })).toBeVisible(); // upcoming row: no "@ 0 kg"
  await shot(page, "01-workout-band-warmup");
  for (const s of ["Band Pullaparts set 1", "Band Pullaparts set 2"]) await tick(page, s);

  // Overhead Band: history was "0 × 15" → reads "Last 4 Nov: 15", plan "2 × 15", no kg.
  await expect(warm.getByRole("heading", { name: "Overhead Band" })).toBeVisible();
  await expect(warm.locator(".ex-last")).toHaveText("Last 4 Nov: 15");
  await expect(warm.locator(".ex-target")).toHaveText("2 × 15");
  await expect(page.getByLabel("Overhead Band set 1 kg")).toHaveCount(0);
  await page.getByLabel("Overhead Band set 1 reps").fill("12");
  await page.getByLabel("Overhead Band set 1 reps").blur();
  for (const s of ["Overhead Band set 1", "Overhead Band set 2"]) await tick(page, s);

  // Folded band rows: "15, 15 reps", not "BW × 15"; ✓ yellow.
  const bpa = warm.getByRole("button", { name: "Band Pullaparts · 15, 15 reps Done", exact: true });
  await expect(bpa).toBeVisible();
  await expect(warm.getByRole("button", { name: "Overhead Band · 12, 15 reps Done", exact: true })).toBeVisible();
  expect(await bpa.getByRole("img", { name: "Done" }).evaluate((el) => getComputedStyle(el).stroke)).toBe("rgb(255, 214, 10)");

  // Chest Dip (bodyweight with optional added weight) keeps the kg box with the BW placeholder.
  await expect(page.getByRole("heading", { name: "Chest Dip" })).toBeVisible();
  await expect(page.getByLabel("Chest Dip set 1 kg")).toHaveAttribute("placeholder", "BW");
  await tick(page, "Chest Dip set 1");
  await tick(page, "Chest Dip set 2");
  await shot(page, "01-workout-folded-done");

  // Saved: band sets without weight or time.
  await expect.poll(async () => {
    const [row] = await (await rest("session_logs?source=eq.app&kind=eq.strength&select=payload")).json() as SavedLog[];
    const band = (row?.payload.exercises ?? []).filter((e) => /band/i.test(e.title)).flatMap((e) => e.sets).filter((x) => x.done);
    return { sets: band.length, clean: band.every((x) => x.weight_kg === null && x.duration_seconds === null) };
  }).toEqual({ sets: 4, clean: true });
});
