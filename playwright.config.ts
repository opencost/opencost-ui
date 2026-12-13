import { defineConfig, devices } from "@playwright/test";

const PORT = Number(process.env.E2E_PORT || 4173);
const BASE_URL = process.env.E2E_BASE_URL || `http://127.0.0.1:${PORT}`;
const DEMO_BASE_URL =
  process.env.DEMO_BASE_URL || "https://demo.infra.opencost.io";

export default defineConfig({
  testDir: "./e2e",
  fullyParallel: true,
  forbidOnly: !!process.env.CI,
  // Zero retries per test-plan: never disguise a defect with retries.
  retries: 0,
  workers: process.env.CI ? 2 : 2,
  timeout: 30_000,
  expect: {
    timeout: 10_000,
  },
  reporter: [
    ["list"],
    ["html", { outputFolder: "playwright-report", open: "never" }],
    ["junit", { outputFile: "test-results/junit.xml" }],
  ],
  use: {
    baseURL: BASE_URL,
    locale: "en-US",
    timezoneId: "UTC",
    trace: "retain-on-failure",
    screenshot: "only-on-failure",
    video: "retain-on-failure",
    acceptDownloads: true,
  },
  webServer: process.env.E2E_SKIP_SERVER
    ? undefined
    : {
        command: "node e2e/server/spa-server.mjs",
        url: BASE_URL,
        reuseExistingServer: !process.env.CI,
        timeout: 30_000,
      },
  projects: [
    {
      name: "ui-contract",
      testIgnore: [/stack\.spec\.ts/, /demo-smoke\.spec\.ts/, /accessibility\.spec\.ts/],
      use: {
        ...devices["Desktop Chrome"],
        timezoneId: "UTC",
      },
    },
    {
      name: "ui-contract-chicago",
      testMatch: [/reports\.spec\.ts/, /allocation-reports\.spec\.ts/, /cloud-cost\.spec\.ts/],
      use: {
        ...devices["Desktop Chrome"],
        timezoneId: "America/Chicago",
      },
    },
    {
      name: "accessibility",
      testMatch: [/accessibility\.spec\.ts/],
      use: {
        ...devices["Desktop Chrome"],
        timezoneId: "UTC",
      },
    },
    {
      name: "firefox",
      testMatch: [/shell\.spec\.ts/, /reports\.spec\.ts/, /settings\.spec\.ts/],
      use: {
        ...devices["Desktop Firefox"],
        timezoneId: "UTC",
      },
    },
    {
      name: "webkit",
      testMatch: [/shell\.spec\.ts/, /reports\.spec\.ts/, /settings\.spec\.ts/],
      use: {
        ...devices["Desktop Safari"],
        timezoneId: "UTC",
      },
    },
    {
      name: "stack",
      testMatch: [/stack\.spec\.ts/],
      use: {
        ...devices["Desktop Chrome"],
        timezoneId: "UTC",
      },
    },
    {
      name: "demo-smoke",
      testMatch: [/demo-smoke\.spec\.ts/],
      use: {
        ...devices["Desktop Chrome"],
        baseURL: DEMO_BASE_URL,
        timezoneId: "UTC",
      },
    },
  ],
});
