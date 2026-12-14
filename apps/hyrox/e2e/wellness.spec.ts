// Wellness tab (wellness-handoff 01-04): Today card → tab → select a day → HRV page → back; the edge states.
// The main test seeds wellness rows with the local secret key and removes them after; the others mock the reads.
import { expect, test, type Page } from "@playwright/test";
import { rest, shot, signIn } from "./stack";

// Service workers hide requests from page.route.
test.use({ serviceWorkers: "block" });

const DAYS = Array.from({ length: 10 }, (_, i) => `2026-12-${String(i + 1).padStart(2, "0")}`);
const dayRow = (day: string, i: number) => ({
  day, resolved_at: "2026-12-10T06:00:00Z", rejected: {},
  vals: { hrv: 50 + i, sleepSecs: 25000 + i * 60, avgSleepingHR: 56, restingHR: 56, breathingRate: 14.2, deepSecs: 4900, remSecs: 5400,
    lightSecs: 15000, interruptionSecs: 1080, sleepScore: 79, rechargeStatus: 4, ansCharge: 3.1, steps: 9000, activeKcal: 612 },
  src: { hrv: "polar", sleepSecs: "polar", avgSleepingHR: "polar", restingHR: "intervals", breathingRate: "polar", steps: "polar", activeKcal: "polar" },
});
const state = (source: string, last_success_at: string, last_error: string | null = null) =>
  ({ source, last_attempt_at: "2026-12-10T06:00:00Z", last_success_at, last_error });
const FRESH = [state("polar", "2026-12-10T06:00:00Z"), state("intervals", "2026-12-10T06:00:00Z")];

let athlete = "";
const clean = async () => {
  for (const t of ["wellness_days", "wellness_sync_state"]) await rest(`${t}?athlete_id=eq.${athlete}`, { method: "DELETE" });
};

test.beforeAll(async () => {
  athlete = (await (await rest("athletes?select=id")).json())[0].id;
  await clean();
  for (const [t, rows] of [["wellness_days", DAYS.map(dayRow)], ["wellness_sync_state", FRESH]] as const) {
    const r = await rest(t, { method: "POST", body: JSON.stringify(rows.map((x) => ({ athlete_id: athlete, ...x }))) });
    expect(r.ok, `seed ${t}`).toBe(true);
  }
});
test.afterAll(clean);

test.beforeEach(async ({ page }) => {
  await page.clock.setSystemTime(new Date("2026-12-10T12:00:00"));
  await page.route("**/functions/v1/wellness", (r) => r.abort()); // a failed refresh still shows the stored data
});

async function openWith(page: Page, days: unknown[], states: unknown[]) {
  await page.route("**/rest/v1/wellness_days*", (r) => r.fulfill({ json: days, headers: { "access-control-allow-origin": "*" } }));
  await page.route("**/rest/v1/wellness_sync_state*", (r) => r.fulfill({ json: states, headers: { "access-control-allow-origin": "*" } }));
  await signIn(page);
  await page.getByRole("button", { name: "Wellness", exact: true }).click();
  await expect(page.getByRole("heading", { name: "WELLNESS" })).toBeVisible();
}

/** Elements matching `sel` whose text is clipped or runs over more than one line. */
const badText = (page: Page, sel: string) => page.locator(sel).evaluateAll((els) => els.filter((e) => {
  const r = document.createRange(); r.selectNodeContents(e);
  const lines = new Set(Array.from(r.getClientRects(), (b) => Math.round(b.top))).size;
  return lines > 1 || e.scrollWidth > e.clientWidth + 1;
}).map((e) => e.textContent));

