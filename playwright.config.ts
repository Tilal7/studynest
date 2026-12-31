import { rmSync } from "node:fs";
import { defineConfig, devices } from "@playwright/test";
import { TEST_BASE_URL } from "./tests/e2e/test-env";
import { prepareIsolatedTestEnvironment } from "./tests/e2e/prepare-test-env";

// Day 7 test-isolation hardening: provisions a dedicated temporary
// SQLite database, uploads directory, and AUTH_SECRET before any test
// (or even `--list`) runs - this run never touches prisma/dev.db or the
// real uploads/ directory. Run synchronously here, at config-evaluation
// time, rather than in Playwright's `globalSetup` hook: the resulting
// env must be passed explicitly via `webServer.env` below, since a
// `globalSetup`-time `process.env` mutation was verified NOT to reliably
// reach the final `next start` process through the extra shell layer
// Windows adds to `npm run build && npm run start` (see
// tests/e2e/prepare-test-env.ts for the full reasoning and how this was
// diagnosed). `webServer.env` is Playwright's own documented mechanism
// for this and is merged directly into its `child_process.spawn()` call.
const { tmpDir, env: testEnv } = prepareIsolatedTestEnvironment();

// Playwright has no single awaitable "test run is completely finished"
// hook outside `globalTeardown` (a separate module, which would need its
// own way to learn `tmpDir` - an unnecessary complication when this
// config module stays loaded for the whole CLI invocation already).
// `process.on("exit")` handlers must be synchronous, which `rmSync` is.
process.on("exit", () => {
  try {
    rmSync(tmpDir, { recursive: true, force: true });
  } catch {
    // Best-effort: a file handle held open briefly by better-sqlite3
    // after the server process exits (the same documented Windows
    // behaviour as tests/integration/helpers/test-db.ts) should not
    // throw out of an `exit` handler. Safe to delete by hand - it's a
    // disposable temp directory under the OS temp root, never a path
    // inside the project.
  }
});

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
    baseURL: TEST_BASE_URL,
    trace: "on-first-retry",
  },
  webServer: {
    command: "npm run build && npm run start",
    url: TEST_BASE_URL,
    env: testEnv,
    // Never reuse an already-running server, in CI or locally - the
    // whole point of the isolated environment above is that this run
    // gets its own server bound to its own temporary database. A stray
    // process already listening on TEST_PORT from an interrupted
    // previous run should fail loudly (port in use) rather than being
    // silently adopted.
    reuseExistingServer: false,
    timeout: 120_000,
  },
  projects: [
    { name: "Desktop Chrome", use: { ...devices["Desktop Chrome"] } },
    { name: "Mobile Safari", use: { ...devices["iPhone 13"] } },
  ],
});
