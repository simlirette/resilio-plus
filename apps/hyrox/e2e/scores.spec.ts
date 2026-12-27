// Today's scores (docs/design/hyrox-ui/scores, phase 1): the three rings, the readiness lines, the Recovery and Sleep
// windows (open, close with X / scrim / Escape), four tabs, nothing overflowing at 375 and 390 px. Wellness reads are mocked.
import { expect, test, type Page } from "@playwright/test";
import { shot, signIn } from "./stack";

// Service workers hide requests from page.route.
test.use({ serviceWorkers: "block" });

const TODAY = "2026-12-10";
const iso = (i: number) => new Date(Date.UTC(2026, 11, 10 + i)).toISOString().slice(0, 10);
const row = (day: string, vals: Record<string, number>) => ({ day, vals, src: {}, rejected: {}, resolved_at: `${day}T06:00:00Z` });
/** 40 nights at a steady normal, one night with no data, then last night. */
const DAYS = [
  ...Array.from({ length: 40 }, (_, i) => iso(i - 40)).filter((d) => d !== iso(-2))
    .map((d, i) => row(d, { hrv: 60 + (i % 7), avgSleepingHR: 62, sleepSecs: 26400 + (i % 5) * 300, sleepScore: 74 })),
  row(TODAY, { hrv: 81, avgSleepingHR: 57, sleepSecs: 29400, sleepScore: 83, deepSecs: 5100, remSecs: 6000, lightSecs: 18300, interruptionSecs: 1860 }),
];
const state = (last_success_at: string | null, last_error: string | null = null) =>
  [{ source: "polar", last_attempt_at: "2026-12-10T06:00:00Z", last_success_at, last_error },
    { source: "intervals", last_attempt_at: "2026-12-10T06:00:00Z", last_success_at: "2026-12-10T06:00:00Z", last_error: null }];

test.beforeEach(async ({ page }) => {
  await page.clock.setSystemTime(new Date(`${TODAY}T12:00:00`));
  await page.route("**/functions/v1/wellness", (r) => r.abort()); // a failed refresh still shows the stored data
});

async function open(page: Page, days: unknown[], states: unknown[]) {
  await page.addInitScript(() => localStorage.removeItem("hyrox.wellness.v1"));
  await page.route("**/rest/v1/wellness_days*", (r) => r.fulfill({ json: days, headers: { "access-control-allow-origin": "*" } }));
  await page.route("**/rest/v1/wellness_sync_state*", (r) => r.fulfill({ json: states, headers: { "access-control-allow-origin": "*" } }));
  // no coach fitness rows (phase 3): the Fitness ring stays empty whatever the local database holds
  await page.route("**/rest/v1/fitness_inputs*", (r) => r.fulfill({ json: [], headers: { "access-control-allow-origin": "*" } }));
  await signIn(page);
}

/** Text that is clipped or wider than its box, and a page wider than the screen. */
async function overflow(page: Page, sel: string) {
  return page.evaluate((s) => {
    const wide = document.documentElement.scrollWidth > window.innerWidth + 1;
    const bad = Array.from(document.querySelectorAll<HTMLElement>(s)).filter((e) => e.scrollWidth > e.clientWidth + 1).map((e) => e.textContent);
    return { wide, bad };
  }, sel);
}
const TEXT = ".sc-ring .k, .sc-ring .n, .sc-ready span, .wk-row span, .scw-big span, .scw-part span, .scw-areas span, .scw-areas b, .scw-days span, .scw-stage span, .scw-stage b, .scw-axis span";

test("Today: three rings, readiness, Recovery and Sleep windows open and close; five tabs", async ({ page }) => {
  await open(page, DAYS, state("2026-12-10T06:00:00Z"));
  const card = page.getByRole("region", { name: "How you are today" });
  const recovery = card.getByRole("button", { name: /^Recovery \d+ out of 100\. Open details$/ });
  await expect(recovery).toBeVisible();
  await expect(card.getByRole("button", { name: "Sleep 83 out of 100. Open details" })).toBeVisible();
  await expect(card.getByRole("button", { name: "Fitness no score. Open details" })).toBeVisible();
  await expect(card.getByText(/^(Ready to train hard|Ready, but your legs are tired|Go easy today)$/)).toBeVisible();
  await expect(page.getByText("Sessions done")).toHaveCount(0);
  await expect(page.getByText("Run this week")).toBeVisible();
  await expect(page.locator("nav.tabs2 button")).toHaveText(["Today", "Plan", "Log", "Progress", "Profile"]);
  await shot(page, "scores-01-today", true);

  // Recovery: X closes, focus goes back to the ring.
  await recovery.click();
  const rw = page.getByRole("dialog", { name: "Recovery" });
  await expect(rw.getByRole("heading", { name: "RECOVERY" })).toBeVisible();
  await expect(rw.getByText("Heart rhythm (HRV)")).toBeVisible();
  await expect(rw.getByText("81 ms · normal 63")).toBeVisible();
  await expect(rw.getByText("57 bpm · normal 62")).toBeVisible();
  await expect(rw.getByText("Grey band: your usual range")).toBeVisible();
  await expect(rw.locator("circle[stroke-dasharray='2 2']")).toHaveCount(1); // the night with no data
  await expect(rw.getByRole("button", { name: "Close" })).toBeFocused();
  await shot(page, "scores-02-recovery");
  await rw.getByRole("button", { name: "Close" }).click();
  await expect(rw).toHaveCount(0);
  await expect(recovery).toBeFocused();

  // Sleep: Escape closes.
  await card.getByRole("button", { name: /^Sleep / }).click();
  const sw = page.getByRole("dialog", { name: "Sleep" });
  await expect(sw.getByText("Good night")).toBeVisible();
  await expect(sw.getByText(/^You slept 8 h 10, about .* than usual\.$/)).toBeVisible();
  await expect(sw.getByText(/Tuesday has no data\.$/)).toBeVisible();
  await expect(sw.getByText("1 h 25")).toBeVisible();
  await shot(page, "scores-03-sleep");
  await page.keyboard.press("Escape");
  await expect(sw).toHaveCount(0);

  // Fitness: still opens; a tap on the scrim closes.
  await card.getByRole("button", { name: /^Fitness / }).click();
  const fw = page.getByRole("dialog", { name: "Fitness" });
  await expect(fw.locator(".scw-big .n")).toHaveText("— / 100");
  await page.mouse.click(195, 20);
  await expect(fw).toHaveCount(0);
});

