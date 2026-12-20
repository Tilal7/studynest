import bcrypt from "bcryptjs";

/**
 * bcrypt work factor for all newly-created or rehashed passwords.
 *
 * Benchmarked on the development machine (bcryptjs, a pure-JS
 * implementation — slower than native bcrypt for the same cost):
 *   cost 10 -> ~271ms/hash   cost 11 -> ~470ms/hash   cost 12 -> ~1027ms/hash
 * Cost 11 was chosen as the floor the assignment requires ("at least
 * 10") plus one step of headroom, without pushing interactive
 * login/registration latency past roughly half a second on this
 * hardware. See docs/AUTH.md for the full benchmark and reasoning.
 */
export const BCRYPT_WORK_FACTOR = 11;

/**
 * bcrypt (and therefore bcryptjs) only uses the first 72 bytes of the
 * input; anything beyond that is silently ignored by the algorithm
 * itself. We never want to silently accept a password that's secretly
 * truncated, so registration validation (src/lib/auth/schemas.ts)
 * rejects anything over this limit outright instead of hashing a
 * truncated value.
 */
export const BCRYPT_MAX_PASSWORD_BYTES = 72;

/**
 * A pre-computed hash of a password nobody will ever submit, compared
 * against for login attempts against an email with no matching user.
 * Without this, a lookup miss would return instantly while a real user
 * takes ~470ms to bcrypt-compare, letting an attacker distinguish
 * "no such account" from "wrong password" purely by response time.
 */
const DUMMY_HASH = bcrypt.hashSync(
  "no-account-will-ever-have-this-exact-password-0000",
  BCRYPT_WORK_FACTOR,
);

/** Hashes a password for storage. Always async — see docs/AUTH.md on why bcryptjs must never use the sync API on a request path. */
export async function hashPassword(password: string): Promise<string> {
  return bcrypt.hash(password, BCRYPT_WORK_FACTOR);
}

/**
 * Verifies a password against a stored hash. When `hash` is undefined
 * (no matching user), compares against DUMMY_HASH instead of
 * short-circuiting to `false`, so a nonexistent-account login takes the
 * same time as a real one.
 */
export async function verifyPassword(
  password: string,
  hash: string | undefined,
): Promise<boolean> {
  return bcrypt.compare(password, hash ?? DUMMY_HASH);
}

/** True if `hash` was produced at a lower cost than the current target — used to opportunistically upgrade old hashes after a successful login. */
export function needsRehash(hash: string): boolean {
  try {
    return bcrypt.getRounds(hash) < BCRYPT_WORK_FACTOR;
  } catch {
    return false;
  }
}
