// HYROX session builder (docs/design/hyrox-ui/session-builder): blocks with sets on screen, rounds and rest wheels,
// a reps ladder, the four rests, hold-and-drag of a block and of an exercise; START it; Set 1 / 2 live. Cancel puts
// the session back as it was when opened.
import { expect, test, type Locator, type Page } from "@playwright/test";
import { rest, shot, signIn } from "./stack";

type Item = { block_id: string; round: number; label: string; unit?: string; ex_id?: string; set?: number; ladder?: boolean; reps: number | null;
  distance_meters: number | null; duration_seconds: number | null; weight_kg: number | null; target_text: string; rest_seconds: number; done: boolean };
type Block = { id: string; name: string; rounds: number; rest_seconds: number; optional: boolean; rest_between_exercises_seconds?: number; rest_after_seconds?: number };
type Row = { title: string; status: string; payload: { blocks?: Block[]; items?: Item[] } };
const mine = async (): Promise<Row | undefined> =>
  ((await (await rest("session_logs?id=like.x_*&planned_session_id=is.null&deleted=is.false&select=title,status,payload")).json()) as Row[])[0];

test.beforeEach(async ({ page }) => {
  await rest("session_logs?source=in.(app,strava)", { method: "DELETE" });
  await page.clock.setSystemTime(new Date("2026-12-01T09:00:00"));
});
test.afterAll(async () => { await rest("session_logs?source=in.(app,strava)", { method: "DELETE" }); });

const type = async (f: Locator, v: string) => { await f.fill(v); await f.blur(); };

async function planHyrox(page: Page, name: string) {
  await signIn(page);
  await page.getByRole("button", { name: "+ New session" }).click();
  const sheet = page.getByRole("dialog", { name: "New session" });
  await sheet.getByRole("button", { name: /^PLAN/ }).click();
  await sheet.getByRole("radio", { name: /^HYROX/ }).click();
  await sheet.getByLabel("Name (optional)").fill(name);
  await sheet.getByRole("button", { name: "PLAN IT" }).click();
  await expect(page.getByRole("button", { name: "SAVE" })).toBeVisible();
}

/** Long press on `from`, move to the top or bottom edge of `to` (read after the lift: blocks fold), release. */
async function holdDrag(page: Page, from: Locator, to: () => Locator, edge: "top" | "bottom", shotName?: string) {
  await from.scrollIntoViewIfNeeded();
  const a = (await from.boundingBox())!;
  await page.mouse.move(a.x + 60, a.y + a.height / 2);
  await page.mouse.down();
  await page.waitForTimeout(700);
  await expect(page.getByRole("status", { name: /^Moving / })).toBeVisible();
  const b = (await to().boundingBox())!;
  await page.mouse.move(a.x + 60, edge === "top" ? b.y + 4 : b.y + b.height - 4, { steps: 10 });
  if (shotName) await shot(page, shotName);
  await page.mouse.up();
}

