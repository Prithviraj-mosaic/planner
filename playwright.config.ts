import { defineConfig, devices } from "@playwright/test";
import { address } from "./e2e/places.ts";

// Set BROWSER_PATH to test with a Chromium that is already installed.
const executablePath = process.env.BROWSER_PATH;

export default defineConfig({
  testDir: "e2e",
  fullyParallel: true,
  forbidOnly: Boolean(process.env.CI),
  reporter: [["line"], ["junit", { outputFile: "reports/playwright.xml" }]],
  use: {
    baseURL: address,
    actionTimeout: 5000,
  },
  projects: [
    {
      name: "chromium",
      use: {
        ...devices["Desktop Chrome"],
        ...(executablePath && { launchOptions: { executablePath } }),
      },
    },
    {
      // Safari's engine, which has to say where a change comes from too.
      name: "webkit",
      testMatch: "local.spec.ts",
      use: { ...devices["Desktop Safari"] },
    },
  ],
  webServer: {
    command: "pnpm build && node e2e/server.ts",
    url: address,
  },
});
