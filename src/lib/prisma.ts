import { PrismaBetterSqlite3 } from "@prisma/adapter-better-sqlite3";
import { PrismaClient } from "@prisma/client";

declare global {
  var __prisma: PrismaClient | undefined;
}

function createClient() {
  const url = process.env.DATABASE_URL;
  if (!url) {
    throw new Error("DATABASE_URL is not set. Copy .env.example to .env first.");
  }

  // `timeout` is better-sqlite3's busy-timeout (ms): how long a write
  // waits for a competing transaction to finish before throwing
  // SQLITE_BUSY, instead of failing immediately. Login-attempt tracking
  // (src/server/services/login-attempt-service.ts) relies on this so
  // concurrent login requests queue rather than error under load.
  const adapter = new PrismaBetterSqlite3({ url, timeout: 5000 });
  return new PrismaClient({ adapter });
}

// Reuse a single client across hot reloads in development so we don't
// exhaust SQLite file handles every time Next.js recompiles a module.
export const prisma = globalThis.__prisma ?? createClient();

if (process.env.NODE_ENV !== "production") {
  globalThis.__prisma = prisma;
}
