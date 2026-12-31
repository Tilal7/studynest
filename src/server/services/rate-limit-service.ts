import {
  rateLimitRepository,
  type RateLimitResult,
} from "@/server/repositories/rate-limit-repository";

export type { RateLimitResult };

/**
 * Day 7 abuse-protection scopes, distinct from `LoginAttempt`'s existing
 * per-account lockout (login-attempt-service.ts), which this does not
 * replace or weaken.
 *
 * This application has no documented, verified trusted reverse proxy in
 * front of it (see docs/SECURITY.md "Login and registration rate
 * limiting") - `X-Forwarded-For`/`X-Real-IP` are attacker-controllable
 * for any client that talks to this server directly, exactly like the
 * existing CSRF origin check already treats them (src/lib/api/mutation-
 * request.ts). Rather than trust a spoofable header, every scope below
 * is either a single bounded GLOBAL bucket (shared across every
 * unauthenticated request on that action) or scoped to a normalised
 * email address the requester themselves supplied - never a claimed
 * client IP. This is a deliberate, documented trade-off: a GLOBAL
 * bucket can be exhausted by one abusive source and briefly affect
 * other genuine users of the same action, which a true per-client
 * limiter would not. For this application's actual scale (a local
 * evaluation project, not a public high-traffic service) that trade-off
 * is judged acceptable; a real deployment behind a specific, trusted
 * proxy could extend this with an explicit opt-in trusted-header
 * configuration, which is not implemented here.
 */
export const RATE_LIMIT_SCOPES = {
  REGISTER_GLOBAL: "register:global",
  REGISTER_EMAIL: "register:email",
  LOGIN_GLOBAL: "login:global",
} as const;

// A single fixed identifier for every global bucket - there is exactly
// one bucket per scope regardless of who is asking.
const GLOBAL_IDENTIFIER = "*";

// Registration: bcrypt hashing (see src/lib/auth/password.ts) makes each
// successful attempt already somewhat expensive, but this check runs
// BEFORE that work, not after. 100 registrations per 5-minute window
// globally comfortably covers this project's own Playwright suite.
//
// An earlier, lower value (30) was sized by counting literal "Create
// account" button-click call sites in tests/e2e/*.spec.ts directly,
// which undercounted real traffic: several tests route registration
// through shared helpers (registerAndExpectDashboard,
// createFreeTwoLessonCourse) that this simple grep missed, and the real
// count - every actual registerInstructor/registerStudent/
// registerAndExpectDashboard call site across the whole suite - is
// closer to 37. That real volume, run through CI's 4 parallel workers
// (so multiple spec files' registrations land within the same few
// minutes rather than spread evenly) plus its 2 automatic retries on
// any failure (which both re-run a test's registration AND, once the
// bucket is exhausted, keep failing and retrying for as long as the
// window stays blocked), produced 9 genuine CI test failures at this
// threshold - caught by actually running the real CI pipeline, not
// assumed safe from a static count. 100 leaves comfortable headroom
// over the measured real volume even under worst-case retry
// amplification, while remaining a small, bounded number relative to
// genuine sustained abuse traffic.
const REGISTER_GLOBAL_MAX = 100;
const REGISTER_GLOBAL_WINDOW_MS = 5 * 60 * 1000;
const REGISTER_EMAIL_MAX = 5;
const REGISTER_EMAIL_WINDOW_MS = 10 * 60 * 1000;

// Login: deliberately much more generous than the 5-attempt
// per-account LoginAttempt lockout, which is the real, precise defence
// against credential stuffing on one account. This global bucket is a
// coarse backstop against a flood of login attempts spread across many
// different (or nonexistent) accounts, which the per-account lockout
// alone would not catch since each individual account might only see
// one or two failures. 60 requests per 5 minutes is far above normal
// human traffic (including this project's own e2e suite, which submits
// around a dozen real logins across its full run) but well below what
// would be needed to meaningfully brute-force even a single password.
const LOGIN_GLOBAL_MAX = 60;
const LOGIN_GLOBAL_WINDOW_MS = 5 * 60 * 1000;

export async function checkRegistrationRateLimit(
  normalizedEmail: string,
  now: Date = new Date(),
): Promise<RateLimitResult> {
  const global = await rateLimitRepository.hit(
    RATE_LIMIT_SCOPES.REGISTER_GLOBAL,
    GLOBAL_IDENTIFIER,
    REGISTER_GLOBAL_WINDOW_MS,
    REGISTER_GLOBAL_MAX,
    now,
  );
  if (!global.allowed) return global;

  return rateLimitRepository.hit(
    RATE_LIMIT_SCOPES.REGISTER_EMAIL,
    normalizedEmail,
    REGISTER_EMAIL_WINDOW_MS,
    REGISTER_EMAIL_MAX,
    now,
  );
}

export async function checkLoginRateLimit(
  now: Date = new Date(),
): Promise<RateLimitResult> {
  return rateLimitRepository.hit(
    RATE_LIMIT_SCOPES.LOGIN_GLOBAL,
    GLOBAL_IDENTIFIER,
    LOGIN_GLOBAL_WINDOW_MS,
    LOGIN_GLOBAL_MAX,
    now,
  );
}

/** Formats a rate-limit rejection into a user-facing message. Mirrors `formatLockoutMessage` (login-attempt-service.ts) in tone. */
export function formatRateLimitMessage(retryAfterMs: number): string {
  const seconds = Math.max(1, Math.ceil(retryAfterMs / 1000));
  if (seconds < 60) {
    return `Too many attempts. Please try again in ${seconds} second${seconds === 1 ? "" : "s"}.`;
  }
  const minutes = Math.ceil(seconds / 60);
  return `Too many attempts. Please try again in ${minutes} minute${minutes === 1 ? "" : "s"}.`;
}

/**
 * Opportunistic bounded-retention cleanup - called from the same action
 * boundaries that use this limiter (a small, fixed extra chance per
 * request, not a scheduled job) rather than letting rate_limit_buckets
 * grow without bound. Removes buckets whose window closed over an hour
 * ago; never touches a bucket still within its active window.
 */
export async function cleanupExpiredRateLimitBuckets(
  now: Date = new Date(),
): Promise<void> {
  await rateLimitRepository.deleteExpiredBefore(new Date(now.getTime() - 60 * 60 * 1000));
}
