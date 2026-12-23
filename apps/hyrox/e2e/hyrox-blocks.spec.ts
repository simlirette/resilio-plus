// HYROX sessions in blocks (ENDUR format): build warm-up / main / cool-down with units, per-round amounts, notes,
// rest; START it; skip the optional warm-up; each round shows its own target.
import { expect, test } from "@playwright/test";
import { rest, shot, signIn } from "./stack";

type Item = { block_id: string; round: number; label: string; unit?: string; reps: number | null; distance_meters: number | null;
  duration_seconds: number | null; weight_kg: number | null; target_text: string; done: boolean; ph: { reps: number | null }; max_of?: string; cap_seconds?: number | null };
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

  const blockSheet = page.getByRole("dialog", { name: "Edit block" });
  const exSheet = page.getByRole("dialog", { name: "Edit exercise" });
  const typeIn = async (where: typeof blockSheet, label: string, v: string) => { const f = where.getByLabel(label, { exact: true }); await f.fill(v); await f.blur(); };
  const addBlock = async (name: string, opts: { rounds?: string; rest?: string; optional?: boolean } = {}) => {
    await page.getByRole("button", { name: "+ Add block" }).click();
    await typeIn(blockSheet, "Block name", name);
    if (opts.rounds) await typeIn(blockSheet, "Rounds", opts.rounds);
    if (opts.rest) await typeIn(blockSheet, "Rest after each round", opts.rest);
    if (opts.optional) await blockSheet.getByLabel(/Optional/).check();
    await blockSheet.getByRole("button", { name: "DONE" }).click();
  };
  const addEx = async (name: string, set: { unit?: string; amount?: string; kg?: string; cap?: string; note?: string } = {}) => {
    await page.getByRole("button", { name: "+ Add exercise" }).click();
    await page.getByLabel("Exercise name (block)").fill(name);
    await page.getByRole("button", { name: "ADD", exact: true }).click();
    if (set.unit) await exSheet.getByLabel("Measure", { exact: true }).selectOption({ label: set.unit });
    if (name === "Row") { // no weight on an erg: the second box is the time, taken live
      await expect(exSheet.getByLabel("Weight", { exact: true })).toHaveCount(0);
      await expect(exSheet.getByLabel("Recorded live")).toContainText("TIMETimed live");
      await shot(page, "hyrox-exercise-sheet-row");
    }
    if (name === "Wall Balls") {
      await expect(exSheet.getByLabel("Measure", { exact: true })).toHaveValue("reps");
      await expect(exSheet.getByLabel("Weight unit")).toHaveValue("kg");
    }
    if (set.amount) await typeIn(exSheet, "Amount", set.amount);
    if (set.cap) await typeIn(exSheet, "Time cap", set.cap);
    if (set.kg) await typeIn(exSheet, "Weight", set.kg);
    if (set.note) await typeIn(exSheet, "Note", set.note);
    if (name === "Wall Balls") await shot(page, "hyrox-exercise-sheet");
    await exSheet.getByRole("button", { name: "DONE" }).click();
  };
  // 1 Warm-up (optional): Air Squats 20 s
  await addBlock("Warm-up", { optional: true });
  await addEx("Air Squats", { unit: "TIME", amount: "20" });
  // 2 Row Conditioning: 3 rounds, rest 1:30; Row 1000 m 4:00 @2k+10"; Wall Balls 21,15,9 @ 6 kg; Burpees max reps in 1:00
  await addBlock("Row Conditioning", { rest: "1:30" });
  await addEx("Row", { amount: "1000m", note: '4:00 @2k+10"' });
  await addEx("Wall Balls", { amount: "21,15,9", kg: "6" });
  await addEx("Burpees", { unit: "MAX REPS", cap: "1:00" });
  await expect(page.getByRole("button", { name: "Edit Wall Balls" })).toContainText("21, 15, 9 reps · 6 kg");
  await expect(page.getByRole("button", { name: "Edit Burpees" })).toContainText("max reps in 1:00");
  // 3 Cool-down (optional)
  await addBlock("Cool-down", { optional: true });
  await shot(page, "hyrox-blocks-builder");

  await expect.poll(async () => (await mine())?.payload.blocks?.map((b) => [b.name, b.rounds, b.rest_seconds, b.optional]))
    .toEqual([["Warm-up", 1, 0, true], ["Row Conditioning", 3, 90, false], ["Cool-down", 1, 0, true]]);
  const items = (await mine())!.payload.items!;
  expect(items.filter((x) => x.label === "Wall Balls").map((x) => [x.reps, x.weight_kg])).toEqual([[21, 6], [15, 6], [9, 6]]);
  expect(items.find((x) => x.label === "Row")).toMatchObject({ unit: "distance", distance_meters: 1000, target_text: '4:00 @2k+10"' });
  expect(items.find((x) => x.label === "Burpees")).toMatchObject({ unit: "max", max_of: "reps", cap_seconds: 60 });
  expect(items.find((x) => x.label === "Air Squats")).toMatchObject({ unit: "seconds", duration_seconds: 20 });
  await page.getByRole("button", { name: "DONE" }).click();

  // START (ours is the last START SESSION on Today), skip the optional warm-up
  await page.getByRole("button", { name: "START SESSION" }).last().click();
  await expect(page.getByRole("timer", { name: "Workout time" })).toBeVisible();
  await page.getByRole("button", { name: "Skip warm-up" }).click();
  await expect(page.getByRole("heading", { name: "Row", exact: true })).toBeVisible();
  await expect(page.getByLabel("Row metres")).toHaveAttribute("placeholder", "1000");
  await expect(page.getByText('1000 m · 4:00 @2k+10"').first()).toBeVisible();
  await expect(page.getByText("21 reps · 6 kg")).toBeVisible();
  await expect(page.getByText("9 reps · 6 kg")).toBeVisible();
  await expect(page.getByText(/3 rounds · Rest 1:30 after each round/)).toBeVisible();
  await shot(page, "hyrox-blocks-live", true);
  await expect.poll(async () => { const l = await mine(); return l && [l.status, l.payload.items!.find((x) => x.label === "Air Squats")?.done]; })
    .toEqual(["in_progress", true]);
});
