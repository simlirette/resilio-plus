// "+ New session" → PLAN: build a session for a later day (targets, no ticks), see it on Plan / Today, START it.
import { expect, test, type Page } from "@playwright/test";
import { rest, shot, signIn } from "./stack";

type Row = { id: string; status: string; date: string; started_at: string | null; deleted: boolean; title: string;
  payload: { exercises?: { title: string; sets: { weight_kg: number | null; reps: number | null; ph?: { weight_kg: number | null; reps: number | null } }[] }[];
    items?: { round: number; label: string }[] } };
const mine = async (): Promise<Row | undefined> =>
  ((await (await rest("session_logs?id=like.x_*&planned_session_id=is.null&select=*")).json()) as Row[])[0];

test.beforeEach(async ({ page }) => {
  await rest("session_logs?source=in.(app,strava)", { method: "DELETE" });
  await page.clock.setSystemTime(new Date("2026-12-01T09:00:00"));
});

test.afterAll(async () => {
  await rest("session_logs?source=in.(app,strava)", { method: "DELETE" });
});

async function planIt(page: Page, day: string | null, kind: "LIFTING" | "HYROX", name: string) {
  await page.getByRole("button", { name: "+ New session" }).click();
  const sheet = page.getByRole("dialog", { name: "New session" });
  await sheet.getByRole("button", { name: /^PLAN/ }).click();
  // a run can only be logged: no RUN when planning
  await expect(sheet.getByRole("radiogroup", { name: "Session type" }).getByRole("radio")).toHaveText([/LIFTING/, /HYROX/]);
  await expect(sheet.getByRole("radio", { name: "Tue 1 Dec, today" })).toHaveAttribute("aria-checked", "true");
  if (day) await sheet.getByRole("radio", { name: day }).click();
  await sheet.getByRole("radio", { name: new RegExp(kind) }).click();
  if (name) await sheet.getByLabel("Name (optional)").fill(name);
  await shot(page, "plan-sheet");
  await sheet.getByRole("button", { name: "PLAN IT" }).click();
}

test("plan a lifting session for Thursday, then START it today: targets become the placeholders", async ({ page }) => {
  await signIn(page);
  await planIt(page, "Thu 3 Dec", "LIFTING", "Plan test day");
  await expect(page.getByText("Planned for Thu 3 Dec")).toBeVisible();
  await expect(page.getByRole("button", { name: "FINISH" })).toHaveCount(0);
  const main = page.getByRole("region", { name: "Workout" });
  await main.getByRole("button", { name: "+ Add exercise" }).click();
  const picker = page.getByRole("dialog", { name: "Add exercise" });
  await picker.getByLabel("Exercise name (main)").fill("Goblet Squat");
  await picker.getByRole("button", { name: "ADD", exact: true }).click();
  await page.getByLabel("Goblet Squat set 1 kg").fill("24");
  await page.getByLabel("Goblet Squat set 1 reps").fill("10");
  await expect(page.getByRole("button", { name: /Goblet Squat set 1/ })).toHaveCount(0); // no ✓ while planning
  await shot(page, "plan-lifting");
  await page.getByRole("button", { name: "DONE" }).click();
  await expect.poll(async () => { const l = await mine(); return l && [l.status, l.date, l.started_at, l.title, l.payload.exercises?.[0]?.sets[0]?.weight_kg]; })
    .toEqual(["planned", "2026-12-03", null, "Plan test day", 24]);
  // The Log tab is what happened: not there yet.
  await page.getByRole("navigation").getByRole("button", { name: "Log", exact: true }).click();
  await expect(page.getByText("Plan test day")).toHaveCount(0); // (old Hevy sessions are named "Resilio · …")

  await page.getByRole("navigation").getByRole("button", { name: "Plan", exact: true }).click();
  await expect(page.getByText("Planned by you")).toBeVisible();
  await page.getByText("Plan test day", { exact: true }).click();
  await page.getByRole("button", { name: "START SESSION" }).click();
  await expect(page.getByRole("timer", { name: "Workout time" })).toBeVisible();
  await expect(page.getByLabel("Goblet Squat set 1 kg")).toHaveAttribute("placeholder", "24");
  await expect(page.getByLabel("Goblet Squat set 1 kg")).toHaveValue("");
  await expect.poll(async () => { const l = await mine(); const s = l?.payload.exercises?.[0]?.sets[0];
    return l && [l.status, l.date, !!l.started_at, s?.weight_kg, s?.ph?.weight_kg, s?.ph?.reps]; })
    .toEqual(["in_progress", "2026-12-01", true, null, 24, 10]);
});

test("plan a HYROX session for today with 2 rounds; Today shows it; delete it", async ({ page }) => {
  await signIn(page);
  await planIt(page, null, "HYROX", "");
  await page.getByRole("button", { name: "+ ADD BLOCK" }).click();
  await page.getByRole("button", { name: "Rounds: 1" }).click();
  const wheel = page.getByRole("dialog", { name: "Rounds" });
  await wheel.getByRole("option", { name: "2 rounds", exact: true }).click();
  await wheel.getByRole("button", { name: "DONE" }).click();
  for (const st of ["Run", "Wall balls"]) {
    await page.getByRole("button", { name: "+ EXERCISE" }).click();
    await page.getByLabel("Exercise name (block)").fill(st);
    await page.getByRole("button", { name: "ADD", exact: true }).click();
  }
  await shot(page, "plan-hyrox");
  await expect.poll(async () => (await mine())?.payload.items?.map((x) => `${x.round}:${x.label}`))
    .toEqual(["1:Run", "1:Wall balls", "2:Run", "2:Wall balls"]);
  await page.getByRole("button", { name: "SAVE" }).click();

  const card = page.getByRole("region", { name: "Extra HYROX session" });
  await expect(card.getByText("Wall balls")).toBeVisible();
  await expect(card.getByText("2 rounds")).toBeVisible();
  // The pencil after the card's title is the only way in from Today (no "Edit the plan" link under START).
  await expect(page.getByRole("button", { name: "Edit the plan" })).toHaveCount(1);
  await card.getByRole("button", { name: "Edit the plan" }).scrollIntoViewIfNeeded();
  await shot(page, "plan-today");
  await card.getByRole("button", { name: "Edit the plan" }).click();
  await page.getByRole("button", { name: "Delete this plan" }).click();
  await page.getByRole("dialog", { name: "Delete this plan?" }).getByRole("button", { name: "DELETE" }).click();
  await expect(page.getByRole("region", { name: "Extra HYROX session" })).toHaveCount(0);
  await expect.poll(async () => (await mine())?.deleted).toBe(true);
});
