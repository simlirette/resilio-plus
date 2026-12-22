// Saved sessions: CREATE builds one; PLAN and LOG NOW use a copy (later edits never reach the copies).
import { expect, test, type Page } from "@playwright/test";
import { rest, shot, signIn } from "./stack";

type Set_ = { weight_kg: number | null; ph?: { weight_kg: number | null } };
type Payload = { exercises?: { title: string; sets: Set_[] }[] };
const tpls = async () => (await (await rest("session_templates?select=id,title,payload,deleted")).json()) as { id: string; title: string; payload: Payload; deleted: boolean }[];
const logs = async () => (await (await rest("session_logs?id=like.x_*&select=id,status,date,title,payload")).json()) as { id: string; status: string; date: string; title: string; payload: Payload }[];

test.beforeEach(async ({ page }) => {
  await rest("session_logs?source=in.(app,strava)", { method: "DELETE" });
  await rest("session_templates?id=neq.__none__", { method: "DELETE" });
  await page.clock.setSystemTime(new Date("2026-12-01T09:00:00"));
});

test.afterAll(async () => {
  await rest("session_logs?source=in.(app,strava)", { method: "DELETE" });
  await rest("session_templates?id=neq.__none__", { method: "DELETE" });
});

const open = async (page: Page, what: RegExp) => {
  await page.getByRole("button", { name: "+ New session" }).click();
  const sheet = page.getByRole("dialog", { name: "New session" });
  await sheet.getByRole("button", { name: what }).click();
  return sheet;
};

test("CREATE a saved session, PLAN from it, edit it (the plan keeps its copy), LOG NOW from it", async ({ page }) => {
  await signIn(page);
  let sheet = await open(page, /^CREATE/);
  await expect(sheet.getByRole("button", { name: "CREATE" })).toBeDisabled();
  await sheet.getByLabel("Name").fill("Push A");
  await sheet.getByRole("button", { name: "CREATE" }).click();
  await expect(page.getByText("Saved session", { exact: true })).toBeVisible();
  const main = page.getByRole("region", { name: "Workout" });
  await main.getByRole("button", { name: "+ Add exercise" }).click();
  const picker = page.getByRole("dialog", { name: "Add exercise" });
  await picker.getByLabel("Exercise name (main)").fill("Goblet Squat");
  await picker.getByRole("button", { name: "ADD", exact: true }).click();
  await page.getByLabel("Goblet Squat set 1 kg").fill("24");
  await shot(page, "template-editor");
  await page.getByRole("button", { name: "DONE" }).click();
  await expect.poll(async () => (await tpls()).map((t) => [t.title, t.payload.exercises?.[0]?.sets[0]?.weight_kg]))
    .toEqual([["Push A", 24]]);

  // PLAN Thursday from it: a copy
  sheet = await open(page, /^PLAN/);
  await sheet.getByRole("radio", { name: "Thu 3 Dec" }).click();
  await sheet.getByRole("radio", { name: /^Push A/ }).click();
  await shot(page, "new-session-plan");
  await sheet.getByRole("button", { name: "PLAN IT" }).click();
  await expect(page.getByText("Planned for Thu 3 Dec")).toBeVisible();
  await page.getByRole("button", { name: "DONE" }).click();
  await expect.poll(async () => (await logs()).map((l) => [l.status, l.date, l.title, l.payload.exercises?.[0]?.sets[0]?.weight_kg]))
    .toEqual([["planned", "2026-12-03", "Push A", 24]]);

  // Edit the saved session: 30 kg. The planned copy stays at 24.
  sheet = await open(page, /^CREATE/);
  await sheet.getByRole("region", { name: "My sessions" }).getByRole("button", { name: /^Push A/ }).click();
  await page.getByLabel("Goblet Squat set 1 kg").fill("30");
  await page.getByRole("button", { name: "DONE" }).click();
  await expect.poll(async () => (await tpls())[0]?.payload.exercises?.[0]?.sets[0]?.weight_kg).toBe(30);
  expect((await logs())[0].payload.exercises?.[0]?.sets[0]?.weight_kg).toBe(24);

  // LOG NOW from it: running, 30 as the placeholder
  sheet = await open(page, /^LOG NOW/);
  await sheet.getByRole("radio", { name: /^Push A/ }).click();
  await sheet.getByRole("button", { name: "START", exact: true }).click();
  await expect(page.getByRole("timer", { name: "Workout time" })).toBeVisible();
  await expect(page.getByLabel("Goblet Squat set 1 kg")).toHaveAttribute("placeholder", "30");
  await expect.poll(async () => (await logs()).map((l) => l.status).sort()).toEqual(["in_progress", "planned"]);
});

test("delete a saved session: gone from the lists", async ({ page }) => {
  await signIn(page);
  let sheet = await open(page, /^CREATE/);
  await sheet.getByLabel("Name").fill("Old one");
  await sheet.getByRole("button", { name: "CREATE" }).click();
  await page.getByRole("button", { name: "Delete this saved session" }).click();
  await page.getByRole("dialog", { name: "Delete this saved session?" }).getByRole("button", { name: "DELETE" }).click();
  await expect.poll(async () => (await tpls()).map((t) => t.deleted)).toEqual([true]);
  sheet = await open(page, /^LOG NOW/);
  await expect(sheet.getByRole("radio", { name: /^Old one/ })).toHaveCount(0);
});
