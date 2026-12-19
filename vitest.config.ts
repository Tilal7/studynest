import { defineConfig } from "vitest/config";

export default defineConfig({
  resolve: {
    tsconfigPaths: true,
  },
  test: {
    environment: "node",
    include: ["tests/unit/**/*.test.ts", "tests/integration/**/*.test.ts"],
    exclude: ["tests/e2e/**"],
    // Integration tests spawn the Prisma CLI to migrate a fresh SQLite
    // file, which is slower than the 10s default on a cold cache.
    hookTimeout: 30000,
  },
});
