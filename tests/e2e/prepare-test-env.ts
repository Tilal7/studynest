import { execSync } from "node:child_process";
import { randomBytes } from "node:crypto";
import { mkdtempSync } from "node:fs";
import os from "node:os";
import path from "node:path";
import { TEST_PORT, TEST_BASE_URL } from "./test-env";

/**
 * Day 7 test-isolation hardening. Before this existed,
 * `playwright.config.ts` pointed at `http://localhost:3000` with
 * `reuseExistingServer: !process.env.CI` - locally, that silently
 * attached to whatever was already answering on port 3000 (a
 * developer's own `npm run dev`), and when nothing was running, its own
 * `npm run build && npm run start` child inherited the plain
 * `DATABASE_URL`/`COURSE_COVERS_DIR` from `.env` - the real
 * `prisma/dev.db` and the real `uploads/` directory. Every local e2e run
 * was mutating live development data.
 *
 * This builds a genuinely isolated environment instead: a fresh temp
 * directory holding its own SQLite database (migrated for real, never
 * copied from dev.db) and its own uploads directory, a freshly generated
 * `AUTH_SECRET`, and a fixed, non-default port (`TEST_PORT`, 3100) so an
 * accidental port collision with a real dev server is structurally
 * impossible rather than merely unlikely.
 *
 * The resulting env values are returned (not just written to
 * `process.env`) because `webServer.command` runs through at least one
 * extra shell layer on Windows (`cmd.exe /d /s /c "npm run build &&
 * npm run start"`, itself invoking a nested `npm run start`) - verified
 * empirically that a `PORT` set only via a parent `process.env` mutation
 * did not reliably reach the final `next start` process through that
 * chain, while Playwright's own documented `webServer.env` option
 * (merged directly into the exact `child_process.spawn()` call it makes)
 * did. `playwright.config.ts` calls this function directly at config-
 * evaluation time and passes the result as `webServer.env`.
 */
export type TestEnv = {
  tmpDir: string;
  env: Record<string, string>;
};

export function prepareIsolatedTestEnvironment(): TestEnv {
  const tmpDir = mkdtempSync(path.join(os.tmpdir(), "studynest-e2e-"));
  const dbPath = path.join(tmpDir, "test.db");
  const coversDir = path.join(tmpDir, "uploads", "course-covers");
  const databaseUrl = `file:${dbPath.replace(/\\/g, "/")}`;
  const authSecret = randomBytes(32).toString("base64url");

  // Playwright's `webServer.env` type requires every value to be a
  // defined string - `process.env` itself allows `undefined`, so the
  // ambient environment is filtered down before spreading it in.
  const ambientEnv = Object.fromEntries(
    Object.entries(process.env).filter(
      (entry): entry is [string, string] => entry[1] !== undefined,
    ),
  );

  const env: Record<string, string> = {
    ...ambientEnv,
    DATABASE_URL: databaseUrl,
    APP_URL: TEST_BASE_URL,
    AUTH_SECRET: authSecret,
    COURSE_COVERS_DIR: coversDir,
    PORT: String(TEST_PORT),
    // The seed script's own production guard checks NODE_ENV directly;
    // this subprocess must never be mistaken for a real deployment just
    // because an ambient NODE_ENV happened to be set to "production" in
    // the parent shell.
    NODE_ENV: "test",
  };

  try {
    execSync("npx prisma migrate deploy", {
      cwd: path.resolve(__dirname, "../.."),
      env: env as NodeJS.ProcessEnv,
      stdio: "pipe",
    });
    execSync("npx tsx prisma/seed.ts", {
      cwd: path.resolve(__dirname, "../.."),
      env: env as NodeJS.ProcessEnv,
      stdio: "pipe",
    });
  } catch (error) {
    const stderr =
      error && typeof error === "object" && "stderr" in error
        ? String((error as { stderr?: unknown }).stderr)
        : "";
    throw new Error(
      `Failed to prepare the isolated Playwright test database/seed at ${databaseUrl}. ` +
        `This is a test-setup failure, not an application bug - check that ` +
        `migrations apply cleanly and the seed script runs standalone ` +
        `(npm run db:migrate:deploy && npm run db:seed against a scratch DB).\n${stderr}`,
    );
  }

  return { tmpDir, env };
}
