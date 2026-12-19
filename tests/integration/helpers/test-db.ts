import { execSync } from "node:child_process";
import { randomUUID } from "node:crypto";
import { mkdirSync, rmSync } from "node:fs";
import path from "node:path";

const projectRoot = path.resolve(__dirname, "../../..");
const tmpDirRelative = ".vitest-tmp";

/** Creates a fresh, isolated SQLite database file for one test file to use. */
export function createTestDatabaseUrl(): string {
  mkdirSync(path.resolve(projectRoot, tmpDirRelative), { recursive: true });
  const fileName = `test-${randomUUID()}.db`;
  return `file:./${tmpDirRelative}/${fileName}`;
}

/** Applies the project's real migrations to the given database URL. */
export function applyMigrations(databaseUrl: string): void {
  execSync("npx prisma migrate deploy", {
    cwd: projectRoot,
    env: { ...process.env, DATABASE_URL: databaseUrl },
    stdio: "pipe",
  });
}

/**
 * Removes the temporary database file (and its journal, if present).
 * Best-effort: on Windows, better-sqlite3 can hold the file handle open
 * briefly after $disconnect() resolves, so a failed delete here is left
 * for the next `.vitest-tmp` cleanup rather than failing the test run.
 */
export function destroyTestDatabase(databaseUrl: string): void {
  const relativePath = databaseUrl.replace(/^file:\.?\//, "");
  const filePath = path.resolve(projectRoot, relativePath);
  try {
    rmSync(filePath, { force: true });
    rmSync(`${filePath}-journal`, { force: true });
  } catch {
    // Ignored - see comment above.
  }
}