test("Today card → Wellness tab → day → HRV page → back; offline keeps the data", async ({ page, context }) => {
  await signIn(page);
  const card = page.getByRole("button", { name: /^Last night: HRV 59 ms/ });
  await expect(card).toBeVisible();
  await shot(page, "w02-today", true);
  await card.click();
  await expect(page.getByRole("heading", { name: "WELLNESS" })).toBeVisible();
  await expect(page.locator("nav.tabs2 button")).toHaveCount(5);
  await expect(page.getByText("5 ms above your normal")).toBeVisible();
  await expect(page.getByRole("region", { name: "Resting HR 56 bpm" }).getByText("VIA INTERVALS")).toBeVisible();
  await expect(page.getByRole("region", { name: "VO2max no value" }).getByText("—")).toBeVisible();
  await shot(page, "w01-wellness", true);
  expect(await badText(page, ".w-tile .w-lbl, .w-tag, .w-act .w-mute")).toEqual([]);

  await page.getByRole("button", { name: /^Mon 7 Dec, HRV 56/ }).click();
  await expect(page.getByText("Sun 6 → Mon 7")).toBeVisible();
  await page.getByRole("button", { name: /Open HRV details/ }).click();
  const hrv = page.getByRole("dialog", { name: "Heart rate variability" });
  await expect(hrv).toBeVisible();
  await hrv.getByRole("button", { name: "Back to wellness" }).click();
  await expect(hrv).toHaveCount(0);

  await page.getByRole("button", { name: /^Thu 10 Dec, HRV 59/ }).click();
  await page.getByRole("button", { name: /Open HRV details/ }).click();
  await shot(page, "w03-hrv");
  expect((await hrv.locator(".w-chart").boundingBox())!.height).toBe(150);
  expect((await hrv.locator(".w-chart .bar.sel").boundingBox())!.height).toBeGreaterThan(50);
  await hrv.getByRole("button", { name: "90 NIGHTS" }).click();
  await expect(hrv.getByRole("button", { name: "90 NIGHTS" })).toHaveAttribute("aria-pressed", "true");
  await shot(page, "w03-hrv-90");
  await hrv.getByRole("button", { name: "Back to wellness" }).click();

  await context.setOffline(true);
  await page.getByRole("button", { name: "Today", exact: true }).click();
  await page.getByRole("button", { name: "Wellness", exact: true }).click();
  await expect(page.getByText("5 ms above your normal")).toBeVisible();
});

test("last night not in yet: yesterday's values stay, with their day", async ({ page }) => {
  await openWith(page, DAYS.slice(0, 9).map(dayRow), FRESH);
  await expect(page.getByText("Your Loop hasn't synced last night yet")).toBeVisible();
  await expect(page.getByRole("region", { name: "Sleeping HR 56 bpm" }).getByText("WED 9")).toBeVisible();
  await shot(page, "w04-missing", true);
  await page.getByRole("button", { name: "Today", exact: true }).click();
  await expect(page.getByRole("button", { name: "Last night not in yet. Open Wellness" })).toBeVisible();
});

test("normal still building + an ignored value", async ({ page }) => {
  const days = DAYS.slice(6).map(dayRow);
  const last = days[3] as { vals: Record<string, number>; rejected: object };
  delete last.vals.restingHR;
  last.rejected = { restingHR: [{ value: 123, source: "intervals", reason: "outside 30-100" }] };
  await openWith(page, days, FRESH);
  await expect(page.getByText("3 of 7 nights")).toBeVisible();
  await expect(page.getByText("Intervals.icu sent 123 bpm. Ignored: outside 30–100.")).toBeVisible();
  await expect(page.getByText("Resting HR 123 from Intervals.icu ignored: outside 30–100")).toBeVisible();
  await shot(page, "w04-building", true);
});

test("a failing source: reconnect card, never the raw error", async ({ page }) => {
  await openWith(page, DAYS.map(dayRow), [state("polar", "2026-12-08T06:00:00Z", "auth: Polar token rejected: reconnect with `resilio polar auth url`"), FRESH[1]]);
  const card = page.getByRole("region", { name: "Polar stopped answering" });
  await expect(card.getByText(/Reconnect Polar on the PC\./)).toBeVisible();
  await expect(page.getByText(/token rejected|resilio polar/)).toHaveCount(0);
  await shot(page, "w04-failing", true);
});

test("nothing synced: empty tab, no Today card", async ({ page }) => {
  await openWith(page, [], []);
  await expect(page.getByText(/^No wellness data yet/)).toBeVisible();
  await page.getByRole("button", { name: "Today", exact: true }).click();
  await expect(page.getByRole("button", { name: /^Last night/ })).toHaveCount(0);
});
