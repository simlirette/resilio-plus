// V1 gate, automated on the local stack: sign in with the email code, start today's gym session,
// see "last time" from Hevy, go offline, log + finish, reload offline, come back online → row in DB.
// Needs: `supabase start` + seed with HYROX_ATHLETE_EMAIL=athlete@hyrox.test (see the V1 plan).
import { expect, test } from "@playwright/test";
import { execSync } from "node:child_process";

const API = "http://127.0.0.1:54321";
const MAIL = "http://127.0.0.1:54324";
const EMAIL = "athlete@hyrox.test";
// The local stack's secret key, read from the running stack. Never a hosted key, never in git.
const SECRET: string = process.env.HYROX_LOCAL_SECRET ??
  JSON.parse(execSync("pnpm dlx supabase status -o json", { encoding: "utf8" }).replace(/^[^{]*/, "")).SECRET_KEY;

const rest = (path: string, init: RequestInit = {}) =>
  fetch(`${API}/rest/v1/${path}`, { ...init, headers: { apikey: SECRET, "Content-Type": "application/json", ...(init.headers ?? {}) } });

async function latestCode(): Promise<string | null> {
  const list = await (await fetch(`${MAIL}/api/v1/messages?limit=1`)).json();
  const id = list.messages?.[0]?.ID;
  if (!id) return null;
  const msg = await (await fetch(`${MAIL}/api/v1/message/${id}`)).json();
  return /\b(\d{6})\b/.exec(`${msg.Text ?? ""} ${msg.HTML ?? ""}`)?.[1] ?? null;
}

test("log a gym session offline and sync it when back online", async ({ page, context }) => {
  await rest("session_logs?source=eq.app", { method: "DELETE" });
  await rest("app_feedback?text=like.e2e*", { method: "DELETE" });
  await fetch(`${MAIL}/api/v1/messages`, { method: "DELETE" });
  await page.clock.setSystemTime(new Date("2026-11-30T12:00:00"));

  // Sign in with the code from the email.
  await page.goto("/");
  await page.getByLabel("Your email").fill(EMAIL);
  await page.getByRole("button", { name: "Send me a code" }).click();
  await expect(page.getByText(/Code sent/)).toBeVisible();
  let code: string | null = null;
  await expect.poll(async () => (code = await latestCode()), { timeout: 15_000 }).not.toBeNull();
  await page.getByLabel("Code from the email").fill(code!);
  await page.getByRole("button", { name: "Sign in" }).click();

  // Today: plan loaded from Supabase.
  await expect(page.getByText(/days to HYROX/)).toBeVisible();
  await expect(page.getByRole("status").getByText("Saved", { exact: true })).toBeVisible();
  await page.evaluate(async () => { await navigator.serviceWorker.ready; });

  await page.screenshot({ path: "test-results/screens/1-today.png", fullPage: true });
  // Start the gym session; "last time" comes from the Hevy import.
  const card = page.locator(".card", { hasText: "Legs + abs" });
  await card.getByRole("button", { name: "Start" }).click();
  await expect(page.locator(".last").filter({ hasText: "Last (" }).first()).toBeVisible();

  await page.screenshot({ path: "test-results/screens/2-log.png", fullPage: true });
  // Offline: tick a set, RPE, notes, finish.
  await context.setOffline(true);
  await page.getByRole("button", { name: "Set 1 done" }).first().click();
  await expect(page.locator(".rest")).toBeVisible();
  await page.getByRole("button", { name: "7", exact: true }).click();
  await page.getByLabel("Notes for the coach").fill("e2e offline");
  await page.getByRole("button", { name: "Finish session" }).click();
  await expect(page.getByText("Offline · saved on this phone")).toBeVisible();
  await expect(card.getByText("Done", { exact: true })).toBeVisible();
  expect(await (await rest("session_logs?source=eq.app&select=id")).json()).toEqual([]);

  // Reload while offline: the service worker serves the app, IndexedDB the data.
  await page.reload();
  await expect(page.locator(".card", { hasText: "Legs + abs" }).getByText("Done", { exact: true })).toBeVisible();

  // Back online: the outbox flushes.
  await context.setOffline(false);
  await page.evaluate(() => window.dispatchEvent(new Event("online")));
  await expect.poll(async () => {
    const rows = await (await rest("session_logs?source=eq.app&select=status,rpe,notes,payload")).json();
    return rows[0] ? { status: rows[0].status, rpe: rows[0].rpe, notes: rows[0].notes, set1: rows[0].payload.exercises[0].sets[0].done } : null;
  }, { timeout: 20_000 }).toEqual({ status: "done", rpe: 7, notes: "e2e offline", set1: true });
  await expect(page.getByRole("status").getByText("Saved", { exact: true })).toBeVisible();

  // History shows it next to the Hevy imports.
  await page.getByRole("button", { name: "History" }).click();
  await expect(page.getByRole("button", { name: /^Mon 30 Nov Legs \+ abs/ })).toBeVisible();
  await expect(page.getByText(/· Hevy/).first()).toBeVisible();

  await page.screenshot({ path: "test-results/screens/3-history.png", fullPage: true });
  // ✎ note reaches app_feedback.
  await page.getByRole("button", { name: "Note about the app" }).click();
  await page.getByLabel("Note about the app").last().fill("e2e note");
  await page.getByRole("button", { name: "Save note" }).click();
  await expect.poll(async () => (await (await rest("app_feedback?text=eq.e2e%20note&select=screen")).json()).length).toBe(1);
});