for (const width of [375, 390]) {
  test(`nothing overflows at ${width} px`, async ({ page }) => {
    await page.setViewportSize({ width, height: 812 });
    await open(page, DAYS, state("2026-12-08T06:00:00Z"));
    expect(await overflow(page, TEXT)).toEqual({ wide: false, bad: [] });
    for (const name of [/^Recovery /, /^Sleep /]) {
      await page.getByRole("button", { name }).click();
      await expect(page.getByRole("dialog")).toBeVisible();
      expect(await overflow(page, TEXT)).toEqual({ wide: false, bad: [] });
      await page.keyboard.press("Escape");
    }
  });
}

test("no data: dashes on empty tracks, never 0; the windows still open", async ({ page }) => {
  await open(page, [], state(null));
  const card = page.getByRole("region", { name: "How you are today" });
  for (const n of ["Recovery", "Sleep", "Fitness"]) await expect(card.getByRole("button", { name: `${n} no score. Open details` })).toBeVisible();
  await expect(card.locator(".sc-ring .n")).toHaveText(["—", "—", "—"]);
  await expect(card.getByText("No data last night")).toBeVisible();
  await expect(card.getByText("Go by how you feel.")).toBeVisible();
  await card.getByRole("button", { name: /^Recovery / }).click();
  const rw = page.getByRole("dialog", { name: "Recovery" });
  await expect(rw.getByText("Polar hasn't sent any data yet.")).toBeVisible();
  await expect(rw.locator(".scw-big .n")).toHaveText("— / 100");
});

test("Polar stale: one line at the top of both windows, never the raw error", async ({ page }) => {
  await open(page, DAYS, state("2026-12-08T06:00:00Z", "auth: Polar token rejected: reconnect"));
  await page.getByRole("button", { name: /^Recovery / }).click();
  await expect(page.getByRole("dialog").getByText("Polar's last update was 2 days ago.")).toBeVisible();
  await expect(page.getByText(/token rejected/)).toHaveCount(0);
  await page.keyboard.press("Escape");
  await page.getByRole("button", { name: /^Sleep / }).click();
  await expect(page.getByRole("dialog").getByText("Polar's last update was 2 days ago.")).toBeVisible();
});

test("normal still building: no Recovery score, the nights so far", async ({ page }) => {
  await open(page, DAYS.slice(-4), state("2026-12-10T06:00:00Z"));
  const card = page.getByRole("region", { name: "How you are today" });
  await expect(card.getByText(/^Your score shows after 7 nights\. \d of 7 so far\.$/)).toBeVisible();
  await expect(card.getByRole("button", { name: "Recovery no score. Open details" })).toBeVisible();
});

test("no race goal: block name, one line WEEK n OF m · ENDS date, the bar; one run row", async ({ page }) => {
  await page.route("**/rest/v1/plan_meta*", async (r) => {
    const res = await r.fetch();
    const body = await res.json();
    const noRace = (m: { goal: Record<string, unknown> }) => ({ ...m, goal: { ...m.goal, type: "general_fitness" } });
    await r.fulfill({ response: res, json: Array.isArray(body) ? body.map(noRace) : noRace(body) });
  });
  await open(page, DAYS, state("2026-12-10T06:00:00Z"));
  await expect(page.getByRole("heading", { name: "BASE BLOCK" })).toBeVisible();
  await expect(page.getByText(/^WEEK 2 OF \d+ · ENDS \d+ [A-Z]{3}$/)).toBeVisible();
  await expect(page.locator(".countdown")).toHaveCount(0);
  await expect(page.locator(".blockp .row1")).toHaveCount(0);
  await expect(page.getByText("Race run pace")).toHaveCount(0);
  await expect(page.locator(".wk-row")).toHaveCount(1);
  await shot(page, "scores-01-today-norace");
});
