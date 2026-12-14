// UI2: Today (02), Plan week/month + session details (03), Sign in (10). Saves the screenshots compared
// with the design files.
import { expect, test } from "@playwright/test";
import { rest, shot, signIn } from "./stack";

test.beforeEach(async () => {
  await rest("session_logs?source=eq.app", { method: "DELETE" });
});

test("sign in screen", async ({ page }) => {
  await page.goto("/");
  await expect(page.getByRole("heading", { name: "BASE", exact: true })).toBeVisible();
  await expect(page).toHaveTitle("BASE");
  await expect(page.locator('meta[name="apple-mobile-web-app-title"]')).toHaveAttribute("content", "BASE"); // home-screen name
  await shot(page, "10-sign-in");
});

test("Today: race, block, today's card, START → RESUME with the clock, Tomorrow → details", async ({ page }) => {
  await page.clock.setSystemTime(new Date("2026-11-30T12:00:00"));
  await signIn(page);
  await expect(page.getByRole("heading", { name: "HYROX", exact: true })).toBeVisible();
  await expect(page.getByText("17 APR 2027 · TARGET 1:00:00")).toBeVisible();
  await expect(page.locator(".countdown")).toContainText("138");
  await expect(page.getByText("BASE · WEEK 1 OF 20")).toBeVisible();
  const card = page.getByRole("region", { name: "Legs + abs" });
  await expect(card.getByText("Lifting · 17:00 · ~60 min")).toBeVisible();
  await expect(card.getByText(/^\+ 5 more · warm-up air bike$/)).toBeVisible();
  await expect(page.getByText("Race run pace")).toBeVisible();
  await shot(page, "02-today", true);

  await page.getByRole("button", { name: "START SESSION" }).click();
  await expect(page.getByRole("timer", { name: "Workout time" })).toBeVisible();
  await page.getByRole("button", { name: "Minimise workout" }).click();
  const resume = page.getByRole("button", { name: /^RESUME · \d+:\d\d$/ });
  await expect(resume).toBeVisible();
  await shot(page, "02-today-resume");
  await resume.click();
  await expect(page.getByRole("timer", { name: "Workout time" })).toBeVisible();
  await page.getByRole("button", { name: "Minimise workout" }).click();

  await page.getByRole("button", { name: /^TOMORROW/ }).click();
  const det = page.getByRole("dialog", { name: "Session details" });
  await expect(det.getByRole("heading", { name: "EASY RUN · 3.5 KM" })).toBeVisible();
  await det.getByRole("button", { name: "Back to today" }).click();
  await expect(det).toHaveCount(0);
});

test("Plan: week/month switch, week nav, month day, session details for lifting, run and HYROX", async ({ page }) => {
  await page.clock.setSystemTime(new Date("2026-11-30T12:00:00"));
  await signIn(page);
  await page.getByRole("button", { name: "Plan", exact: true }).click();

  // Week view.
  await expect(page.getByRole("button", { name: "WEEK", exact: true })).toHaveAttribute("aria-pressed", "true");
  await expect(page.getByRole("heading", { name: "WEEK 1 · BASE" })).toBeVisible();
  await expect(page.getByText(/30 Nov – 6 Dec · 0 \/ 9 done · — \/ 14 km/)).toBeVisible();
  await expect(page.getByRole("button", { name: /^5 km test|^Tempo run/ }).getByText("KEY")).toBeVisible();
  await shot(page, "03-plan-week", true);
  await page.getByRole("button", { name: "Next week" }).click();
  await expect(page.getByRole("heading", { name: "WEEK 2 · BASE" })).toBeVisible();
  await expect(page.getByText(/^Not planned yet/)).toBeVisible();
  await page.getByRole("button", { name: "Previous week" }).click();
  await expect(page.getByRole("button", { name: "Previous week" })).toBeDisabled();

  // Month view.
  await page.getByRole("button", { name: "MONTH", exact: true }).click();
  await expect(page.getByRole("heading", { name: "DECEMBER 2026" })).toBeVisible();
  await expect(page.getByText("Weeks 2+ arrive each Sunday")).toBeVisible();
  await page.getByRole("button", { name: /^WED 2 DEC, 1 session$/ }).click();
  await expect(page.getByRole("heading", { name: "WED 2 DEC" })).toBeVisible();
  await expect(page.getByRole("button", { name: /^HYROX technique/ })).toBeVisible();
  await shot(page, "03-plan-month", true);
  await page.getByRole("button", { name: /^MON 14 DEC/ }).click();
  await expect(page.getByText(/^Not planned yet/)).toBeVisible();

  // Session details: HYROX.
  await page.getByRole("button", { name: /^WED 2 DEC/ }).click();
  await page.getByRole("button", { name: /^HYROX technique/ }).click();
  const det = page.getByRole("dialog", { name: "Session details" });
  await expect(det.getByText("2 ROUNDS · 2:00 BETWEEN")).toBeVisible();
  await expect(det.getByRole("button", { name: "START SESSION" })).toBeVisible();
  await shot(page, "03-session-hyrox", true);
  await det.getByRole("button", { name: "Back to plan" }).click();

  // Run: structure + the watch line, no START.
  await page.getByRole("button", { name: "WEEK", exact: true }).click();
  await page.getByRole("button", { name: /^Easy run · 3.5 km/ }).first().click();
  await expect(det.getByRole("heading", { name: "STRUCTURE" })).toBeVisible();
  await expect(det.getByText("Record it on your Forerunner.")).toBeVisible();
  await expect(det.getByRole("button", { name: "START SESSION" })).toHaveCount(0);
  await shot(page, "03-session-run", true);
  await det.getByRole("button", { name: "Back to plan" }).click();

  // Lifting: exercises, START opens the workout.
  await page.getByRole("button", { name: /^Legs \+ abs/ }).click();
  await expect(det.getByRole("heading", { name: "EXERCISES" })).toBeVisible();
  await expect(det.getByText("Working sets", { exact: true })).toBeVisible();
  await shot(page, "03-session-lifting", true);
  await det.getByRole("button", { name: "START SESSION" }).click();
  await expect(page.getByRole("timer", { name: "Workout time" })).toBeVisible();
});

test("Today says when the coming week was left empty, from Sunday noon", async ({ page }) => {
  await page.clock.setSystemTime(new Date("2026-12-06T10:00:00"));
  await signIn(page);
  await expect(page.getByText("BASE · WEEK 1 OF 20")).toBeVisible();
  await expect(page.getByText("Next week isn't planned yet")).toHaveCount(0);
  await page.clock.setSystemTime(new Date("2026-12-06T12:05:00"));
  await page.reload();
  await expect(page.getByRole("status", { name: "Next week isn't planned yet" })).toContainText("Open your coach on the PC");
  await shot(page, "02-today-week-not-planned", true);
});
