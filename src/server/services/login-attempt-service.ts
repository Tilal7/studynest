import {
  loginAttemptRepository,
  type LockoutStatus,
  type RecordFailureResult,
} from "@/server/repositories/login-attempt-repository";

export {
  MAX_FAILED_ATTEMPTS,
  LOCKOUT_DURATION_MS,
} from "@/server/repositories/login-attempt-repository";
export type { RecordFailureResult };

export async function checkLockout(
  identifier: string,
  now?: Date,
): Promise<LockoutStatus> {
  return loginAttemptRepository.checkLockout(identifier, now);
}

export async function recordFailedAttempt(
  identifier: string,
  now?: Date,
): Promise<RecordFailureResult> {
  return loginAttemptRepository.recordFailure(identifier, now);
}

/**
 * Atomic "is this account still clear to log in, and if so reset its
 * failure count" check used as the final decision immediately before a
 * session is issued. See `loginAttemptRepository.confirmNotLockedAndReset`.
 */
export async function confirmNotLockedAndReset(
  identifier: string,
  now?: Date,
): Promise<LockoutStatus> {
  return loginAttemptRepository.confirmNotLockedAndReset(identifier, now);
}

/** Formats a user-facing lockout message from a retry delay in milliseconds. */
export function formatLockoutMessage(retryAfterMs: number): string {
  const minutes = Math.max(1, Math.ceil(retryAfterMs / 60_000));
  return `Too many failed sign-in attempts. Please try again in ${minutes} minute${minutes === 1 ? "" : "s"}.`;
}
