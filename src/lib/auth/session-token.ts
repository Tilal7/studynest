import { randomBytes, createHmac, timingSafeEqual } from "node:crypto";

/**
 * Session tokens are 256 bits of CSPRNG output — far beyond any
 * brute-force budget regardless of how the stored digest is computed.
 * We key the digest with AUTH_SECRET (HMAC-SHA256) rather than using
 * plain SHA-256 mainly so AUTH_SECRET has a genuine, load-bearing
 * purpose in this architecture (and so rotating it invalidates every
 * existing session) — not because it meaningfully raises resistance to
 * brute force over an unkeyed hash, which a 256-bit random token
 * doesn't need. See docs/AUTH.md.
 */
function getAuthSecret(): string {
  const secret = process.env.AUTH_SECRET;
  if (!secret) {
    throw new Error("AUTH_SECRET is not set. Copy .env.example to .env first.");
  }
  return secret;
}

/** Generates a new opaque session token. Only ever sent to the client via an HttpOnly cookie — never stored server-side in raw form. */
export function generateSessionToken(): string {
  return randomBytes(32).toString("base64url");
}

/** Computes the keyed digest stored in the database for a given raw token. */
export function hashSessionToken(token: string): string {
  return createHmac("sha256", getAuthSecret()).update(token).digest("hex");
}

/** Constant-time comparison of two token digests, defence in depth beyond the DB's own index equality lookup. */
export function digestsEqual(a: string, b: string): boolean {
  const bufA = Buffer.from(a, "hex");
  const bufB = Buffer.from(b, "hex");
  if (bufA.length !== bufB.length) return false;
  return timingSafeEqual(bufA, bufB);
}
