import { defineConfig, devices } from "@playwright/test";

process.loadEnvFile(".env.local");

/**
 * Needs `npx convex dev` and `npm run dev` running, and Clerk test keys.
 * Set CHROMIUM_PATH to use an installed Chromium instead of Playwright's own.
 */
export default defineConfig({
  testDir: "e2e",
  fullyParallel: true,
  workers: 2,
  timeout: 60_000,
  expect: { timeout: 10_000 },
  reporter: "list",
  use: {
    ...devices["Desktop Chrome"],
    baseURL: "http://localhost:3000",
    launchOptions: { executablePath: process.env.CHROMIUM_PATH },
    screenshot: "only-on-failure",
  },
  projects: [
    { name: "setup", testMatch: /setup\.ts/ },
    { name: "app", testMatch: /.*\.spec\.ts/, dependencies: ["setup"] },
  ],
});
