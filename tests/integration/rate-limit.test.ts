import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { PrismaBetterSqlite3 } from "@prisma/adapter-better-sqlite3";
import { PrismaClient } from "@prisma/client";
import {
  applyMigrations,
  createTestDatabaseUrl,
  destroyTestDatabase,
} from "./helpers/test-db";

/**
 * Exercises the generic fixed-window rate limiter
 * (rate-limit-repository.ts) directly, with an injectable clock - the
 * same pattern login-attempt-repository.test-equivalent coverage
 * already uses, never a real wall-clock wait. One database per FILE,
 * not per describe block (see course-discovery.test.ts's documented
 * convention): `@/lib/prisma`'s singleton is constructed once, at
 * first import, bound to whatever DATABASE_URL is set at that moment.
 * A second describe block in the same file setting DATABASE_URL again
 * and re-importing does NOT get a fresh client - it reuses the
 * already-cached module, still bound to the FIRST describe's database.
 * If that first database has since been torn down (as an `afterAll`
 * here would do), every write in the second describe fails with
 * SQLITE_READONLY_DBMOVED. Both describes below therefore share one
 * database and one dynamic import, set up once at file scope.
 */
let dbUrl: string;
let setupClient: PrismaClient;
let rateLimitRepository: (typeof import("@/server/repositories/rate-limit-repository"))["rateLimitRepository"];
let checkRegistrationRateLimit: (typeof import("@/server/services/rate-limit-service"))["checkRegistrationRateLimit"];
let checkLoginRateLimit: (typeof import("@/server/services/rate-limit-service"))["checkLoginRateLimit"];

beforeAll(async () => {
  dbUrl = createTestDatabaseUrl();
  applyMigrations(dbUrl);
  process.env.DATABASE_URL = dbUrl;
  setupClient = new PrismaClient({ adapter: new PrismaBetterSqlite3({ url: dbUrl }) });

  ({ rateLimitRepository } =
    await import("@/server/repositories/rate-limit-repository"));
  ({ checkRegistrationRateLimit, checkLoginRateLimit } =
    await import("@/server/services/rate-limit-service"));
});

afterAll(async () => {
  await setupClient.$disconnect();
  destroyTestDatabase(dbUrl);
});

