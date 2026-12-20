import { Prisma } from "@prisma/client";
import { userRepository } from "@/server/repositories/user-repository";
import { hashPassword, verifyPassword, needsRehash } from "@/lib/auth/password";
import * as loginAttemptService from "./login-attempt-service";
import { createSession } from "./session-service";
import type { SafeUser } from "@/types/user";
import type { RegisterInput, LoginInput } from "@/lib/auth/schemas";

export type RegisterResult =
  { ok: true; user: SafeUser } | { ok: false; error: "EMAIL_TAKEN" };

export type LoginResult =
  | { ok: true; token: string; user: SafeUser }
  | { ok: false; error: "INVALID" }
  | { ok: false; error: "LOCKED"; message: string };

/**
 * Creates a new STUDENT or INSTRUCTOR account. `input.role` has already
 * been constrained to those two values by registerSchema — this
 * function has no code path that could create an ADMIN account, by
 * construction, not by a runtime check.
 */
export async function registerUser(input: RegisterInput): Promise<RegisterResult> {
  const passwordHash = await hashPassword(input.password);

  try {
    const user = await userRepository.create({
      name: input.name,
      email: input.email,
      passwordHash,
      role: input.role,
    });
    return { ok: true, user };
  } catch (error) {
    // The application-level findByEmail check a caller might run first
    // is inherently racy (two requests can both pass it before either
    // writes) - the database's unique constraint on email is the real,
    // final guard, and P2002 is how Prisma reports it was tripped.
    if (error instanceof Prisma.PrismaClientKnownRequestError && error.code === "P2002") {
      return { ok: false, error: "EMAIL_TAKEN" };
    }
    throw error;
  }
}

/**
 * Verifies credentials, enforces brute-force lockout, and issues a
 * session on success. `input.email` is already normalised by
 * loginSchema before this runs.
 */
export async function authenticateUser(
  input: LoginInput,
  now: Date = new Date(),
): Promise<LoginResult> {
  const identifier = input.email;

  const lockout = await loginAttemptService.checkLockout(identifier, now);
  if (lockout.locked) {
    return {
      ok: false,
      error: "LOCKED",
      message: loginAttemptService.formatLockoutMessage(lockout.retryAfterMs),
    };
  }

  const user = await userRepository.findByEmailWithPasswordHash(identifier);
  // Compares against a dummy hash when `user` is undefined so a lookup
  // miss takes the same time as a real credential check - see
  // src/lib/auth/password.ts.
  const passwordValid = await verifyPassword(input.password, user?.passwordHash);

  if (!user || !passwordValid) {
    const result = await loginAttemptService.recordFailedAttempt(identifier, now);
    if (result.outcome === "JUST_LOCKED" || result.outcome === "ALREADY_LOCKED") {
      // ALREADY_LOCKED means a concurrent sibling request locked the
      // account a moment before this one's failure was recorded - the
      // honest response here is still "locked," using the lock's real
      // (unextended) expiry, not this request's own `now`.
      const retryAfterMs = result.lockedUntil.getTime() - now.getTime();
      return {
        ok: false,
        error: "LOCKED",
        message: loginAttemptService.formatLockoutMessage(retryAfterMs),
      };
    }
    return { ok: false, error: "INVALID" };
  }

  // Final decision, atomic: check lockout and reset the failure count in
  // the same transaction. A correct password must still be rejected if
  // the account became locked in the gap between the initial check above
  // and this point - and the check and the reset must happen together,
  // or a concurrent failure that locks the account between a separate
  // check and a separate reset would have its lock erased by the reset.
  // See docs/AUTH.md "Concurrency".
  const recheck = await loginAttemptService.confirmNotLockedAndReset(identifier, now);
  if (recheck.locked) {
    return {
      ok: false,
      error: "LOCKED",
      message: loginAttemptService.formatLockoutMessage(recheck.retryAfterMs),
    };
  }

  if (needsRehash(user.passwordHash)) {
    const upgraded = await hashPassword(input.password);
    await userRepository.updatePasswordHash(user.id, upgraded);
  }

  const session = await createSession(user.id);
  const safeUser: SafeUser = {
    id: user.id,
    name: user.name,
    email: user.email,
    role: user.role,
  };
  return { ok: true, token: session.token, user: safeUser };
}
