// E2E against the local Supabase stack (supabase start) + a production build (vite preview).
// Prereqs: local stack running and seeded (see e2e/README in the spec), .env.local pointing at it.
import { defineConfig } from "@playwright/test";

export default defineConfig({
  testDir: ".",
  timeout: 90_000,
  retries: 0,
  workers: 1, // the specs share one local database
  use: {
    baseURL: "http://127.0.0.1:5191",
    viewport: { width: 390, height: 844 },
    isMobile: true,
    hasTouch: true,
    serviceWorkers: "allow",
    trace: "retain-on-failure",
  },
  webServer: {
    command: "pnpm build && pnpm preview",
    url: "http://127.0.0.1:5191",
    reuseExistingServer: true,
    timeout: 180_000,
  },
});
