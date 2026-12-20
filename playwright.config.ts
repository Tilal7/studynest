import { defineConfig, devices } from "@playwright/test";

export default defineConfig({
  testDir: "./tests/e2e",
  fullyParallel: true,
  retries: process.env.CI ? 2 : 0,
  // Registration/login tests perform real, deliberately-not-weakened
  // async bcrypt work (see docs/AUTH.md) against a single Next.js
  // server process. Uncapped worker count throws many concurrent
  // CPU-bound hashes at that one process and queues them, which reads
  // as flaky timeouts rather than an app bug - bounding concurrency
  // here keeps the server responsive without touching the bcrypt cost
  // factor itself.
  workers: 4,
  timeout: 45_000,
  reporter: [["html", { open: "never" }]],
  use: {
    baseURL: "http://localhost:3000",
    trace: "on-first-retry",
  },
  webServer: {
    command: "npm run build && npm run start",
    url: "http://localhost:3000",
    reuseExistingServer: !process.env.CI,
    timeout: 120_000,
  },
  projects: [
    { name: "Desktop Chrome", use: { ...devices["Desktop Chrome"] } },
    { name: "Mobile Safari", use: { ...devices["iPhone 13"] } },
  ],
});
