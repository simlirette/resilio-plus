// Draws the app icons (BASE: yellow "B" in the app's display font + finish bar, on the app's background) as PNGs.
// Square on purpose: iOS rounds the corners. The drawing stays inside the 80 % safe zone for maskable icons.
// Run: npm run icons (needs the Playwright browser, like the e2e tests).
import { chromium } from "@playwright/test";
import { readFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";

const ROOT = join(dirname(fileURLToPath(import.meta.url)), "..");
const LETTER = "B";
const font = readFileSync(join(ROOT, "node_modules/@fontsource/barlow-condensed/files/barlow-condensed-latin-700-normal.woff2")).toString("base64");

const html = (size) => `<style>
@font-face { font-family: BC; font-weight: 700; src: url(data:font/woff2;base64,${font}); }
body { margin: 0; } svg { display: block; }</style>
<svg width="${size}" height="${size}" viewBox="0 0 100 100">
  <rect width="100" height="100" fill="#0A0A0B"/>
  <text x="50" y="66" text-anchor="middle" font-family="BC" font-weight="700" font-size="72" fill="#FFD60A">${LETTER}</text>
  <rect x="27" y="76" width="46" height="4.5" fill="#F5F5F2"/>
</svg>`;

const browser = await chromium.launch();
for (const [name, size] of [["icon-192.png", 192], ["icon-512.png", 512], ["apple-touch-icon.png", 180]]) {
  const page = await browser.newPage({ viewport: { width: size, height: size } });
  await page.setContent(html(size));
  await page.evaluate(() => document.fonts.load("700 72px BC"));
  await page.screenshot({ path: join(ROOT, "public", name) });
  await page.close();
  console.log(`${name} ${size}px`);
}
await browser.close();
