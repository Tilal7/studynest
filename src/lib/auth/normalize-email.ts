/**
 * The single, shared email-normalisation function. Registration, login,
 * user lookup, login-attempt tracking, and the seed script all import
 * this rather than reimplementing trim/lowercase independently — three
 * slightly different implementations is exactly how a lockout or
 * duplicate-account check silently stops matching (see docs/AUTH.md).
 */
export function normalizeEmail(email: string): string {
  return email.trim().toLowerCase();
}
