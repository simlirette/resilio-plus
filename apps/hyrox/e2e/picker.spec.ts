// The exercise picker finds a bank exercise and saves its id.
import { expect, test } from "@playwright/test";
import { rest, signIn } from "./stack";

test.beforeEach(async () => {
  await rest("session_logs?source=eq.app", { method: "DELETE" });
  await rest("exercise_bank?id=neq.__none__", { method: "DELETE" });
  await rest("exercise_bank", { method: "POST", body: JSON.stringify([
    { id: "b_devil-press", name: "Devil Press", aliases: ["DB Devil Press"], primary_muscle: "shoulders", other_muscles: ["chest"],
      equipment: ["Dumbbells"], kind: "strength" },
  ]), headers: { Prefer: "return=minimal" } });
});

test("search the bank, pick, the log keeps the bank id", async ({ page }) => {
  await page.clock.setSystemTime(new Date("2026-11-30T17:00:00")); // the seeded "Legs + abs" day (as workout.spec.ts)
  await signIn(page);
  await page.getByRole("button", { name: "START SESSION" }).click();
  const main = page.getByRole("region", { name: "Workout" });
  await main.getByRole("button", { name: "+ Add exercise" }).click();
  const sheet = page.getByRole("dialog", { name: "Add exercise" });
  // CANCEL closes; the sheet reopens with an empty search box
  await sheet.getByLabel("Exercise name (main)").fill("dev");
  await sheet.getByRole("button", { name: "CANCEL", exact: true }).click();
  await expect(sheet).toBeHidden();
  await main.getByRole("button", { name: "+ Add exercise" }).click();
  await expect(sheet.getByLabel("Exercise name (main)")).toHaveValue("");
  await sheet.getByLabel("Exercise name (main)").fill("devil");
  await sheet.getByRole("button", { name: /Devil Press/ }).click();
  await expect(main.getByRole("button", { name: /^Devil Press/ })).toBeVisible();
  for (let i = 0; i < 40; i++) {
    const rows = await (await rest("session_logs?source=eq.app&kind=eq.strength&select=payload")).json() as
      { payload: { exercises: { template_id: string | null; title: string }[] } }[];
    if (rows[0]?.payload.exercises.some((e) => e.template_id === "b_devil-press" && e.title === "Devil Press")) return;
    await page.waitForTimeout(250);
  }
  throw new Error("the picked bank exercise was not saved with its id");
});
