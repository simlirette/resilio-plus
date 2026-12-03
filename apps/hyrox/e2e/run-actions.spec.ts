// CANCEL · LOG · MOVE on a planned run (Today card 02, session details 03). Strava is mocked at the
// `strava` Edge Function URL: the app never sees a Strava secret, the function is unit-tested on its own.
import { expect, test, type Page } from "@playwright/test";
import { rest, shot, signIn } from "./stack";

const RUN = "Easy run · 3.5 km";
const bar = (page: Page) => page.getByRole("group", { name: `${RUN}: actions` }).first();

type LogRow = { id: string; status: string; source: string; notes: string; flag_for_coach: boolean; deleted: boolean; date: string; payload: Record<string, unknown> };
const runLog = async (): Promise<LogRow | undefined> =>
  ((await (await rest("session_logs?kind=eq.run&source=in.(app,strava)&deleted=is.false&select=*")).json()) as LogRow[])[0];

const STRAVA_RUN = {
  id: "16230001", name: "Morning Run", start: "2026-12-01T12:10:00Z", local: "2026-12-01T07:10:00", distance_km: 3.62,
  moving_s: 1395, elapsed_s: 1420, pace_s_per_km: 385, avg_hr: 139, max_hr: 151, attached_log_id: null,
};
const OTHER_RUN = { ...STRAVA_RUN, id: "16220002", start: "2026-11-30T12:00:00Z", local: "2026-11-30T07:00:00", distance_km: 5.01,
  moving_s: 1830, pace_s_per_km: 365, attached_log_id: "log_w_other" };

/** Mock the Edge Function: `runs` → list, `run` → detail with 1 km laps. Records the calls. */
async function mockStrava(page: Page, runs: object[]) {
  const calls: { action: string; id?: string }[] = [];
  await page.route("**/functions/v1/strava", async (route) => {
    const cors = { "Access-Control-Allow-Origin": "*", "Access-Control-Allow-Headers": "*", "Access-Control-Allow-Methods": "POST, OPTIONS" };
    if (route.request().method() === "OPTIONS") return route.fulfill({ status: 200, headers: cors });
    const body = route.request().postDataJSON() as { action: string; id?: string };
    calls.push(body);
    const json = body.action === "runs" ? { runs } : { run: { ...STRAVA_RUN,
      laps: [1, 2, 3].map((n) => ({ n, distance_km: 1, moving_s: 380 + n, pace_s_per_km: 380 + n, avg_hr: 135 + n, max_hr: 145 + n }))
        .concat([{ n: 4, distance_km: 0.62, moving_s: 252, pace_s_per_km: 406, avg_hr: 142, max_hr: 151 }]),
      splits: [] } };
    await route.fulfill({ status: 200, headers: { ...cors, "Content-Type": "application/json" }, body: JSON.stringify(json) });
  });
  return calls;
}

test.beforeEach(async ({ page }) => {
  await rest("session_logs?source=in.(app,strava)", { method: "DELETE" });
  await rest("session_overrides?planned_session_id=neq.none", { method: "DELETE" });
  await page.clock.setSystemTime(new Date("2026-12-01T09:00:00"));
});

test.afterAll(async () => {
  await rest("session_logs?source=in.(app,strava)", { method: "DELETE" });
  await rest("session_overrides?planned_session_id=neq.none", { method: "DELETE" });
});

