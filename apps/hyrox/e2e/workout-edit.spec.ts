// Athlete note 2026-12-04: replace an exercise (⇄ in the open card's corner) and reorder by long-press + drag,
// across sections too. Local stack, the seeded plan (Legs + abs on Mon 30 Nov).
import { expect, test, type Locator, type Page } from "@playwright/test";
import { rest, shot, signIn } from "./stack";

type Ex = { title: string; section?: string; replaces?: { title: string } | null; sets: { done: boolean }[] };

test.beforeEach(async () => {
  await rest("session_logs?source=eq.app", { method: "DELETE" });
});

/** The saved log's exercises once `ok` holds (writes are debounced and go through the outbox). */
async function saved(ok: (ex: Ex[]) => boolean): Promise<Ex[]> {
  let last: Ex[] = [];
  for (let i = 0; i < 40; i++) {
    const rows = await (await rest("session_logs?source=eq.app&kind=eq.strength&select=payload")).json() as { payload: { exercises: Ex[] } }[];
    last = rows[0]?.payload.exercises ?? [];
    if (ok(last)) return last;
    await new Promise((r) => setTimeout(r, 250));
  }
  return last;
}

const centre = async (l: Locator) => {
  const b = (await l.boundingBox())!;
  return { x: b.x + b.width / 2, y: b.y + b.height / 2 };
};

/** Hold still on `from` past the long press, then drag to `to` and let go. */
async function longDrag(page: Page, from: Locator, to: () => Promise<{ x: number; y: number }>) {
  const a = await centre(from);
  await page.mouse.move(a.x, a.y);
  await page.mouse.down();
  await page.waitForTimeout(650);
  await expect(page.getByRole("status", { name: /^Moving / })).toBeVisible();
  const b = await to();
  await page.mouse.move(b.x, b.y, { steps: 8 });
  await page.mouse.up();
}

test("reorder: long-press a row and drop it in another section; a quick swipe does not lift it", async ({ page }) => {
  await page.clock.setSystemTime(new Date("2026-11-30T17:00:00"));
  await signIn(page);
  await page.getByRole("button", { name: "START SESSION" }).click();
  const warm = page.getByRole("region", { name: "Warm-up" });
  const work = page.getByRole("region", { name: "Workout" });
  const goblet = work.getByRole("button", { name: /^Goblet Squat/ });

  // A press that moves at once is a scroll: nothing lifts, nothing moves.
  const g = await centre(goblet);
  await page.mouse.move(g.x, g.y);
  await page.mouse.down();
  await page.mouse.move(g.x, g.y - 40, { steps: 4 });
  await page.waitForTimeout(650);
  await page.mouse.up();
  await expect(page.getByRole("status", { name: /^Moving / })).toHaveCount(0);
  await expect(work.getByRole("button", { name: /^Goblet Squat/ })).toBeVisible();

  // Long press Goblet Squat, drop it under Air Bike in WARM-UP.
  await longDrag(page, goblet, async () => {
    const add = await centre(warm.getByRole("button", { name: "+ Add exercise" }));
    return { x: add.x, y: add.y - 20 };
  });
  await expect(warm.getByRole("button", { name: /^Goblet Squat/ })).toBeVisible();
  await expect(work.getByRole("button", { name: /^Goblet Squat/ })).toHaveCount(0);
  await expect(warm.getByText("0 / 2")).toBeVisible();
  await shot(page, "01-workout-reordered");
  const ex = await saved((x) => x[1]?.section === "warmup");
  expect(ex.slice(0, 2).map((e) => `${e.section}:${e.title}`)).toEqual(["warmup:Air Bike", "warmup:Goblet Squat"]);

  // A plain tap still opens the row (the drop's click is swallowed, not the next one).
  await warm.getByRole("button", { name: /^Goblet Squat/ }).click();
  await expect(page.getByRole("heading", { name: "Goblet Squat" })).toBeVisible();
});

