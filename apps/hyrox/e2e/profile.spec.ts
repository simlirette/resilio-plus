// Profile tab (docs/design/hyrox-ui/scores, phase 2): five tabs, the rows, each edit window (save, cancel, failed save),
// connections (mocked function), the watch window, nothing overflowing at 375 and 390 px.
// Profile and weight rows are written to the local stack and removed after (local secret key only).
import { expect, test, type Page } from "@playwright/test";
import { rest, shot, signIn } from "./stack";

test.use({ serviceWorkers: "block" });

let athlete = "";
const clean = async () => {
  for (const t of ["athlete_profile", "body_weights"]) await rest(`${t}?athlete_id=eq.${athlete}`, { method: "DELETE" });
};
test.beforeAll(async () => {
  athlete = (await (await rest("athletes?select=id")).json())[0].id;
  await clean();
});
test.afterAll(clean);

const CONNS = (polar: object, strava: object) => ({ polar, strava });
async function open(page: Page, conns: unknown = CONNS(
  { state: "connected", last_success_at: new Date(2026, 11, 27, 7, 2).toISOString() }, { state: "connected", last_success_at: null })) {
  await page.clock.setSystemTime(new Date("2026-12-27T09:00:00"));
  await page.addInitScript(() => localStorage.removeItem("hyrox.profile.v2"));
  await page.route("**/functions/v1/wellness", (r) => r.abort());
  await page.route("**/functions/v1/connections", (r) => r.fulfill({ json: conns, headers: { "access-control-allow-origin": "*" } }));
  await signIn(page);
  await page.getByRole("button", { name: "Profile", exact: true }).click();
  await expect(page.getByText("Your coach reads this to plan your week.")).toBeVisible();
}
const row = (page: Page, label: string) => page.getByRole("button", { name: new RegExp(`^${label}: `) });

async function overflow(page: Page) {
  return page.evaluate(() => {
    const wide = document.documentElement.scrollWidth > window.innerWidth + 1;
    const sel = ".pf-row .k, .pf-row small, .pf-conn .l b, .pf-conn .l small, .pf-conn .r, .pf-goal span, .pf-day, .pf-step span, .pf-places button, .pf-q span";
    const bad = Array.from(document.querySelectorAll<HTMLElement>(sel)).filter((e) => e.scrollWidth > e.clientWidth + 1).map((e) => e.textContent);
    return { wide, bad };
  });
}

test.describe.configure({ mode: "serial" });

test("five tabs; Today has no settings button; empty profile reads Add", async ({ page }) => {
  await open(page);
  await expect(page.locator("nav.tabs2 button")).toHaveText(["Today", "Plan", "Log", "Progress", "Profile"]);
  await expect(page.getByRole("region", { name: "Goal" }).getByText("Set with your coach")).toBeVisible();
  for (const l of ["Age", "Body weight", "Training week", "Injuries or pain"]) await expect(row(page, l)).toContainText("Add");
  await expect(row(page, "Polar")).toContainText("Today, 07:02");
  await expect(row(page, "Strava")).toContainText("Connected");
  await expect(page.getByRole("button", { name: "Garmin" })).toHaveCount(0);
  await page.getByRole("button", { name: "Today", exact: true }).click();
  await expect(page.getByRole("button", { name: "Settings" })).toHaveCount(0);
});

test("birthday sets the age; body weight in kg or lbs, comma decimal, twice in a day", async ({ page }) => {
  await open(page);
  await row(page, "Age").click();
  const bd = page.getByRole("dialog", { name: "Birthday" });
  await bd.getByLabel("Birthday").fill("2014-01-10"); // 12 on 27 Dec 2026
  await bd.getByRole("button", { name: "SAVE" }).click();
  await expect(bd.getByText("Choose a birthday that makes you 13 to 100.")).toBeVisible();
  await bd.getByLabel("Birthday").fill("2002-05-10");
  await expect(bd.getByText("24 years old")).toBeVisible();
  await shot(page, "profile-birthday");
  await bd.getByRole("button", { name: "SAVE" }).click();
  await expect(bd).toHaveCount(0);
  await expect(row(page, "Age")).toContainText("24");
  await row(page, "Age").click();
  await page.getByRole("dialog", { name: "Birthday" }).getByLabel("Birthday").fill("1990-01-01");
  await page.getByRole("dialog", { name: "Birthday" }).getByRole("button", { name: "Close" }).click();
  await expect(row(page, "Age")).toContainText("24");

  await row(page, "Body weight").click();
  const bw = page.getByRole("dialog", { name: "Body weight" });
  await bw.getByRole("textbox").fill("74,5");
  await bw.getByRole("button", { name: "SAVE" }).click();
  await expect(row(page, "Body weight")).toContainText("27 Dec");
  await expect(row(page, "Body weight")).toContainText("74.5 kg");

  // lbs: the typed value converts when switching, the choice is kept, the row reads in lbs
  await row(page, "Body weight").click();
  await bw.getByRole("button", { name: "lbs" }).click();
  await expect(bw.getByRole("textbox")).toHaveValue("164.2");
  await bw.getByRole("textbox").fill("165");
  await shot(page, "profile-07-body-weight");
  await bw.getByRole("button", { name: "SAVE" }).click();
  await expect(row(page, "Body weight")).toContainText("165 lbs");
  const rows = await (await rest(`body_weights?athlete_id=eq.${athlete}&select=day,kg`)).json();
  expect(rows).toEqual([{ day: "2026-12-27", kg: 74.84 }]);
  const prof = (await (await rest(`athlete_profile?athlete_id=eq.${athlete}&select=birth_date,weight_unit`)).json())[0];
  expect(prof).toEqual({ birth_date: "2002-05-10", weight_unit: "lbs" });
  await row(page, "Body weight").click();
  await expect(bw.getByRole("button", { name: "lbs" })).toHaveAttribute("aria-pressed", "true");
  await expect(bw.getByRole("textbox")).toHaveValue("165");
});

