import path from "node:path";
import { defineConfig, devices } from "@playwright/test";

const PORT = Number(process.env.E2E_PORT || 5000);
const BASE_URL = process.env.E2E_BASE_URL || `http://127.0.0.1:${PORT}`;

export default defineConfig({
  testDir: "./e2e",
  fullyParallel: false,
  workers: 1,
  forbidOnly: Boolean(process.env.CI),
  retries: process.env.CI ? 1 : 0,
  timeout: 45_000,
  expect: {
    timeout: 10_000,
  },
  outputDir: "./playwright-results",
  reporter: [
    ["list"],
    ["html", { outputFolder: "playwright-report", open: "never" }],
  ],
  use: {
    baseURL: BASE_URL,
    trace: process.env.CI ? "on" : "retain-on-failure",
    screenshot: "only-on-failure",
    video: "retain-on-failure",
  },
  projects: [
    {
      name: "chromium",
      use: { ...devices["Desktop Chrome"] },
    },
  ],
  webServer: {
    command: "node complaint-management-frontend/backend/dist/server.js",
    url: `${BASE_URL}/api/health/ready`,
    reuseExistingServer: !process.env.CI,
    timeout: 60_000,
    env: {
      NODE_ENV: "test",
      LOG_LEVEL: "warn",
      PORT: String(PORT),
      MONGODB_URI:
        process.env.MONGODB_URI || "mongodb://127.0.0.1:27017/complaint_management_e2e",
      CLIENT_DIST_DIR: path.resolve(__dirname, "complaint-management-frontend", "dist"),
      CORS_ORIGINS: `${BASE_URL},http://localhost:${PORT}`,
      RATE_LIMIT_MAX: "5000",
      AUTH_RATE_LIMIT_MAX: "200",
    },
  },
});
