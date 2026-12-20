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
  let registerSchema: (typeof import("@/lib/auth/schemas"))["registerSchema"];
  let loginSchema: (typeof import("@/lib/auth/schemas"))["loginSchema"];
  let loginAttemptRepository: (typeof import("@/server/repositories/login-attempt-repository"))["loginAttemptRepository"];

  const email = "lockout.user@example.com";
  const password = "SecurePass123!";

  beforeAll(async () => {
    dbUrl = createTestDatabaseUrl();
    applyMigrations(dbUrl);
    process.env.DATABASE_URL = dbUrl;

    checkClient = new PrismaClient({ adapter: new PrismaBetterSqlite3({ url: dbUrl }) });
    ({ registerUser, authenticateUser } = await import("@/server/services/auth-service"));
    ({ registerSchema, loginSchema } = await import("@/lib/auth/schemas"));
    ({ loginAttemptRepository } =
      await import("@/server/repositories/login-attempt-repository"));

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

  it("the final-decision check never resets a lock that formed between the initial check and this point (deterministic ordering, not timing-dependent)", async () => {
    const now = new Date("2026-01-01T00:00:00Z");
    const raceEmail = "atomic-final-decision@example.com";
    await registerUser(
      registerSchema.parse({
        name: "Atomic Final Decision User",
        email: raceEmail,
        password,
        confirmPassword: password,
        role: "STUDENT",
      }),
    );

    // Drive to exactly 4 failures first.
    for (let i = 0; i < 4; i++) {
      await authenticateUser(
        loginSchema.parse({ email: raceEmail, password: "wrong" }),
        now,
      );
    }

    // Deterministically reproduce the exact interleaving a correct-
    // password request's final decision must survive: a concurrent
    // sibling request's 5th failure commits and locks the account
    // *between* that request's own initial lockout check and its final
    // confirm-and-reset step. Driving the repository directly (rather
    // than racing two authenticateUser() calls with Promise.all, whose
    // relative scheduling is not guaranteed) makes this reproducible
    // every run instead of depending on microtask timing luck.
    const lockResult = await loginAttemptRepository.recordFailure(raceEmail, now);
    expect(lockResult.outcome).toBe("JUST_LOCKED");

    // The correct-password request's final decision, landing right
    // after that lock formed, must see it and must NOT reset it.
    const finalDecision = await loginAttemptRepository.confirmNotLockedAndReset(
      raceEmail,
      now,
    );
    expect(finalDecision.locked).toBe(true);

    const row = await checkClient.loginAttempt.findUniqueOrThrow({
      where: { identifier: raceEmail },
    });
    expect(row.lockedUntil).not.toBeNull();
    expect(row.failedAttempts).toBeGreaterThanOrEqual(5);

    // And end-to-end: authenticateUser with the correct password, run
    // now, must still be rejected as locked, not silently succeed.
    const attempt = await authenticateUser(
      loginSchema.parse({ email: raceEmail, password }),
      now,
    );
    expect(attempt.ok).toBe(false);
    if (!attempt.ok) expect(attempt.error).toBe("LOCKED");
  });

  it("a failed attempt against an already-locked account does not extend the lockout window (controlled, differing timestamps)", async () => {
    const extendEmail = "no-extend-lockout@example.com";
    const lockTime = new Date("2026-01-01T00:00:00Z");

    for (let i = 0; i < 4; i++) {
      await loginAttemptRepository.recordFailure(extendEmail, lockTime);
    }
    const fifth = await loginAttemptRepository.recordFailure(extendEmail, lockTime);
    expect(fifth.outcome).toBe("JUST_LOCKED");
    if (fifth.outcome !== "JUST_LOCKED") throw new Error("unreachable");
    const originalLockedUntil = fifth.lockedUntil.getTime();

    // More failures arrive later - as if from other concurrent requests
    // that had already read "not locked yet" before the 5th write
    // committed - each stamped with its own later, distinct `now`.
    const laterTimestamps = [
      new Date(lockTime.getTime() + 60_000),
      new Date(lockTime.getTime() + 5 * 60_000),
      new Date(lockTime.getTime() + 10 * 60_000),
    ];
    for (const ts of laterTimestamps) {
      const result = await loginAttemptRepository.recordFailure(extendEmail, ts);
      expect(result.outcome).toBe("ALREADY_LOCKED");
    }

    const row = await checkClient.loginAttempt.findUniqueOrThrow({
      where: { identifier: extendEmail },
    });
    expect(row.lockedUntil).not.toBeNull();
    expect(row.lockedUntil!.getTime()).toBe(originalLockedUntil);

    // Unlocks at exactly the ORIGINAL 15-minute mark, not 15 minutes
    // after the last of the later extra attempts.
    const justAfterOriginalExpiry = new Date(originalLockedUntil + 1000);
    const afterOriginalExpiry = await authenticateUser(
      loginSchema.parse({ email: extendEmail, password: "wrong" }),
      justAfterOriginalExpiry,
    );
    // Still the wrong password, but no longer locked - INVALID, not
    // LOCKED, proves the account unlocked on schedule.
    expect(afterOriginalExpiry.ok).toBe(false);
    if (!afterOriginalExpiry.ok) expect(afterOriginalExpiry.error).toBe("INVALID");
  });
});
