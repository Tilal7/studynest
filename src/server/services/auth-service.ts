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
    if (result.justLocked) {
      return {
        ok: false,
        error: "LOCKED",
        message: loginAttemptService.formatLockoutMessage(
          loginAttemptService.LOCKOUT_DURATION_MS,
        ),
      };
    }
    return { ok: false, error: "INVALID" };
  }

  // Recheck immediately before issuing a session: a concurrent request
  // against the same account could have just crossed the failure
  // threshold between the lockout check above and this point. A
  // correct password must still be rejected if the account is now
  // locked - see docs/AUTH.md "Concurrency".
  const recheck = await loginAttemptService.checkLockout(identifier, now);
  if (recheck.locked) {
    return {
      ok: false,
      error: "LOCKED",
      message: loginAttemptService.formatLockoutMessage(recheck.retryAfterMs),
    };
  }

  await loginAttemptService.resetFailedAttempts(identifier);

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