test("the run card has CANCEL · LOG · MOVE; CANCEL with a note → missed, flagged, undo from the log", async ({ page }) => {
  await signIn(page);
  const b = bar(page);
  await expect(b.getByRole("button")).toHaveText(["CANCEL", "LOG", "MOVE"]);
  // LOG is the yellow primary; CANCEL and MOVE outlined.
  expect(await b.getByRole("button", { name: "LOG" }).evaluate((el) => getComputedStyle(el).backgroundColor)).toBe("rgb(255, 214, 10)");
  expect(await b.getByRole("button", { name: "CANCEL" }).evaluate((el) => getComputedStyle(el).backgroundColor)).toBe("rgba(0, 0, 0, 0)");
  // Lifting keeps START SESSION (no actions on it for now).
  await expect(page.getByRole("group", { name: "Push: actions" })).toHaveCount(0);
  await expect(page.getByRole("button", { name: "START SESSION" })).toBeVisible();
  await page.getByRole("region", { name: RUN }).scrollIntoViewIfNeeded();
  await shot(page, "02-run-actions");

  await b.getByRole("button", { name: "CANCEL" }).click();
  const sheet = page.getByRole("dialog", { name: "Cancel this run?" });
  await expect(sheet).toBeVisible();
  await sheet.getByRole("button", { name: "KEEP" }).click();
  await expect(sheet).toHaveCount(0);
  await b.getByRole("button", { name: "CANCEL" }).click();
  await sheet.getByLabel("Note for the coach").fill("too cold, -8 °C");
  await shot(page, "02-cancel-sheet");
  await sheet.getByRole("button", { name: "CANCEL RUN" }).click();

  await expect(page.getByText("Missed · too cold, -8 °C")).toBeVisible();
  await expect(bar(page)).toHaveCount(0);
  await expect.poll(async () => { const l = await runLog(); return l && [l.status, l.notes, l.flag_for_coach]; })
    .toEqual(["missed", "too cold, -8 °C", true]);
  await shot(page, "02-run-cancelled");

  // Plan shows it as missed with the note.
  await page.getByRole("button", { name: "Plan", exact: true }).click();
  await expect(page.getByRole("button", { name: /Easy run · 3\.5 km Missed · too cold, -8 °C/ }).first()).toBeVisible();

  // Undo from the log: discard → the three buttons are back.
  await page.getByRole("button", { name: "Today", exact: true }).click();
  await page.getByRole("button", { name: /^VIEW YOUR LOG · MISSED/ }).click();
  await page.getByRole("button", { name: "Discard log" }).click();
  await page.getByRole("button", { name: "Discard", exact: true }).click();
  await expect(bar(page).getByRole("button")).toHaveText(["CANCEL", "LOG", "MOVE"]);
  await expect.poll(async () => (await runLog()) ?? null).toBeNull();
});

test("LOG: pick a Strava run → done from Strava, the logged run opens; a run attached elsewhere can't be picked", async ({ page }) => {
  const calls = await mockStrava(page, [STRAVA_RUN, OTHER_RUN]);
  await signIn(page);
  await bar(page).getByRole("button", { name: "LOG" }).click();
  const sheet = page.getByRole("dialog", { name: "Log from Strava" });
  const pick = sheet.getByRole("button", { name: "Tue 1 Dec · 07:10, 3.62 km · 23:15 · 6:25 /km" });
  await expect(pick).toBeVisible();
  const taken = sheet.getByRole("button", { name: /^Mon 30 Nov · 07:00, .*already attached$/ });
  await expect(taken).toBeDisabled();
  await shot(page, "02-log-strava-sheet");
  await pick.click();

  const logged = page.getByRole("dialog", { name: "Logged run" });
  await expect(logged).toBeVisible();
  await expect(logged.getByText("From Strava")).toBeVisible();
  await expect(logged.getByText("3.62 km").first()).toBeVisible();
  await expect(logged.getByText("139", { exact: true })).toBeVisible(); // avg HR
  await expect(logged.locator(".splits-r")).toHaveCount(4);
  await shot(page, "12-logged-run-strava");
  expect(calls.map((c) => c.action)).toEqual(["runs", "run"]);

  await expect.poll(async () => { const l = await runLog(); return l && [l.status, l.source, l.payload.strava_id, l.payload.distance_km, l.payload.avg_hr, (l.payload.laps as unknown[]).length]; })
    .toEqual(["done", "strava", "16230001", 3.62, 139, 4]);
  await page.getByRole("button", { name: "Back to today" }).click();
  await expect(page.getByRole("button", { name: /^VIEW YOUR LOG · 3\.62 KM/ })).toBeVisible();
  await expect(bar(page)).toHaveCount(0);
});

