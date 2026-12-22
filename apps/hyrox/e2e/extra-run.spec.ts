// "+ New session" → LOG NOW → RUN: attach a Strava run or type km + time. Strava is mocked at the
// `strava` Edge Function URL, as in run-actions.spec.ts.
import { expect, test, type Page } from "@playwright/test";
import { rest, shot, signIn } from "./stack";

type Row = { id: string; planned_session_id: string | null; kind: string; status: string; source: string; date: string; payload: Record<string, unknown> };
const extraRun = async (): Promise<Row | undefined> =>
  ((await (await rest("session_logs?kind=eq.run&planned_session_id=is.null&deleted=is.false&select=*")).json()) as Row[])[0];

const STRAVA_RUN = {
  id: "16230001", name: "Morning Run", start: "2026-12-01T12:10:00Z", local: "2026-12-01T07:10:00", distance_km: 3.62,
  moving_s: 1395, elapsed_s: 1420, pace_s_per_km: 385, avg_hr: 139, max_hr: 151, attached_log_id: null,
};

async function mockStrava(page: Page, runs: object[]) {
  await page.route("**/functions/v1/strava", async (route) => {
    const cors = { "Access-Control-Allow-Origin": "*", "Access-Control-Allow-Headers": "*", "Access-Control-Allow-Methods": "POST, OPTIONS" };
    if (route.request().method() === "OPTIONS") return route.fulfill({ status: 200, headers: cors });
    const body = route.request().postDataJSON() as { action: string };
    const json = body.action === "runs" ? { runs } : { run: { ...STRAVA_RUN, laps: [], splits: [] } };
    await route.fulfill({ status: 200, headers: { ...cors, "Content-Type": "application/json" }, body: JSON.stringify(json) });
  });
}

async function openExtraRun(page: Page) {
  await page.getByRole("button", { name: "+ New session" }).click();
  const sheet = page.getByRole("dialog", { name: "New session" });
  await sheet.getByRole("button", { name: /^LOG NOW/ }).click();
  await expect(sheet.getByRole("radiogroup", { name: "Session type" }).getByRole("radio")).toHaveText([/LIFTING/, /HYROX/, /RUN/]);
  await sheet.getByRole("radio", { name: /RUN/ }).click();
  await shot(page, "09-extra-run");
  await sheet.getByRole("button", { name: "LOG RUN" }).click();
  return page.getByRole("dialog", { name: "Log from Strava" });
}

test.beforeEach(async ({ page }) => {
  await rest("session_logs?source=in.(app,strava)", { method: "DELETE" });
  await page.clock.setSystemTime(new Date("2026-12-01T09:00:00"));
});

test.afterAll(async () => {
  await rest("session_logs?source=in.(app,strava)", { method: "DELETE" });
});

test("extra run from Strava: attached, unplanned, shown on its day", async ({ page }) => {
  await mockStrava(page, [STRAVA_RUN]);
  await signIn(page);
  const sheet = await openExtraRun(page);
  await sheet.getByRole("button", { name: /3\.62/ }).click();
  await expect(page.getByText("Not in the plan. It counts as an extra run in this week's total.")).toBeVisible();
  await expect.poll(async () => { const l = await extraRun(); return l && [l.id.startsWith("x_"), l.status, l.source, l.date, l.payload.distance_km]; })
    .toEqual([true, "done", "strava", "2026-12-01", 3.62]);
});

test("extra run by hand: closing the sheet leaves nothing; km + time → done; no CANCEL · LOG · MOVE on it", async ({ page }) => {
  await mockStrava(page, []);
  await signIn(page);
  let sheet = await openExtraRun(page);
  await expect(sheet.getByText("No run found on Strava")).toBeVisible();
  await page.locator(".sheet2").click({ position: { x: 5, y: 5 } }); // Sheet2 closes on a backdrop tap
  await expect(sheet).toBeHidden();
  expect(await extraRun()).toBeUndefined();

  sheet = await openExtraRun(page);
  await expect(sheet.getByText("No run found on Strava")).toBeVisible();
  await sheet.getByRole("button", { name: "ENTER MANUALLY" }).click();
  await page.getByLabel("Distance in km").fill("5");
  await page.getByLabel("Distance in km").blur();
  await page.getByLabel("Time").fill("27:30");
  await page.getByRole("button", { name: "Finish session" }).click();
  await expect.poll(async () => { const l = await extraRun(); return l && [l.status, l.source, l.payload.distance_km, l.payload.duration_seconds]; })
    .toEqual(["done", "app", 5, 1650]);
  // Back on Today: the extra run is listed with its km, without CANCEL · LOG · MOVE.
  await expect(page.getByRole("button", { name: /^VIEW YOUR LOG · 5 KM/ })).toBeVisible();
  await expect(page.getByRole("group", { name: "Extra run: actions" })).toHaveCount(0);
});
