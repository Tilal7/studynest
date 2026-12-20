import {
  loginAttemptRepository,
  type LockoutStatus,
} from "@/server/repositories/login-attempt-repository";

export {
  MAX_FAILED_ATTEMPTS,
  LOCKOUT_DURATION_MS,
} from "@/server/repositories/login-attempt-repository";

export async function checkLockout(
  identifier: string,
  now?: Date,
): Promise<LockoutStatus> {
  return loginAttemptRepository.checkLockout(identifier, now);
}

export async function recordFailedAttempt(identifier: string, now?: Date) {
  return loginAttemptRepository.recordFailure(identifier, now);
}

export async function resetFailedAttempts(identifier: string): Promise<void> {
  return loginAttemptRepository.resetAttempts(identifier);
}

/** Formats a user-facing lockout message from a retry delay in milliseconds. */
export function formatLockoutMessage(retryAfterMs: number): string {
  const minutes = Math.max(1, Math.ceil(retryAfterMs / 60_000));
  return `Too many failed sign-in attempts. Please try again in ${minutes} minute${minutes === 1 ? "" : "s"}.`;
}