test("replace: before any set it takes the place; after a done set the new one goes below", async ({ page }) => {
  await page.clock.setSystemTime(new Date("2026-11-30T17:00:00"));
  await signIn(page);
  await page.getByRole("button", { name: "START SESSION" }).click();
  const work = page.getByRole("region", { name: "Workout" });

  // Open Bulgarian Split Squat, ⇄ → Reverse lunge (no history: BW placeholder).
  await work.getByRole("button", { name: /^Bulgarian Split Squat/ }).click();
  await page.getByRole("button", { name: "Replace Bulgarian Split Squat (Dumbbell)" }).click();
  const sheet = page.getByRole("dialog", { name: "Replace exercise" });
  await expect(sheet).toContainText("the new exercise takes its place. Only this workout changes, not the plan.");
  await expect(sheet.getByRole("button", { name: "REPLACE", exact: true })).toBeDisabled();
  await shot(page, "01-replace-sheet");
  await sheet.getByLabel("New exercise").fill("Reverse lunge");
  await sheet.getByRole("button", { name: "REPLACE", exact: true }).click();
  await expect(sheet).toHaveCount(0);
  // The new exercise stays open in the same place.
  await expect(page.getByRole("heading", { name: "Reverse lunge" })).toBeVisible();
  await expect(page.getByRole("heading", { name: /Bulgarian/ })).toHaveCount(0);
  await expect(page.getByLabel("Reverse lunge set 1 kg")).toHaveAttribute("placeholder", "BW");
  let ex = await saved((x) => x.some((e) => e.title === "Reverse lunge"));
  const lunge = ex.find((e) => e.title === "Reverse lunge")!;
  expect(lunge).toMatchObject({ section: "main", replaces: { title: "Bulgarian Split Squat (Dumbbell)" } });

  // Goblet Squat: one set done, then ⇄ → the done set stays, the new exercise takes the rest, right below.
  await work.getByRole("button", { name: /^Goblet Squat/ }).click();
  await page.getByRole("button", { name: "Complete Goblet Squat warm-up set", exact: true }).click();
  const skip = page.getByRole("button", { name: "SKIP" });
  if (await skip.isVisible()) await skip.click();
  await page.getByRole("button", { name: "Replace Goblet Squat" }).click();
  await expect(sheet).toContainText("your done sets stay with it, the new exercise takes the rest.");
  await sheet.getByLabel("New exercise").fill("Leg press");
  await sheet.getByRole("button", { name: "REPLACE", exact: true }).click();
  ex = await saved((x) => x.some((e) => e.title === "Leg press"));
  const gi = ex.findIndex((e) => e.title === "Goblet Squat");
  expect(ex[gi].sets.map((s) => s.done)).toEqual([true]);
  expect(ex[gi + 1]).toMatchObject({ title: "Leg press", replaces: { title: "Goblet Squat" } });
  expect(ex[gi + 1].sets).toHaveLength(2);
  await expect(work.getByRole("button", { name: /^Goblet Squat · / })).toBeVisible();
});

test("reorder by touch (iPhone): long press, drag with the finger, drop into COOL-DOWN", async ({ page }) => {
  await page.clock.setSystemTime(new Date("2026-11-30T17:00:00"));
  await signIn(page);
  await page.getByRole("button", { name: "START SESSION" }).click();
  const work = page.getByRole("region", { name: "Workout" });
  const cool = page.getByRole("region", { name: "Cool-down" });
  await cool.scrollIntoViewIfNeeded();
  const rows = work.locator("[data-ei]");
  const lastRow = rows.last();
  const title = (await lastRow.locator(".nm").innerText()).trim();
  const cdp = await page.context().newCDPSession(page);
  const touch = (type: string, x: number, y: number) =>
    cdp.send("Input.dispatchTouchEvent", { type, touchPoints: type === "touchEnd" ? [] : [{ x, y }] });

  const a = await centre(lastRow);
  await touch("touchStart", a.x, a.y);
  await page.waitForTimeout(650);
  await expect(page.getByRole("status", { name: `Moving ${title}` })).toBeVisible();
  const b = await centre(cool.getByRole("button", { name: "+ Add exercise" }));
  for (let i = 1; i <= 8; i++) await touch("touchMove", a.x, a.y + ((b.y - 20 - a.y) * i) / 8);
  await shot(page, "01-workout-dragging");
  await touch("touchEnd", 0, 0);

  await expect(page.getByRole("status", { name: /^Moving / })).toHaveCount(0);
  await expect(cool.locator("[data-ei]").filter({ hasText: title })).toBeVisible();
  const ex = await saved((x) => x.at(-1)?.section === "cooldown");
  expect(ex.at(-1)).toMatchObject({ title, section: "cooldown" });
});
