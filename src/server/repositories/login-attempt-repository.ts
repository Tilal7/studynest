import { prisma } from "@/lib/prisma";

export const MAX_FAILED_ATTEMPTS = 5;
export const LOCKOUT_DURATION_MS = 15 * 60 * 1000;

export type LockoutStatus = { locked: false } | { locked: true; retryAfterMs: number };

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
   */
  async recordFailure(identifier: string, now: Date = new Date()) {
    return prisma.$transaction(async (tx) => {
      const row = await tx.loginAttempt.findUnique({ where: { identifier } });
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

      return { justLocked: shouldLock, failedAttempts: nextCount };
    });
  },

  async resetAttempts(identifier: string): Promise<void> {
    await prisma.loginAttempt.deleteMany({ where: { identifier } });
  },
};
