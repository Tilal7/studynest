import "dotenv/config";

// Session-token hashing (src/lib/auth/session-token.ts) requires
// AUTH_SECRET. Local dev picks it up from .env via the import above;
// CI sets a dedicated test-only value as a workflow env var, but this
// fallback keeps `npm test` runnable even without either.
process.env.AUTH_SECRET ??= "test-only-auth-secret-do-not-use-in-production";
