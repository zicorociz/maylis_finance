import { defineConfig } from "@playwright/test";
export default defineConfig({
  testDir: "./tests/browser",
  outputDir: "./test-results/browser-artifacts",
  fullyParallel: false,
  workers: 1,
  timeout: 45000,
  expect: { timeout: 10000 },
  reporter: [
    ["list"],
    ["json", { outputFile: "test-results/browser.json" }],
    ["html", { outputFolder: "test-results/browser-report", open: "never" }],
  ],
  use: {
    baseURL: "http://127.0.0.1:4173",
    headless: true,
    viewport: { width: 1440, height: 1050 },
    trace: "retain-on-failure",
    screenshot: "only-on-failure",
    launchOptions: {
      ...(process.env["BROWSER_EXECUTABLE_PATH"]
        ? { executablePath: process.env["BROWSER_EXECUTABLE_PATH"] }
        : {}),
      args: JSON.parse(process.env["BROWSER_ARGS"] ?? "[]"),
    },
  },
  webServer: {
    command: "node node_modules/vite/bin/vite.js --host 127.0.0.1 --port 4173",
    url: "http://127.0.0.1:4173",
    reuseExistingServer: false,
    timeout: 60000,
    env: {
      VITE_SUPABASE_URL: "https://maylis-fixture.supabase.co",
      VITE_SUPABASE_PUBLISHABLE_KEY: "sb_publishable_synthetic_browser_fixture",
      SUPABASE_URL: "https://maylis-fixture.supabase.co",
      SUPABASE_PUBLISHABLE_KEY: "sb_publishable_synthetic_browser_fixture",
    },
  },
});