test("build a HYROX session with sets, ladder, rests and drag; START it", async ({ page }) => {
  await planHyrox(page, "Engine");
  const blk = (n: number, name: string) => page.getByRole("region", { name: `Block ${n}, ${name}` });
  const addBlock = async (name: string, optional = false) => {
    await page.getByRole("button", { name: "+ ADD BLOCK" }).click();
    await page.getByRole("button", { name: "Block type: normal" }).last().click();
    const s = page.getByRole("dialog", { name: "Edit block" });
    await type(s.getByLabel("Block name", { exact: true }), name);
    if (optional) await s.getByLabel(/Optional/).check();
    await s.getByRole("button", { name: "DONE" }).click();
  };
  const addEx = async (block: Locator, name: string) => {
    await block.getByRole("button", { name: "+ EXERCISE" }).click();
    await page.getByLabel("Exercise name (block)").fill(name);
    await page.getByRole("button", { name: "ADD", exact: true }).click();
  };
  const restSheet = async (open: Locator, title: string, pick: string) => {
    await open.click();
    const s = page.getByRole("dialog", { name: title });
    await s.getByRole("button", { name: pick, exact: true }).click();
    if (title === "Rest between sets") await shot(page, "builder-rest-wheel");
    await s.getByRole("button", { name: "DONE" }).click();
  };

  // 1 Warm-up (optional): Air Squats, TIME 20 s
  await addBlock("Warm-up", true);
  const warm = blk(1, "Warm-up");
  await addEx(warm, "Air Squats");
  await warm.getByLabel("What Air Squats measures").selectOption({ label: "TIME" });
  await type(warm.getByLabel("Air Squats set 1 time"), "20");

  // Rename from the card: the pencil turns the name into a box, text selected; Escape keeps it, Enter saves
  await warm.getByRole("button", { name: "Rename Warm-up" }).click();
  await expect(warm.getByLabel("Block name")).toBeFocused();
  await page.keyboard.type("Activation");
  await page.keyboard.press("Escape");
  await expect(warm.getByRole("button", { name: "Rename Warm-up" })).toBeVisible();
  await warm.getByRole("button", { name: "Rename Warm-up" }).click();
  await page.keyboard.type("Prime");
  await page.keyboard.press("Enter");
  const prime = blk(1, "Prime");
  await expect(prime.getByRole("button", { name: "Block 1, Prime" })).toHaveAttribute("aria-expanded", "true");
  await prime.getByRole("button", { name: "Rename Prime" }).click();
  await page.keyboard.type("Warm-up");
  await prime.getByLabel("Block name").blur();
  await expect(warm.getByRole("button", { name: "Rename Warm-up" })).toBeVisible();

  // 2 Row Conditioning: 3 rounds on the wheel, rest between rounds 1:30, between exercises 0:30
  await addBlock("Row Conditioning");
  const main = blk(2, "Row Conditioning");
  await main.getByRole("button", { name: "Rounds: 1" }).click();
  const wheel = page.getByRole("dialog", { name: "Rounds" });
  await wheel.getByRole("option", { name: "3 rounds", exact: true }).click();
  await expect(wheel.getByRole("option", { name: "3 rounds", exact: true })).toHaveAttribute("aria-selected", "true");
  await page.waitForTimeout(500); // the wheel scrolls to the row tapped
  await shot(page, "builder-rounds-wheel");
  await wheel.getByRole("button", { name: "DONE" }).click();
  await restSheet(main.getByRole("button", { name: /^Rest between rounds/ }), "Rest between rounds", "1:30");
  await restSheet(main.getByRole("button", { name: /^Rest between exercises/ }), "Rest between exercises", "0:30");

  // Row 1000 m, no weight (recorded live), a note
  await addEx(main, "Row");
  await type(main.getByLabel("Row set 1 distance"), "1000m");
  await expect(main.getByLabel("Weight or time for Row")).toHaveValue("none");
  await expect(main.getByText("recorded live")).toBeVisible();
  await main.getByRole("button", { name: "More for Row" }).click();
  await page.getByRole("dialog", { name: "Row options" }).getByRole("button", { name: "Add a note" }).click();
  await type(page.getByRole("dialog", { name: "Note" }).getByLabel("Note", { exact: true }), '4:00 @2k+10"');
  await page.getByRole("dialog", { name: "Note" }).getByRole("button", { name: "DONE" }).click();

  // Wall Balls: reps ladder 21-15-9 @ 6 kg
  await addEx(main, "Wall Balls");
  await main.getByRole("button", { name: "More for Wall Balls" }).click();
  const menu = page.getByRole("dialog", { name: "Wall Balls options" });
  await menu.getByRole("switch", { name: /Reps ladder/ }).click();
  await expect(menu.getByRole("switch", { name: /Reps ladder/ })).toHaveAttribute("aria-checked", "true");
  await shot(page, "builder-exercise-menu");
  await menu.getByRole("button", { name: "CLOSE" }).click();
  await type(main.getByLabel("Reps ladder, one number per round"), "21-15-9");
  await type(main.getByLabel("Wall Balls weight"), "6");
  await expect(main.getByLabel("Reps per round")).toContainText("Round 3 9");
  await expect(main.getByText("set by the ladder")).toBeVisible();

  // Burpees: 10 reps, 2 sets, rest between sets 0:30
  await addEx(main, "Burpees");
  await type(main.getByLabel("Burpees set 1 reps"), "10");
  await main.getByRole("button", { name: "+ SET" }).last().click();
  await expect(main.getByLabel("Burpees set 2 reps")).toHaveValue("10");
  await restSheet(main.getByRole("button", { name: /^Rest between sets/ }), "Rest between sets", "0:30");

  // 3 Cool-down (optional); rest between Warm-up and Row Conditioning 1:00
  await addBlock("Cool-down", true);
  await restSheet(page.getByRole("button", { name: /^Rest between blocks after Warm-up/ }), "Rest between blocks", "1:00");
  await shot(page, "builder", true);

  // Hold and drag: Cool-down above Row Conditioning, then back to the end
  await holdDrag(page, blk(3, "Cool-down").locator(".sb-head"), () => blk(2, "Row Conditioning"), "top", "builder-drag-block");
  await expect.poll(async () => (await mine())?.payload.blocks?.map((b) => b.name)).toEqual(["Warm-up", "Cool-down", "Row Conditioning"]);
  await holdDrag(page, blk(2, "Cool-down").locator(".sb-head"), () => blk(3, "Row Conditioning"), "bottom");
  await expect.poll(async () => (await mine())?.payload.blocks?.map((b) => b.name)).toEqual(["Warm-up", "Row Conditioning", "Cool-down"]);
  // Burpees above Wall Balls, inside the block
  await holdDrag(page, main.locator(".sb-ex-name", { hasText: "Burpees" }), () => main.locator(".sb-ex", { hasText: "Wall Balls" }), "top");
  await expect.poll(async () => (await mine())?.payload.items?.filter((x) => x.round === 1 && x.label !== "Air Squats").map((x) => `${x.label}.${x.set}`))
    .toEqual(["Row.1", "Burpees.1", "Burpees.2", "Wall Balls.1"]);

  const l = (await mine())!;
  expect(l.payload.blocks!.map((b) => [b.name, b.rounds, b.rest_seconds, b.optional, b.rest_between_exercises_seconds ?? 0, b.rest_after_seconds ?? 0]))
    .toEqual([["Warm-up", 1, 0, true, 0, 60], ["Row Conditioning", 3, 90, false, 30, 0], ["Cool-down", 1, 0, true, 0, 0]]);
  const items = l.payload.items!;
  expect(items.filter((x) => x.label === "Wall Balls").map((x) => [x.round, x.reps, x.weight_kg, x.ladder])).toEqual([[1, 21, 6, true], [2, 15, 6, true], [3, 9, 6, true]]);
  expect(items.filter((x) => x.label === "Row").map((x) => [x.distance_meters, x.target_text])).toEqual(Array(3).fill([1000, '4:00 @2k+10"']));
  expect(items.filter((x) => x.label === "Burpees").map((x) => [x.round, x.set, x.reps, x.rest_seconds]))
    .toEqual([[1, 1, 10, 30], [1, 2, 10, 30], [2, 1, 10, 30], [2, 2, 10, 30], [3, 1, 10, 30], [3, 2, 10, 30]]);
  expect(items.find((x) => x.label === "Air Squats")).toMatchObject({ unit: "seconds", duration_seconds: 20, set: 1 });
  expect(new Set(items.filter((x) => x.label === "Burpees").map((x) => x.ex_id)).size).toBe(1);
  await page.getByRole("button", { name: "SAVE" }).click();

  // START (ours is the last START SESSION on Today), skip the optional warm-up; Burpees show their set
  await page.getByRole("button", { name: "START SESSION" }).last().click();
  await expect(page.getByRole("timer", { name: "Workout time" })).toBeVisible();
  await page.getByRole("button", { name: "Skip warm-up" }).click();
  await expect(page.getByRole("heading", { name: "Row", exact: true })).toBeVisible();
  await expect(page.getByLabel("Row metres")).toHaveAttribute("placeholder", "1000");
  await expect(page.getByText("Burpees · Set 2 / 2").first()).toBeVisible();
  await expect(page.getByText("21 reps · 6 kg")).toBeVisible();
  await shot(page, "builder-live", true);
});

test("Cancel puts the session back as it was when opened", async ({ page }) => {
  await planHyrox(page, "Engine");
  await page.getByRole("button", { name: "+ ADD BLOCK" }).click();
  await expect.poll(async () => (await mine())?.payload.blocks?.length).toBe(1);
  await page.getByRole("button", { name: "SAVE" }).click();
  await page.getByRole("button", { name: "Edit the plan" }).click();
  await expect(page.getByRole("button", { name: "SAVE" })).toBeVisible();

  await type(page.getByLabel("Session name"), "Engine 2");
  await page.getByRole("button", { name: "+ ADD BLOCK" }).click();
  await expect.poll(async () => { const l = await mine(); return l && [l.title, l.payload.blocks?.length]; }).toEqual(["Engine 2", 2]);
  await page.getByRole("button", { name: "Cancel" }).click();
  await page.getByRole("dialog", { name: "Discard your changes?" }).getByRole("button", { name: "DISCARD" }).click();
  await expect.poll(async () => { const l = await mine(); return l && [l.title, l.payload.blocks?.length]; }).toEqual(["Engine", 1]);
});
