// Loads the production URL headless and checks the sign-in screen renders without console errors.
// Usage: node e2e/prod-smoke.mjs [url]
import { chromium } from "@playwright/test";

const url = process.argv[2] ?? "https://hyrox-theta.vercel.app";
const browser = await chromium.launch();
const page = await browser.newPage({ viewport: { width: 390, height: 844 } });
const errors = [];
page.on("console", (m) => { if (m.type() === "error") errors.push(m.text()); });
page.on("pageerror", (e) => errors.push(String(e)));
await page.goto(url, { waitUntil: "networkidle" });
const heading = await page.locator("h1").first().textContent();
const sw = await page.evaluate(async () => !!(await navigator.serviceWorker.getRegistration()));
console.log(JSON.stringify({ heading, serviceWorker: sw, errors }));
await browser.close();
process.exit(heading === "Sign in" && errors.length === 0 ? 0 : 1);
