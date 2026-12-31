import { prisma } from "@/lib/prisma";

export type RateLimitResult =
  { allowed: true } | { allowed: false; retryAfterMs: number };

/**
 * Generic, database-backed fixed-window rate limiter - independent of
 * `LoginAttempt`'s per-account lockout (`login-attempt-repository.ts`),
 * which this does not replace. One row per `(scope, identifier)`; the
 * window resets whenever `now` has moved past `windowStart + windowMs`,
 * the same fixed-window approach the existing lockout logic uses.
 *
 * `hit` is the only write path: it atomically reads the current bucket,
 * decides whether this request is within the limit, and - if so -
 * increments the count, all inside one transaction. Two concurrent
 * requests against the same `(scope, identifier)` therefore can't both
 * read "4 of 5 used" and both proceed as the 5th; SQLite's single-writer
 * transaction serializes them, so whichever commits second sees the
 * first's already-applied increment.
 */
export const rateLimitRepository = {
  async hit(
    scope: string,
    identifier: string,
    windowMs: number,
    maxCount: number,
    now: Date = new Date(),
  ): Promise<RateLimitResult> {
    return prisma.$transaction(async (tx) => {
      const row = await tx.rateLimitBucket.findUnique({
        where: { scope_identifier: { scope, identifier } },
      });

      const windowExpired = !row || now.getTime() - row.windowStart.getTime() >= windowMs;

      if (windowExpired) {
        await tx.rateLimitBucket.upsert({
          where: { scope_identifier: { scope, identifier } },
          create: { scope, identifier, windowStart: now, count: 1 },
          update: { windowStart: now, count: 1 },
        });
        return { allowed: true };
      }

      if (row.count >= maxCount) {
        const retryAfterMs = row.windowStart.getTime() + windowMs - now.getTime();
        return { allowed: false, retryAfterMs: Math.max(0, retryAfterMs) };
      }

      await tx.rateLimitBucket.update({
        where: { scope_identifier: { scope, identifier } },
        data: { count: { increment: 1 } },
      });
      return { allowed: true };
    });
  },

  /**
   * Opportunistic cleanup of buckets whose window closed well in the
   * past - bounded retention without a dedicated background job. Called
   * occasionally (not on every request) from the scopes that use this
   * limiter; safe to call concurrently, and safe to skip a call
   * entirely (a few stale rows are harmless, never a correctness issue).
   */
  async deleteExpiredBefore(cutoff: Date): Promise<void> {
    await prisma.rateLimitBucket.deleteMany({
      where: { windowStart: { lt: cutoff } },
    });
  },
};
