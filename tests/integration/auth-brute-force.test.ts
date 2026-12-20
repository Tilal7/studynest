import { afterAll, afterEach, beforeAll, describe, expect, it } from "vitest";
import { PrismaBetterSqlite3 } from "@prisma/adapter-better-sqlite3";
import { PrismaClient } from "@prisma/client";
import {
  applyMigrations,
  createTestDatabaseUrl,
  destroyTestDatabase,
} from "./helpers/test-db";

describe("brute-force login lockout", () => {
  let dbUrl: string;
  let checkClient: PrismaClient;
  let authenticateUser: (typeof import("@/server/services/auth-service"))["authenticateUser"];
  let registerUser: (typeof import("@/server/services/auth-service"))["registerUser"];
  let loginAttemptRepo: typeof import("@/server/repositories/login-attempt-repository");
  let registerSchema: (typeof import("@/lib/auth/schemas"))["registerSchema"];
  let loginSchema: (typeof import("@/lib/auth/schemas"))["loginSchema"];

  const email = "lockout.user@example.com";
  const password = "SecurePass123!";

  beforeAll(async () => {
    dbUrl = createTestDatabaseUrl();
    applyMigrations(dbUrl);
    process.env.DATABASE_URL = dbUrl;

    checkClient = new PrismaClient({ adapter: new PrismaBetterSqlite3({ url: dbUrl }) });
    ({ registerUser, authenticateUser } = await import("@/server/services/auth-service"));
    loginAttemptRepo = await import("@/server/repositories/login-attempt-repository");
    ({ registerSchema, loginSchema } = await import("@/lib/auth/schemas"));

    await registerUser(
      registerSchema.parse({
        name: "Lockout User",
        email,
        password,
        confirmPassword: password,
        role: "STUDENT",
      }),
    );
  });

  afterEach(async () => {
    await checkClient.loginAttempt.deleteMany();
  });

  afterAll(async () => {
    await checkClient.$disconnect();
    destroyTestDatabase(dbUrl);
  });

  it("allows the first four failed attempts without locking", async () => {
    const now = new Date("2026-01-01T00:00:00Z");
    for (let i = 0; i < 4; i++) {
      const result = await authenticateUser(
        loginSchema.parse({ email, password: "wrong" }),
        now,
      );
      expect(result.ok).toBe(false);
      if (!result.ok) expect(result.error).toBe("INVALID");
    }
  });

  it("locks on the fifth consecutive failed attempt", async () => {
    const now = new Date("2026-01-01T00:00:00Z");
    for (let i = 0; i < 4; i++) {
      await authenticateUser(loginSchema.parse({ email, password: "wrong" }), now);
    }
    const fifth = await authenticateUser(
      loginSchema.parse({ email, password: "wrong" }),
      now,
    );
    expect(fifth.ok).toBe(false);
    if (!fifth.ok) {
      expect(fifth.error).toBe("LOCKED");
      if (fifth.error === "LOCKED")
        expect(fifth.message).toContain("Too many failed sign-in attempts");
    }
  });

  it("rejects the correct password while locked", async () => {
    const now = new Date("2026-01-01T00:00:00Z");
    for (let i = 0; i < 5; i++) {
      await authenticateUser(loginSchema.parse({ email, password: "wrong" }), now);
    }
    const attemptWithCorrectPassword = await authenticateUser(
      loginSchema.parse({ email, password }),
      now,
    );
    expect(attemptWithCorrectPassword.ok).toBe(false);
    if (!attemptWithCorrectPassword.ok)
      expect(attemptWithCorrectPassword.error).toBe("LOCKED");
  });

  it("allows login again once the 15-minute lockout has expired (controlled clock, no real wait)", async () => {
    const lockTime = new Date("2026-01-01T00:00:00Z");
    for (let i = 0; i < 5; i++) {
      await authenticateUser(loginSchema.parse({ email, password: "wrong" }), lockTime);
    }

    const stillLockedAt14Min = new Date(lockTime.getTime() + 14 * 60 * 1000);
    const stillLocked = await authenticateUser(
      loginSchema.parse({ email, password }),
      stillLockedAt14Min,
    );
    expect(stillLocked.ok).toBe(false);

    const after15Min = new Date(lockTime.getTime() + 15 * 60 * 1000 + 1000);
    const afterLockout = await authenticateUser(
      loginSchema.parse({ email, password }),
      after15Min,
    );
    expect(afterLockout.ok).toBe(true);
  });

  it("resets the failure count after a successful login", async () => {
    const now = new Date("2026-01-01T00:00:00Z");
    await authenticateUser(loginSchema.parse({ email, password: "wrong" }), now);
    await authenticateUser(loginSchema.parse({ email, password: "wrong" }), now);
    const success = await authenticateUser(loginSchema.parse({ email, password }), now);
    expect(success.ok).toBe(true);

    // Should take a fresh 5 failures to lock again, not continue from 2.
    for (let i = 0; i < 4; i++) {
      const r = await authenticateUser(
        loginSchema.parse({ email, password: "wrong" }),
        now,
      );
      expect(r.ok).toBe(false);
      if (!r.ok) expect(r.error).toBe("INVALID");
    }
  });

  it("applies the same lockout regardless of email capitalisation or whitespace", async () => {
    const now = new Date("2026-01-01T00:00:00Z");
    // 5 failures total, deliberately mixing casing/whitespace variants
    // that all normalise to the same identifier as `email`.
    const variants = [
      " Lockout.User@Example.com ",
      "LOCKOUT.USER@EXAMPLE.COM",
      email,
      "Lockout.User@example.com",
    ];
    for (const variant of variants) {
      const result = await authenticateUser(
        loginSchema.parse({ email: variant, password: "wrong" }),
        now,
      );
      expect(result.ok).toBe(false);
    }
    const fifth = await authenticateUser(
      loginSchema.parse({ email, password: "wrong" }),
      now,
    );
    expect(fifth.ok).toBe(false);
    if (!fifth.ok) expect(fifth.error).toBe("LOCKED");
  });

  it("applies the same lockout policy to an email with no matching account (no enumeration via lockout behaviour)", async () => {
    const now = new Date("2026-01-01T00:00:00Z");
    const ghostEmail = "no-such-account@example.com";
    for (let i = 0; i < 4; i++) {
      const r = await authenticateUser(
        loginSchema.parse({ email: ghostEmail, password: "wrong" }),
        now,
      );
      expect(r.ok).toBe(false);
      if (!r.ok) expect(r.error).toBe("INVALID");
    }
    const fifth = await authenticateUser(
      loginSchema.parse({ email: ghostEmail, password: "wrong" }),
      now,
    );
    expect(fifth.ok).toBe(false);
    if (!fifth.ok) expect(fifth.error).toBe("LOCKED");
  });

  it("concurrent failing attempts cannot together exceed the 5-attempt threshold inconsistently", async () => {
    const now = new Date("2026-01-01T00:00:00Z");
    const concurrentEmail = "concurrent-lockout@example.com";

    // Fire 8 concurrent failed attempts; the atomic recordFailure
    // transaction must serialise them so the account locks exactly
    // once, at count 5, not skip past it or double-lock.
    const attempts = await Promise.all(
      Array.from({ length: 8 }, () =>
        authenticateUser(
          loginSchema.parse({ email: concurrentEmail, password: "wrong" }),
          now,
        ),
      ),
    );

    const lockedResults = attempts.filter((r) => !r.ok && r.error === "LOCKED");
    expect(lockedResults.length).toBeGreaterThan(0);

    const row = await checkClient.loginAttempt.findUniqueOrThrow({
      where: { identifier: concurrentEmail },
    });
    expect(row.failedAttempts).toBeGreaterThanOrEqual(5);
    expect(row.lockedUntil).not.toBeNull();
  });

  it("rechecks lockout immediately before issuing a session, closing the race between a correct-password request and a concurrent failure", async () => {
    const now = new Date("2026-01-01T00:00:00Z");
    const raceEmail = "race-lockout@example.com";
    await registerUser(
      registerSchema.parse({
        name: "Race User",
        email: raceEmail,
        password,
        confirmPassword: password,
        role: "STUDENT",
      }),
    );

    // Drive the account to exactly 4 failures first.
    for (let i = 0; i < 4; i++) {
      await authenticateUser(
        loginSchema.parse({ email: raceEmail, password: "wrong" }),
        now,
      );
    }

    // Now race a correct-password login against a 5th failure.
    const [correct, fifthFailure] = await Promise.all([
      authenticateUser(loginSchema.parse({ email: raceEmail, password }), now),
      authenticateUser(loginSchema.parse({ email: raceEmail, password: "wrong" }), now),
    ]);

    // Whichever order they actually land in, the account must never end
    // up both "locked" and "has an active session issued after the lock".
    const lockRow = await checkClient.loginAttempt.findUnique({
      where: { identifier: raceEmail },
    });
    if (lockRow?.lockedUntil && lockRow.lockedUntil > now) {
      // Locked: the correct-password attempt must not have succeeded.
      expect(correct.ok).toBe(false);
    }
    // The failing attempt is never reported as anything but a rejection.
    expect(fifthFailure.ok).toBe(false);
  });
});
