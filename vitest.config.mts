import { defineConfig } from "vitest/config";

export default defineConfig({
  resolve: {
    tsconfigPaths: true,
  },
  test: {
    environment: "node",
    setupFiles: ["./tests/setup.ts"],
    include: ["tests/unit/**/*.test.ts", "tests/integration/**/*.test.ts"],
    exclude: ["tests/e2e/**"],
    // Integration tests spawn the Prisma CLI to migrate a fresh SQLite
    // file; with several integration test files now running their own
    // migration in parallel, CPU contention pushes each one past the
    // 10s default (and even past 30s under load).
    hookTimeout: 60000,
    // Several auth tests make multiple real (async, cost-11) bcrypt
    // calls in sequence - deliberately not weakened for test speed
    // (see docs/AUTH.md) - which can exceed the 5s default under
    // parallel load.
    testTimeout: 15000,
  },
});
