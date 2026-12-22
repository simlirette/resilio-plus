// V1 gate, automated on the local stack: sign in with email + password, start today's lifting session,
// see "last time" from Hevy, go offline, log + finish, reload offline, come back online → row in DB.
import { expect, test } from "@playwright/test";
import { EMAIL, rest, signIn } from "./stack";

test("real clock: the workout clock runs; an extra session can be Lifting or HYROX; ✎ note saved", async ({ page }) => {
  await rest("session_logs?source=eq.app", { method: "DELETE" });
  await rest("app_feedback?text=like.e2e*", { method: "DELETE" });
  await signIn(page);
  await page.getByRole("button", { name: "+ New session" }).click();
  await page.getByRole("button", { name: /^LOG NOW/ }).click();
  await page.getByRole("radio", { name: /^HYROX/ }).click();
  await page.getByRole("button", { name: "START", exact: true }).click();
  await expect(page.locator(".wk-name")).toHaveText("Extra HYROX session");
  const clock = page.getByRole("timer", { name: "Workout time" });
  await expect(clock).toHaveText("0:00");
  await expect(clock).toHaveText(/^0:0[2-9]$/, { timeout: 8_000 });
  await page.getByRole("button", { name: "+ Add block" }).click();
  await page.getByRole("button", { name: "MAIN", exact: true }).click();
  await page.getByRole("button", { name: "+ Add exercise" }).click();
  await page.getByLabel("Exercise name (block)").fill("Wall balls");
  await page.getByRole("button", { name: "ADD", exact: true }).click();
  await expect(page.getByRole("heading", { name: "Wall balls" })).toBeVisible();
  // ✎ note reaches app_feedback with the screen it was written on.
  await page.getByRole("button", { name: "Note about the app" }).click();
  await page.getByLabel("Note", { exact: true }).fill("e2e note");
  await page.getByRole("button", { name: "SAVE NOTE" }).click();
  await expect.poll(async () => (await (await rest("app_feedback?text=eq.e2e%20note&select=screen")).json())[0]?.screen)
    .toBe("Workout · Extra HYROX session");
  await page.getByRole("button", { name: "FINISH" }).click();
  await page.getByRole("button", { name: "SAVE SESSION" }).click();
  await expect.poll(async () => {
    const rows = await (await rest("session_logs?source=eq.app&select=kind,status,payload")).json();
    return rows[0] ? [rows[0].kind, rows[0].status, rows[0].payload.items?.[0]?.station, rows[0].payload.duration_seconds >= 2] : null;
  }, { timeout: 15_000 }).toEqual(["hyrox", "done", "wall_balls", true]);
});

test("log a lifting session offline and sync it when back online", async ({ page, context }) => {
  await rest("session_logs?source=eq.app", { method: "DELETE" });
  await page.clock.setSystemTime(new Date("2026-11-30T12:00:00"));
  // Wrong password first: clear message, no sign-in.
  await page.goto("/");
  await page.getByLabel("Email").fill(EMAIL);
  await page.getByLabel("Password").fill("not-the-password");
  await page.getByRole("button", { name: "Sign in" }).click();
  await expect(page.getByText("Wrong email or password.")).toBeVisible();
  await signIn(page);

  // Today: plan loaded from Supabase.
  await expect(page.locator(".countdown")).toContainText("TO RACE");
  await page.evaluate(async () => { await navigator.serviceWorker.ready; });

  // Start the lifting session: sections, workout clock, the current exercise open.
  await page.getByRole("button", { name: "START SESSION" }).click();
  for (const h of ["WARM-UP", "WORKOUT", "COOL-DOWN"]) await expect(page.getByRole("heading", { name: h, exact: true })).toBeVisible();
  await expect(page.getByRole("timer", { name: "Workout time" })).toBeVisible();
  await expect(page.getByRole("heading", { name: "Air Bike" })).toBeVisible();
  await expect(page.getByRole("button", { name: "Start Air Bike set 1" })).toBeVisible();
  // Bodyweight placeholder; "last time" comes from the Hevy import.
  await page.getByRole("button", { name: /^Nordic Hamstrings Curls/ }).click();
  await expect(page.getByLabel("Nordic Hamstrings Curls set 1 kg")).toHaveAttribute("placeholder", "BW");
  await page.getByRole("button", { name: /^Goblet Squat/ }).click();
  await expect(page.locator(".ex-last")).toContainText("Last ");

  // Offline: one ✓ per set (done, empty fields take the plan), undo prompt.
  await context.setOffline(true);
  await page.getByRole("button", { name: "Complete Goblet Squat set 1" }).click();
  await expect(page.getByRole("timer", { name: "Rest" })).toBeVisible();
  const goblet1 = page.getByRole("button", { name: /^Goblet Squat set 1 done/ });
  await expect(goblet1).toBeVisible();
  await expect(page.getByLabel("Goblet Squat set 1 kg")).toHaveValue("25");
  await goblet1.click();
  await expect(page.getByText("Undo this set?")).toBeVisible();
  await page.getByRole("button", { name: "KEEP" }).click();
  await page.getByRole("region", { name: "Cool-down" }).getByRole("button", { name: "+ Add exercise" }).click();
  const add = page.getByRole("dialog", { name: "Add exercise" });
  await add.getByLabel("Exercise name (cooldown)").fill("Couch stretch");
  await add.getByRole("button", { name: "ADD", exact: true }).click();
  await expect(page.getByRole("button", { name: /^Couch stretch/ })).toBeVisible();

  // Finish sheet: RPE, notes, save.
  await page.getByRole("button", { name: "FINISH" }).click();
  const sheet = page.getByRole("dialog", { name: "Finish session" });
  await sheet.getByRole("button", { name: "7", exact: true }).click();
  await sheet.getByLabel(/notes for the coach/i).fill("e2e offline");
  await sheet.getByRole("button", { name: "SAVE SESSION" }).click();
  await expect(page.getByText("Offline · saved on this phone")).toBeVisible();
  await expect(page.getByRole("button", { name: /^VIEW YOUR LOG/ })).toBeVisible();
  expect(await (await rest("session_logs?source=eq.app&select=id")).json()).toEqual([]);

  // Reload while offline: the service worker serves the app, IndexedDB the data.
  await page.reload();
  await expect(page.getByRole("button", { name: /^VIEW YOUR LOG/ })).toBeVisible();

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

  // The Log tab shows it next to the Hevy imports.
  await page.getByRole("button", { name: "Log", exact: true }).click();
  await expect(page.getByRole("button", { name: /^MON 30 Legs \+ abs/ })).toBeVisible();
  await expect(page.getByText("Hevy", { exact: true }).first()).toBeVisible();

  // ✎ lives only in the workout.
  await expect(page.getByRole("button", { name: "Note about the app" })).toHaveCount(0);
});
