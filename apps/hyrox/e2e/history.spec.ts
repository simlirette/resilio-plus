// UI3: Log (04) with filters, logged session (08) + EDIT, logged run (12), Progress (05) → exercise history (11),
// extra-session sheet (09). Saves the screenshots compared with the design files.
import { expect, test } from "@playwright/test";
import { rest, shot, signIn } from "./stack";

test.beforeEach(async () => {
  await rest("session_logs?source=eq.app", { method: "DELETE" });
});

test("Log: filters, a logged lifting session with EDIT, a logged run with its plan", async ({ page }) => {
  await page.clock.setSystemTime(new Date("2026-12-01T12:00:00"));
  await signIn(page);
  // Log today's planned run by hand (LOG → nothing on Strava → enter manually), so the Log has a run.
  await page.route("**/functions/v1/strava", (route) => route.fulfill({
    status: 200, headers: { "Access-Control-Allow-Origin": "*", "Access-Control-Allow-Headers": "*", "Content-Type": "application/json" },
    body: JSON.stringify({ runs: [] }),
  }));
  await page.getByRole("group", { name: "Easy run · 3.5 km: actions" }).getByRole("button", { name: "LOG" }).click();
  await page.getByRole("button", { name: "ENTER MANUALLY" }).click();
  await page.getByLabel("Distance in km").fill("3.6");
  await page.getByLabel("Time").fill("24:30");
  await page.getByRole("button", { name: "Finish session" }).click();
  await expect(page.getByRole("button", { name: /^VIEW YOUR LOG · 3.6 KM/ })).toBeVisible();

  await page.getByRole("button", { name: "Log", exact: true }).click();
  await expect(page.getByRole("heading", { name: "LOG", exact: true })).toBeVisible();
  await expect(page.getByRole("region", { name: "THIS WEEK" })).toContainText("1 session · 3.6 km");
  await expect(page.getByRole("heading", { name: /^LAST WEEK · 23–29 NOV$/ })).toBeVisible();
  await shot(page, "04-log", true);

  // Filters.
  await page.getByRole("button", { name: "RUNS", exact: true }).click();
  await expect(page.getByRole("button", { name: "RUNS", exact: true })).toHaveAttribute("aria-pressed", "true");
  await expect(page.locator(".lrow")).toHaveCount(1);
  await page.getByRole("button", { name: "HYROX", exact: true }).click();
  await expect(page.getByText("Nothing logged yet")).toBeVisible();
  await page.getByRole("button", { name: "LIFTING", exact: true }).click();
  await expect(page.locator(".lrow").first()).toContainText("Hevy");

  // A logged lifting session (Hevy import): stats, every exercise, EDIT reopens it.
  await page.locator(".lrow").first().click();
  const s = page.getByRole("dialog", { name: "Logged session" });
  await expect(s.getByRole("heading", { name: "WHAT YOU DID" })).toBeVisible();
  await expect(s.getByText("Volume", { exact: true })).toBeVisible();
  await shot(page, "08-logged-session", true);
  await s.getByRole("button", { name: "EDIT" }).click();
  await expect(page.getByRole("timer", { name: "Workout time" })).toBeVisible();
  await page.getByRole("button", { name: "Minimise workout" }).click();

  // The run: stats, plan match, note for the coach.
  await page.getByRole("button", { name: "Log", exact: true }).click();
  await page.getByRole("button", { name: /^TUE 1 Easy run/ }).click();
  const r = page.getByRole("dialog", { name: "Logged run" });
  await expect(r.getByText("3.6 km", { exact: true })).toBeVisible();
  await expect(r.getByText("24:30", { exact: true })).toBeVisible();
  await expect(r.getByText(/^Planned: 3.5 km at 6:50–7:20 \/km/)).toBeVisible();
  await r.getByLabel(/note for the coach/i).fill("e2e legs heavy");
  await shot(page, "12-logged-run", true);
  await r.getByRole("button", { name: "Back to log" }).click();
  await expect(page.getByRole("button", { name: /^TUE 1 Easy run/ })).toContainText("e2e legs heavy");
});

test("Progress: this week, run km, key lifts → one lift's history", async ({ page }) => {
  await page.clock.setSystemTime(new Date("2026-11-30T12:00:00"));
  await signIn(page);
  await page.getByRole("button", { name: "Progress", exact: true }).click();
  await expect(page.getByRole("heading", { name: "PROGRESS" })).toBeVisible();
  await expect(page.getByRole("region", { name: "This week" })).toContainText("0 / 9");
  await expect(page.getByText("This week · plan")).toBeVisible();
  await expect(page.getByText("No station test yet")).toBeVisible();
  await expect(page.locator(".liftrow")).toHaveCount(4);
  for (const c of ["Squat", "Press", "Deadlift", "Row"]) await expect(page.getByRole("button", { name: new RegExp(`^${c}: `) })).toBeVisible();
  await shot(page, "05-progress", true);

  const first = page.locator(".liftrow").first();
  const name = (await first.locator(".nm").textContent())!;
  await first.click();
  const h = page.getByRole("dialog", { name: "Exercise history" });
  await expect(h.getByRole("heading", { name: name.toUpperCase() })).toBeVisible();
  await expect(h.getByRole("img", { name: /^Best set weight per session/ })).toBeVisible();
  await expect(h.getByRole("heading", { name: "RECENT SESSIONS" })).toBeVisible();
  await shot(page, "11-exercise-history", true);
  await h.getByRole("button", { name: "Back to progress" }).click();
  await expect(h).toHaveCount(0);
});

test("new-session sheet: LOG NOW · PLAN · CREATE; LIFTING selected by default, HYROX selectable, CANCEL closes", async ({ page }) => {
  await page.clock.setSystemTime(new Date("2026-11-30T12:00:00"));
  await signIn(page);
  await page.getByRole("button", { name: "+ New session" }).click();
  const sheet = page.getByRole("dialog", { name: "New session" });
  await expect(sheet.getByRole("group", { name: "What" }).getByRole("button")).toHaveText([/^LOG NOW/, /^PLAN/, /^CREATE/]);
  await sheet.getByRole("button", { name: /^LOG NOW/ }).click();
  await expect(sheet.getByRole("radio", { name: /^LIFTING/ })).toHaveAttribute("aria-checked", "true");
  await sheet.getByRole("radio", { name: /^HYROX/ }).click();
  await expect(sheet.getByRole("radio", { name: /^HYROX/ })).toHaveAttribute("aria-checked", "true");
  await expect(sheet.getByRole("radio", { name: /^LIFTING/ })).toHaveAttribute("aria-checked", "false");
  await shot(page, "09-extra-session-sheet");
  await sheet.getByRole("button", { name: "CANCEL" }).click();
  await expect(sheet).toHaveCount(0);
});