test("LOG: no run on Strava → 'No run found on Strava' → enter manually (km + time)", async ({ page }) => {
  await mockStrava(page, []);
  await signIn(page);
  await bar(page).getByRole("button", { name: "LOG" }).click();
  const sheet = page.getByRole("dialog", { name: "Log from Strava" });
  await expect(sheet.getByText("No run found on Strava")).toBeVisible();
  await shot(page, "02-log-strava-empty");
  await sheet.getByRole("button", { name: "ENTER MANUALLY" }).click();
  await page.getByLabel("Distance in km").fill("3.4");
  await page.getByLabel("Distance in km").blur();
  await page.getByLabel("Time").fill("22:40");
  await page.getByRole("button", { name: "Finish session" }).click();
  await expect(page.getByRole("button", { name: /^VIEW YOUR LOG · 3\.4 KM/ })).toBeVisible();
  await expect.poll(async () => { const l = await runLog(); return l && [l.status, l.source, l.payload.distance_km, l.payload.duration_seconds]; })
    .toEqual(["done", "app", 3.4, 1360]);
});

test("MOVE: this week's days, past off, soft warning; the run shows on its new day with 'Moved from'", async ({ page }) => {
  await signIn(page);
  await bar(page).getByRole("button", { name: "MOVE" }).click();
  const sheet = page.getByRole("dialog", { name: "Move this run" });
  const days = sheet.getByRole("radio");
  await expect(days).toHaveCount(7);
  await expect(sheet.getByRole("radio", { name: "Mon 30 Nov" })).toBeDisabled();
  await expect(sheet.getByRole("radio", { name: "Tue 1 Dec, today, planned day, it is here now" })).toBeDisabled();
  await expect(sheet.getByRole("button", { name: "MOVE HERE" })).toBeDisabled();
  // Thursday already has a run: soft warning, not a block.
  await sheet.getByRole("radio", { name: "Thu 3 Dec" }).click();
  await expect(sheet.getByRole("note")).toHaveText("Already planned that day: Easy run · 3.5 km");
  await expect(sheet.getByRole("button", { name: "MOVE HERE" })).toBeEnabled();
  await shot(page, "02-move-sheet-warning");
  // Wednesday: HYROX only, no warning.
  await sheet.getByRole("radio", { name: "Wed 2 Dec" }).click();
  await expect(sheet.getByRole("note")).toHaveCount(0);
  await expect(sheet.getByRole("radio", { name: "Wed 2 Dec" })).toContainText("HYROX");
  await shot(page, "02-move-sheet");
  await sheet.getByRole("button", { name: "MOVE HERE" }).click();

  // Gone from Tuesday's Today; stored as an override (the coach's plan row is untouched).
  await expect(page.getByRole("region", { name: RUN })).toHaveCount(0);
  await expect.poll(async () => ((await (await rest("session_overrides?select=new_date,deleted")).json()) as object[]))
    .toEqual([{ new_date: "2026-12-02", deleted: false }]);
  const plannedDate = ((await (await rest("plan_sessions?kind=eq.run&date=eq.2026-12-01&select=id")).json()) as object[]).length;
  expect(plannedDate).toBe(1);

  // Plan: on Wednesday with "Moved from Tue 1 Dec".
  await page.getByRole("button", { name: "Plan", exact: true }).click();
  await expect(page.getByRole("button", { name: /Easy run · 3\.5 km .*Moved from Tue 1 Dec/ })).toBeVisible();
  await shot(page, "03-plan-moved-run");

  // Wednesday's Today: the run card with the moved line and the actions.
  await page.clock.setSystemTime(new Date("2026-12-02T09:00:00"));
  await page.reload();
  const card = page.getByRole("region", { name: RUN });
  await expect(card.getByText("Moved from Tue 1 Dec")).toBeVisible();
  await expect(bar(page).getByRole("button")).toHaveText(["CANCEL", "LOG", "MOVE"]);
  await card.scrollIntoViewIfNeeded();
  await shot(page, "02-moved-run-today");
  // Session details show it too.
  await page.getByRole("button", { name: "Plan", exact: true }).click();
  await page.getByRole("button", { name: /Easy run · 3\.5 km .*Moved from Tue 1 Dec/ }).click();
  const det = page.getByRole("dialog", { name: "Session details" });
  await expect(det.getByText("Moved from Tue 1 Dec")).toBeVisible();
  await expect(det.getByRole("group", { name: `${RUN}: actions` }).getByRole("button")).toHaveText(["CANCEL", "LOG", "MOVE"]);
  await shot(page, "03-session-details-run-actions");
});
