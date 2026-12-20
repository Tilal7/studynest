import { prisma } from "@/lib/prisma";

export const MAX_FAILED_ATTEMPTS = 5;
export const LOCKOUT_DURATION_MS = 15 * 60 * 1000;

export type LockoutStatus = { locked: false } | { locked: true; retryAfterMs: number };

export type RecordFailureResult =
  | { outcome: "RECORDED"; failedAttempts: number }
  | { outcome: "JUST_LOCKED"; failedAttempts: number; lockedUntil: Date }
  | { outcome: "ALREADY_LOCKED"; lockedUntil: Date };

/**
 * Database-backed login throttling, keyed by normalised email.
 * `now` is an explicit, injectable parameter throughout (not an
 * internal `new Date()` call) so tests can exercise the 15-minute
 * expiry with a controlled clock instead of a real delay.
 */
export const loginAttemptRepository = {
  async checkLockout(identifier: string, now: Date = new Date()): Promise<LockoutStatus> {
    const row = await prisma.loginAttempt.findUnique({ where: { identifier } });
    if (!row || !row.lockedUntil || row.lockedUntil <= now) {
      return { locked: false };
    }
    return { locked: true, retryAfterMs: row.lockedUntil.getTime() - now.getTime() };
  },

  /**
   * Atomically records one failed attempt and locks the account if
   * this is the Nth consecutive failure. Wrapped in a short Prisma
   * transaction — read, decide, write, nothing else — specifically so
   * two concurrent failed attempts against the same identifier can't
   * both read a stale "4 failures" count and both write "5" instead of
   * one correctly reaching 5 and the other 6.
   *
   * If the account is *already* locked at the time this failure is
   * processed (e.g. a concurrent sibling request crossed the threshold
   * a moment earlier), the existing `lockedUntil` is left untouched and
   * reported back as-is — a failed attempt against a locked account
   * must never push its expiry further out, or an attacker (or a
   * confused legitimate user) could keep an account locked indefinitely
   * just by continuing to submit wrong passwords.
   */
  async recordFailure(
    identifier: string,
    now: Date = new Date(),
  ): Promise<RecordFailureResult> {
    return prisma.$transaction(async (tx) => {
      const row = await tx.loginAttempt.findUnique({ where: { identifier } });

      if (row?.lockedUntil && row.lockedUntil > now) {
        return { outcome: "ALREADY_LOCKED", lockedUntil: row.lockedUntil };
      }

      const lockExpired = !!row?.lockedUntil && row.lockedUntil <= now;
      const baseCount = !row || lockExpired ? 0 : row.failedAttempts;
      const nextCount = baseCount + 1;
      const shouldLock = nextCount >= MAX_FAILED_ATTEMPTS;
      const lockedUntil = shouldLock
        ? new Date(now.getTime() + LOCKOUT_DURATION_MS)
        : null;

      await tx.loginAttempt.upsert({
        where: { identifier },
        create: { identifier, failedAttempts: nextCount, lockedUntil },
        update: { failedAttempts: nextCount, lockedUntil },
      });

      return shouldLock
        ? { outcome: "JUST_LOCKED", failedAttempts: nextCount, lockedUntil: lockedUntil! }
        : { outcome: "RECORDED", failedAttempts: nextCount };
    });
  },

  /**
   * Atomically checks whether `identifier` is locked and, only if it is
   * not, resets its failure count to zero — in one transaction, not two
   * separate calls. A plain `checkLockout()` followed later by a
   * separate `resetAttempts()` would leave a gap: a concurrent failed
   * attempt that locks the account in between those two calls would
   * have its brand-new lock silently erased by the reset. Combining
   * both steps into a single read-decide-write transaction closes that
   * gap — see `authenticateUser`'s final-decision recheck in
   * auth-service.ts and docs/AUTH.md "Concurrency".
   */
  async confirmNotLockedAndReset(
    identifier: string,
    now: Date = new Date(),
  ): Promise<LockoutStatus> {
    return prisma.$transaction(async (tx) => {
      const row = await tx.loginAttempt.findUnique({ where: { identifier } });
      if (row?.lockedUntil && row.lockedUntil > now) {
        return { locked: true, retryAfterMs: row.lockedUntil.getTime() - now.getTime() };
      }
      if (row) {
        await tx.loginAttempt.deleteMany({ where: { identifier } });
      }
      return { locked: false };
    });
  },

  async resetAttempts(identifier: string): Promise<void> {
    await prisma.loginAttempt.deleteMany({ where: { identifier } });
  },
};