describe("rateLimitRepository.hit", () => {
  const WINDOW_MS = 60_000;
  const MAX = 3;

  it("allows requests below the threshold", async () => {
    const now = new Date("2026-01-01T00:00:00Z");
    const scope = "test:below";
    const a = await rateLimitRepository.hit(scope, "id", WINDOW_MS, MAX, now);
    const b = await rateLimitRepository.hit(scope, "id", WINDOW_MS, MAX, now);
    expect(a.allowed).toBe(true);
    expect(b.allowed).toBe(true);
  });

  it("allows exactly the Nth request and rejects the (N+1)th within the same window", async () => {
    const now = new Date("2026-01-01T00:00:00Z");
    const scope = "test:exact-threshold";
    for (let i = 0; i < MAX; i++) {
      const result = await rateLimitRepository.hit(scope, "id", WINDOW_MS, MAX, now);
      expect(result.allowed).toBe(true);
    }
    const over = await rateLimitRepository.hit(scope, "id", WINDOW_MS, MAX, now);
    expect(over.allowed).toBe(false);
    if (!over.allowed) {
      expect(over.retryAfterMs).toBeGreaterThan(0);
      expect(over.retryAfterMs).toBeLessThanOrEqual(WINDOW_MS);
    }
  });

  it("rejects further requests above the threshold within the same window", async () => {
    const now = new Date("2026-01-01T00:00:00Z");
    const scope = "test:above-threshold";
    for (let i = 0; i < MAX; i++) {
      await rateLimitRepository.hit(scope, "id", WINDOW_MS, MAX, now);
    }
    const first = await rateLimitRepository.hit(scope, "id", WINDOW_MS, MAX, now);
    const second = await rateLimitRepository.hit(
      scope,
      "id",
      WINDOW_MS,
      MAX,
      new Date(now.getTime() + 1000),
    );
    expect(first.allowed).toBe(false);
    expect(second.allowed).toBe(false);
  });

  it("resets after the window expires, without a real wait", async () => {
    const scope = "test:expired-window";
    const start = new Date("2026-01-01T00:00:00Z");
    for (let i = 0; i < MAX; i++) {
      await rateLimitRepository.hit(scope, "id", WINDOW_MS, MAX, start);
    }
    const stillBlocked = await rateLimitRepository.hit(
      scope,
      "id",
      WINDOW_MS,
      MAX,
      start,
    );
    expect(stillBlocked.allowed).toBe(false);

    const afterWindow = new Date(start.getTime() + WINDOW_MS + 1);
    const result = await rateLimitRepository.hit(
      scope,
      "id",
      WINDOW_MS,
      MAX,
      afterWindow,
    );
    expect(result.allowed).toBe(true);
  });

  it("concurrent increments against the same bucket never allow more than the configured maximum", async () => {
    const now = new Date("2026-01-01T00:00:00Z");
    const scope = "test:concurrent";
    const attempts = 10;
    const results = await Promise.all(
      Array.from({ length: attempts }, () =>
        rateLimitRepository.hit(scope, "id", WINDOW_MS, MAX, now),
      ),
    );
    const allowedCount = results.filter((r) => r.allowed).length;
    expect(allowedCount).toBe(MAX);

    const row = await setupClient.rateLimitBucket.findUnique({
      where: { scope_identifier: { scope, identifier: "id" } },
    });
    expect(row?.count).toBe(MAX);
  });

  it("different identifiers within the same scope are tracked independently", async () => {
    const now = new Date("2026-01-01T00:00:00Z");
    const scope = "test:independent-identifiers";
    for (let i = 0; i < MAX; i++) {
      await rateLimitRepository.hit(scope, "user-a@example.com", WINDOW_MS, MAX, now);
    }
    const userABlocked = await rateLimitRepository.hit(
      scope,
      "user-a@example.com",
      WINDOW_MS,
      MAX,
      now,
    );
    const userBAllowed = await rateLimitRepository.hit(
      scope,
      "user-b@example.com",
      WINDOW_MS,
      MAX,
      now,
    );
    expect(userABlocked.allowed).toBe(false);
    expect(userBAllowed.allowed).toBe(true);
  });

  it("different scopes for the same identifier are tracked independently (e.g. login vs registration)", async () => {
    const now = new Date("2026-01-01T00:00:00Z");
    for (let i = 0; i < MAX; i++) {
      await rateLimitRepository.hit("test:scope-a", "shared-id", WINDOW_MS, MAX, now);
    }
    const scopeABlocked = await rateLimitRepository.hit(
      "test:scope-a",
      "shared-id",
      WINDOW_MS,
      MAX,
      now,
    );
    const scopeBAllowed = await rateLimitRepository.hit(
      "test:scope-b",
      "shared-id",
      WINDOW_MS,
      MAX,
      now,
    );
    expect(scopeABlocked.allowed).toBe(false);
    expect(scopeBAllowed.allowed).toBe(true);
  });

  it("deleteExpiredBefore removes only buckets whose window closed before the cutoff", async () => {
    const old = new Date("2026-01-01T00:00:00Z");
    const recent = new Date("2026-01-01T01:00:00Z");
    await rateLimitRepository.hit("test:cleanup-old", "id", WINDOW_MS, MAX, old);
    await rateLimitRepository.hit("test:cleanup-recent", "id", WINDOW_MS, MAX, recent);

    await rateLimitRepository.deleteExpiredBefore(new Date("2026-01-01T00:30:00Z"));

    const oldRow = await setupClient.rateLimitBucket.findUnique({
      where: { scope_identifier: { scope: "test:cleanup-old", identifier: "id" } },
    });
    const recentRow = await setupClient.rateLimitBucket.findUnique({
      where: { scope_identifier: { scope: "test:cleanup-recent", identifier: "id" } },
    });
    expect(oldRow).toBeNull();
    expect(recentRow).not.toBeNull();
  });
});

describe("rate-limit-service", () => {
  it("registration attempts using different emails only share the global bucket, not the per-email one", async () => {
    const now = new Date("2026-02-01T00:00:00Z");
    const a = await checkRegistrationRateLimit("rate-limit-a@example.com", now);
    const b = await checkRegistrationRateLimit("rate-limit-b@example.com", now);
    expect(a.allowed).toBe(true);
    expect(b.allowed).toBe(true);
  });

  it("repeated registration attempts for the identical email are eventually blocked while the global bucket still has room", async () => {
    const now = new Date("2026-02-02T00:00:00Z");
    const email = "repeated-registration@example.com";
    const results = [];
    for (let i = 0; i < 6; i++) {
      results.push(await checkRegistrationRateLimit(email, now));
    }
    expect(results.some((r) => !r.allowed)).toBe(true);
  });

  it("login and registration scopes do not interfere with each other", async () => {
    const now = new Date("2026-02-03T00:00:00Z");
    const login = await checkLoginRateLimit(now);
    const register = await checkRegistrationRateLimit(
      "independent-scope@example.com",
      now,
    );
    expect(login.allowed).toBe(true);
    expect(register.allowed).toBe(true);
  });
});
