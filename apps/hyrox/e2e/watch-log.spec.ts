// A session from the watch: correct the effort, mark it as a test and back; both reach the database, the steps stay.
import { expect, test } from "@playwright/test";
import { rest, shot, signIn } from "./stack";

const ID = "watch_e2e";
type Row = { rpe: number; source: string; rid: string; payload: { mark?: string; steps: unknown[] } };
const stored = async () => ((await (await rest(`session_logs?id=eq.${ID}&select=rpe,source,rid,payload`)).json()) as Row[])[0];

test.beforeEach(async () => {
  await rest(`session_logs?id=eq.${ID}`, { method: "DELETE" });
  const [{ id }] = (await (await rest("athletes?select=id&limit=1")).json()) as { id: string }[];
  const res = await rest("session_logs", { method: "POST", body: JSON.stringify({
    athlete_id: id, id: ID, rid: "e2e-1", date: "2026-12-01", kind: "hyrox", title: "Gym HYROX", status: "done", source: "watch", rpe: 7,
    started_at: "2026-12-01T09:00:00Z", ended_at: "2026-12-01T09:45:00Z", updated_at: "2026-12-01T09:45:00Z",
    payload: { v: 1, steps: [{ i: 0, k: "run", n: "Run", s: 278, dist: 800, hr: 164, hrx: 177 }, { i: 1, k: "stn", n: "Wall Balls", s: 54 }] },
  }) });
  expect(res.ok).toBe(true);
});
test.afterEach(async () => { await rest(`session_logs?id=eq.${ID}`, { method: "DELETE" }); });

test("effort and test mark on a watch session", async ({ page }) => {
  await page.clock.setSystemTime(new Date("2026-12-01T12:00:00"));
  await signIn(page);
  await page.getByRole("button", { name: "Log", exact: true }).click();
  await page.getByRole("button", { name: /Gym HYROX/ }).click();
  const d = page.getByRole("dialog", { name: "Logged session" });
  await expect(d.getByText("they include walking")).toBeVisible();
  await d.getByRole("button", { name: /^RPE 6,/ }).click();
  await expect(d.getByRole("button", { name: /^RPE 6,/ })).toHaveAttribute("aria-pressed", "true");
  await d.getByRole("button", { name: "App test, don't count" }).click();
  await expect(d.getByText("Not counted: no load, no station times")).toBeVisible();
  await expect.poll(async () => { const r = await stored(); return [r.rpe, r.payload.mark, r.source, r.rid, r.payload.steps.length]; }).toEqual([6, "test", "watch", "e2e-1", 2]);
  await shot(page, "watch-session", true);
  expect(await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth)).toBe(true);
  await d.getByRole("button", { name: "App test, don't count" }).click();
  await expect.poll(async () => "mark" in (await stored()).payload).toBe(false);
});
