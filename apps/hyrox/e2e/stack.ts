// Local Supabase stack helpers shared by the specs. Needs `supabase start`, seed + set-password with
// HYROX_ATHLETE_EMAIL=athlete@hyrox.test and HYROX_ATHLETE_PASSWORD=local-e2e-password (see the V1 plan).
import { expect, type Page } from "@playwright/test";
import { execSync } from "node:child_process";

const API = "http://127.0.0.1:54321";
export const EMAIL = "athlete@hyrox.test";
export const PASSWORD = "local-e2e-password"; // local test stack only (set by the local seed)
// The local stack's secret key, read from the running stack. Never a hosted key, never in git.
const SECRET: string = process.env.HYROX_LOCAL_SECRET ??
  JSON.parse(execSync("pnpm dlx supabase status -o json", { encoding: "utf8" }).replace(/^[^{]*/, "")).SECRET_KEY;

export const rest = (path: string, init: RequestInit = {}) =>
  fetch(`${API}/rest/v1/${path}`, { ...init, headers: { apikey: SECRET, "Content-Type": "application/json", ...(init.headers ?? {}) } });

export async function signIn(page: Page) {
  await page.goto("/");
  await page.getByLabel("Email").fill(EMAIL);
  await page.getByLabel("Password").fill(PASSWORD);
  await page.getByRole("button", { name: "Sign in" }).click();
  await expect(page.getByRole("status").getByText("Saved", { exact: true })).toBeVisible();
}

/** 390×844 viewport shot (+ the whole scrolling screen when `full`). */
export async function shot(page: Page, name: string, full = false) {
  await page.screenshot({ path: `test-results/screens/${name}.png` });
  if (full) await page.screenshot({ path: `test-results/screens/${name}-full.png`, fullPage: true });
}
