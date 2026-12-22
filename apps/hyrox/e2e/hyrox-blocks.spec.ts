// HYROX sessions in blocks (ENDUR format): build warm-up / main / cool-down with units, per-round amounts, notes,
// rest; START it; skip the optional warm-up; each round shows its own target.
import { expect, test } from "@playwright/test";
import { rest, shot, signIn } from "./stack";

type Item = { block_id: string; round: number; label: string; unit?: string; reps: number | null; distance_meters: number | null;
  duration_seconds: number | null; weight_kg: number | null; target_text: string; done: boolean; ph: { reps: number | null } };
type Row = { status: string; payload: { blocks?: { id: string; name: string; rounds: number; rest_seconds: number; optional: boolean }[]; items?: Item[] } };
const mine = async (): Promise<Row | undefined> =>
  ((await (await rest("session_logs?id=like.x_*&planned_session_id=is.null&deleted=is.false&select=status,payload")).json()) as Row[])[0];

test.beforeEach(async ({ page }) => {
  await rest("session_logs?source=in.(app,strava)", { method: "DELETE" });
  await page.clock.setSystemTime(new Date("2026-12-01T09:00:00"));
});
test.afterAll(async () => { await rest("session_logs?source=in.(app,strava)", { method: "DELETE" }); });

test("build an ENDUR-style HYROX session in blocks, START it, per-round targets", async ({ page }) => {
  await signIn(page);
  await page.getByRole("button", { name: "+ New session" }).click();
  const sheet = page.getByRole("dialog", { name: "New session" });
  await sheet.getByRole("button", { name: /^PLAN/ }).click();
  await sheet.getByRole("radio", { name: /^HYROX/ }).click();
  await sheet.getByLabel("Name (optional)").fill("Engine");
  await sheet.getByRole("button", { name: "PLAN IT" }).click();

  const addEx = async (name: string) => {
    await page.getByRole("button", { name: "+ Add exercise" }).click();
    await page.getByLabel("Exercise name (block)").fill(name);
    await page.getByRole("button", { name: "ADD", exact: true }).click();
  };
  // Warm-up: Air Squats 20 s
  await page.getByRole("button", { name: "+ Add block" }).click();
  await page.getByRole("button", { name: "WARM-UP", exact: true }).click();
  await addEx("Air Squats");
  await page.getByRole("group", { name: "Air Squats unit" }).getByRole("button", { name: "TIME" }).click();
  await page.getByLabel("Air Squats amount").fill("20");
  await page.getByLabel("Air Squats amount").blur();
  // Main: 3 rounds, rest 1:30; Row 1000 m @2k+10"; Wall Balls 21,15,9 @ 6 kg
  await page.getByRole("button", { name: "+ Add block" }).click();
  await page.getByRole("button", { name: "MAIN", exact: true }).click();
  await page.getByLabel("Block name").fill("Row Conditioning");
  await page.getByLabel("Block name").blur();
  await addEx("Row");
  await page.getByLabel("Row amount").fill("1000");
  await page.getByLabel("Row amount").blur();
  await page.getByLabel("Row note").fill('@2k+10"');
  await page.getByLabel("Row note").blur();
  await addEx("Wall Balls");
  await page.getByLabel("Wall Balls amount").fill("21,15,9");
  await page.getByLabel("Wall Balls amount").blur();
  await page.getByLabel("Wall Balls kg").fill("6");
  await page.getByLabel("Wall Balls kg").blur();
  await page.getByLabel("Rounds").fill("3");
  await page.getByLabel("Rounds").blur();
  await page.getByLabel("Rest after each round").fill("1:30");
  await page.getByLabel("Rest after each round").blur();
  await page.getByRole("button", { name: "+ Add block" }).click();
  await page.getByRole("button", { name: "COOL-DOWN", exact: true }).click();
  await shot(page, "hyrox-blocks-builder");

  await expect.poll(async () => (await mine())?.payload.blocks?.map((b) => [b.name, b.rounds, b.rest_seconds, b.optional]))
    .toEqual([["Warm-up", 1, 0, true], ["Row Conditioning", 3, 90, false], ["Cool-down", 1, 0, true]]);
  const items = (await mine())!.payload.items!;
  expect(items.filter((x) => x.label === "Wall Balls").map((x) => [x.reps, x.weight_kg])).toEqual([[21, 6], [15, 6], [9, 6]]);
  expect(items.find((x) => x.label === "Row")).toMatchObject({ unit: "distance", distance_meters: 1000, target_text: '@2k+10"' });
  expect(items.find((x) => x.label === "Air Squats")).toMatchObject({ unit: "seconds", duration_seconds: 20 });
  await page.getByRole("button", { name: "DONE" }).click();

  // START (ours is the last START SESSION on Today), skip the optional warm-up
  await page.getByRole("button", { name: "START SESSION" }).last().click();
  await expect(page.getByRole("timer", { name: "Workout time" })).toBeVisible();
  await page.getByRole("button", { name: "Skip warm-up" }).click();
  await expect(page.getByRole("heading", { name: "Row", exact: true })).toBeVisible();
  await expect(page.getByLabel("Row metres")).toHaveAttribute("placeholder", "1000");
  await expect(page.getByText('1000 m · @2k+10"').first()).toBeVisible();
  await expect(page.getByText("6 kg · 21 reps")).toBeVisible();
  await expect(page.getByText("6 kg · 9 reps")).toBeVisible();
  await expect(page.getByText(/rest 1:30 after each round/)).toBeVisible();
  await shot(page, "hyrox-blocks-live", true);
  await expect.poll(async () => { const l = await mine(); return l && [l.status, l.payload.items!.find((x) => x.label === "Air Squats")?.done]; })
    .toEqual(["in_progress", true]);
});