test("training week: at least one day, steps of 15, the place", async ({ page }) => {
  await open(page);
  await row(page, "Training week").click();
  const w = page.getByRole("dialog", { name: "Training week" });
  await w.getByRole("button", { name: "SAVE" }).click();
  await expect(w.getByText("Choose at least one day.")).toBeVisible();
  for (const d of ["Monday", "Tuesday", "Wednesday", "Thursday", "Friday", "Saturday"]) await w.getByRole("button", { name: d }).click();
  await expect(w.getByText("6 days")).toBeVisible();
  await w.getByRole("button", { name: "Longer" }).click();
  await w.getByRole("button", { name: "Longer" }).click();
  await expect(w.getByText("90 min")).toBeVisible();
  await w.getByRole("button", { name: "Normal gym" }).click();
  await shot(page, "profile-06-training-week");
  expect(await overflow(page)).toEqual({ wide: false, bad: [] });
  await w.getByRole("button", { name: "SAVE" }).click();
  await expect(w).toHaveCount(0);
  await expect(row(page, "Training week")).toContainText("6 days, up to 90 min");
  const p = (await (await rest(`athlete_profile?athlete_id=eq.${athlete}&select=train_days,max_session_min,training_place`)).json())[0];
  expect(p).toEqual({ train_days: ["monday", "tuesday", "wednesday", "thursday", "friday", "saturday"], max_session_min: 90, training_place: "gym" });
});

test("injuries: save text, then empty = None; a failed save keeps the text", async ({ page }) => {
  await open(page);
  await row(page, "Injuries or pain").click();
  const w = page.getByRole("dialog", { name: "Injuries or pain" });
  await w.getByRole("textbox").fill("Left knee, sore since Monday");
  await shot(page, "profile-08-injuries");
  await w.getByRole("button", { name: "SAVE" }).click();
  await expect(row(page, "Injuries or pain")).toContainText("Left knee, sore since Monday");

  await page.route("**/rest/v1/athlete_profile*", (r) => (r.request().method() === "GET" ? r.fallback() : r.abort()));
  await row(page, "Injuries or pain").click();
  await w.getByRole("textbox").fill("");
  await w.getByRole("button", { name: "SAVE" }).click();
  await expect(w.getByText("Could not save. Are you online?")).toBeVisible();
  await expect(w.getByRole("textbox")).toHaveValue("");
  await page.unroute("**/rest/v1/athlete_profile*");
  await w.getByRole("button", { name: "SAVE" }).click();
  await expect(w).toHaveCount(0);
  await expect(row(page, "Injuries or pain")).toContainText("None");
});

test("Polar problem, Strava not connected, the watch window", async ({ page }) => {
  await open(page, CONNS({ state: "problem", last_success_at: "2026-12-25T07:00:00Z" }, { state: "none", last_success_at: null }));
  await expect(row(page, "Polar")).toContainText("Problem");
  await expect(row(page, "Strava")).toContainText("Not connected");
  await shot(page, "profile-05-profile", true);
  await row(page, "Polar").click();
  const p = page.getByRole("dialog", { name: "Polar" });
  await expect(p.getByText("Polar stopped sending data 2 days ago.")).toBeVisible();
  await expect(p.getByRole("button", { name: /SIGN IN AGAIN|Disconnect/ })).toHaveCount(0);
  await shot(page, "profile-09-polar");
  await page.keyboard.press("Escape");
  await row(page, "HYROX watch app").click();
  const w = page.getByRole("dialog", { name: "HYROX watch app" });
  await w.getByRole("button", { name: "CREATE WATCH CODE" }).click();
  await expect(w.getByTestId("watch-code")).toBeVisible();
  await w.getByRole("button", { name: "Close" }).click();
});

for (const width of [375, 390]) {
  test(`nothing overflows at ${width} px`, async ({ page }) => {
    await page.setViewportSize({ width, height: 812 });
    await open(page);
    expect(await overflow(page)).toEqual({ wide: false, bad: [] });
    await row(page, "Training week").click();
    expect(await overflow(page)).toEqual({ wide: false, bad: [] });
  });
}
