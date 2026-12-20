import { sessionRepository } from "@/server/repositories/session-repository";
import { generateSessionToken, hashSessionToken } from "@/lib/auth/session-token";
import { SESSION_DURATION_MS } from "@/lib/auth/cookies";
import type { SafeUser } from "@/types/user";

/** Creates a brand-new session for `userId` and returns the raw token (never stored server-side). */
export async function createSession(
  userId: string,
): Promise<{ token: string; expiresAt: Date }> {
  const token = generateSessionToken();
  const tokenHash = hashSessionToken(token);
  const expiresAt = new Date(Date.now() + SESSION_DURATION_MS);

  await sessionRepository.create({ tokenHash, userId, expiresAt });
  // Best-effort, cheap (indexed) cleanup of old expired sessions. Never
  // touches active ones - see sessionRepository.deleteExpired.
  await sessionRepository.deleteExpired();

  return { token, expiresAt };
}

/** Validates a raw session token. Returns the session's user (safe DTO, never passwordHash) or null for any invalid/expired/unknown token. */
export async function validateSession(token: string | null): Promise<SafeUser | null> {
  if (!token) return null;

  const tokenHash = hashSessionToken(token);
  const session = await sessionRepository.findByTokenHash(tokenHash);
  if (!session) return null;

  if (session.expiresAt <= new Date()) {
    await sessionRepository.deleteByTokenHash(tokenHash);
    return null;
  }

  return session.user;
}

/** Deletes the server-side session record for a token. Idempotent - invalidating an already-gone session is not an error. */
export async function invalidateSession(token: string | null): Promise<void> {
  if (!token) return;
  await sessionRepository.deleteByTokenHash(hashSessionToken(token));
}
