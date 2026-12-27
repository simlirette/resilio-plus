// Fitness (docs/design/hyrox-ui/scores, phase 3): the third ring and its window, filled and empty; nothing overflowing
// at 375 and 390 px. The coach's rows, the Profile reads and the logs are mocked.
import { expect, test, type Page } from "@playwright/test";
import { fitnessView } from "../supabase/functions/_shared/fitness";
import { shot, signIn } from "./stack";

test.use({ serviceWorkers: "block" });

const TODAY = "2026-12-10";
const H = { "access-control-allow-origin": "*" };
const row = (day: string, vdot: number) =>
  ({ day, vdot, confidence: "medium", source: "coach_estimate", race_distance: "10k", race_time_s: 2665, max_hr: 196, max_hr_day: "2026-12-06" });
const ROWS = [row("2026-11-19", 45), row("2026-11-26", 46), row("2026-12-03", 47)];
const WEIGHTS = [{ day: "2026-12-01", kg: 80 }];
const BIRTH = "2002-05-01";
const sets = (w: number, reps: number) => [1, 2, 3].map(() => ({ type: "normal", weight_kg: w, reps, duration_seconds: null, distance_meters: null, done: true }));
const LIFTS = {
  id: "x_lifts", planned_session_id: null, date: "2026-11-15", kind: "strength", title: "Extra session", status: "done",
  started_at: "2026-11-15T17:00:00Z", ended_at: "2026-11-15T18:00:00Z", rpe: 7, notes: "", flag_for_coach: false, source: "app",
  deleted: false, updated_at: "2026-11-15T18:00:00Z",
  payload: { exercises: [
    { template_id: "D04AC939", title: "Back Squat (Barbell)", section: "main", sets: sets(100, 5) },
    { template_id: "79D0BB3A", title: "Bench Press (Barbell)", section: "main", sets: sets(80, 5) },
    { template_id: "55E6546F", title: "Bent Over Row (Barbell)", section: "main", sets: sets(70, 8) },
  ] },
};

test.beforeEach(async ({ page }) => {
  await page.clock.setSystemTime(new Date(`${TODAY}T12:00:00`));
  await page.route("**/functions/v1/wellness", (r) => r.abort());
  await page.route("**/rest/v1/wellness_days*", (r) => r.fulfill({ json: [], headers: H }));
  await page.route("**/rest/v1/wellness_sync_state*", (r) => r.fulfill({ json: [], headers: H }));
});

async function open(page: Page, o: { rows: unknown[]; weights: unknown[]; birth: string | null; logs: unknown[] }) {
  await page.addInitScript(() => localStorage.removeItem("hyrox.fitness.v1"));
  await page.route("**/rest/v1/fitness_inputs*", (r) => r.fulfill({ json: o.rows, headers: H }));
  await page.route("**/rest/v1/body_weights*", (r) => r.fulfill({ json: o.weights, headers: H }));
  await page.route("**/rest/v1/athlete_profile*", (r) =>
    r.fulfill({ json: o.birth ? [{ birth_date: o.birth }] : [], headers: H }));
  await page.route("**/rest/v1/session_logs*", (r) =>
    r.request().method() === "GET" ? r.fulfill({ json: o.logs, headers: H }) : r.continue());
  await signIn(page);
}

const resolve = (id: string | null | undefined) => id ?? null;

test("Fitness: the ring's score opens the window; the parts, the areas, where you are now; X closes", async ({ page }) => {
  const expected = fitnessView({ rows: ROWS, weights: WEIGHTS, birth: BIRTH, logs: [LIFTS], resolve }, TODAY);
  expect(expected.score).not.toBeNull();
  await open(page, { rows: ROWS, weights: WEIGHTS, birth: BIRTH, logs: [LIFTS] });
  const card = page.getByRole("region", { name: "How you are today" });
  const ring = card.getByRole("button", { name: `Fitness ${expected.score} out of 100. Open details` });
  await expect(ring).toBeVisible();
  await ring.click();
  const w = page.getByRole("dialog", { name: "Fitness" });
  await expect(w.getByRole("heading", { name: "FITNESS" })).toBeVisible();
  await expect(w.getByText(expected.sentence!)).toBeVisible();
  await expect(w.getByRole("img", { name: "Fitness each week over the last 3 weeks" })).toBeVisible();
  await expect(w.getByText("Endurance counts for 65%")).toBeVisible();
  await expect(w.getByText("Your best recent lifts for your body weight")).toBeVisible();
  for (const k of ["Leg", "Press", "Pull"]) await expect(w.locator(".scw-areas > div", { hasText: k }).locator("b")).not.toHaveText("—");
  await expect(w.locator(".scw-now", { hasText: "10 km time" }).locator("b")).toHaveText("44:25");
  await expect(w.getByText("Estimated from your runs · 3 Dec")).toBeVisible();
  await expect(w.locator(".scw-now", { hasText: "Max heart rate" }).locator("b")).toHaveText("196 bpm");
  await expect(w.getByText("Highest in a hard session · 6 Dec")).toBeVisible();
  await shot(page, "scores-04-fitness", true);
  await w.getByRole("button", { name: "Close" }).click();
  await expect(w).toBeHidden();
  await expect(ring).toBeFocused();
});

test("Fitness: nothing yet — a dash on the ring, never 0; the window says what is missing", async ({ page }) => {
  await open(page, { rows: [], weights: [], birth: null, logs: [] });
  const ring = page.getByRole("region", { name: "How you are today" }).getByRole("button", { name: "Fitness no score. Open details" });
  await expect(ring).toBeVisible();
  await ring.click();
  const w = page.getByRole("dialog", { name: "Fitness" });
  for (const m of ["Add your age in Profile.", "Add your body weight in Profile.", "Log a leg, a press and a pull lift.",
    "Your coach hasn't sent a running estimate yet."]) await expect(w.getByText(m)).toBeVisible();
  await expect(w.locator(".scw-now b")).toHaveText(["—", "—", "—"]);
  await expect(w.getByText("0", { exact: true })).toHaveCount(0);
  await page.keyboard.press("Escape");
  await expect(w).toBeHidden();
});

for (const width of [375, 390]) {
  test(`Fitness: nothing overflows at ${width} px`, async ({ page }) => {
    await page.setViewportSize({ width, height: 844 });
    await open(page, { rows: ROWS, weights: WEIGHTS, birth: BIRTH, logs: [LIFTS] });
    await page.getByRole("button", { name: /^Fitness \d+ out of 100\. Open details$/ }).click();
    await expect(page.getByRole("dialog", { name: "Fitness" })).toBeVisible();
    const res = await page.evaluate(() => {
      const wide = document.documentElement.scrollWidth > window.innerWidth + 1;
      const sel = ".scw-big span, .scw-fpart span, .scw-fpart b, .scw-areas span, .scw-areas b, .scw-now span, .scw-now b, .scw-axis span";
      const bad = Array.from(document.querySelectorAll<HTMLElement>(sel)).filter((e) => e.scrollWidth > e.clientWidth + 1).map((e) => e.textContent);
      return { wide, bad };
    });
    expect(res).toEqual({ wide: false, bad: [] });
  });
}
