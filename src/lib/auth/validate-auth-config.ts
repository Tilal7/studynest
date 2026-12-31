// Day 7 hardening: the pre-existing AUTH_SECRET check only rejected a
// MISSING value - a developer who ran `cp .env.example .env` and forgot
// `npm run generate-secret` would silently keep using the public
// placeholder committed to this repository, with every session's HMAC
// digest keyed by a value anyone who has ever cloned this project knows.
// This also validates APP_URL, since cookie Secure-ness
// (src/lib/auth/cookies.ts) is derived from it.

const KNOWN_PLACEHOLDER_SECRET = "replace-with-a-secure-random-secret";
// Both values `npm run generate-secret` / the CI workflow actually
// produce are well above this (32 random bytes as base64url is 43
// characters; as hex, 64) - this floor exists to catch an obviously
// truncated or hand-typed value, not to validate true entropy.
const MIN_SECRET_LENGTH = 32;

export function validateAuthSecret(secret: string | undefined): string {
  if (!secret) {
    throw new Error(
      "AUTH_SECRET is not set. Copy .env.example to .env, then run `npm run generate-secret`.",
    );
  }
  if (secret === KNOWN_PLACEHOLDER_SECRET) {
    throw new Error(
      "AUTH_SECRET is still the public placeholder committed in .env.example - anyone who " +
        "has cloned this repository knows this value. Run `npm run generate-secret` to " +
        "replace it with a real, private random value.",
    );
  }
  if (secret.length < MIN_SECRET_LENGTH) {
    throw new Error(
      `AUTH_SECRET is too short (${secret.length} characters; at least ${MIN_SECRET_LENGTH} ` +
        "expected). Run `npm run generate-secret` to generate a properly sized value.",
    );
  }
  return secret;
}

function isLoopbackHost(hostname: string): boolean {
  return hostname === "localhost" || hostname === "127.0.0.1" || hostname === "::1";
}

/**
 * Parses and validates APP_URL. In production (`NODE_ENV=production`,
 * which `next start` sets internally regardless of the shell's own
 * `NODE_ENV`), a non-`https://` origin is only tolerated for an explicit
 * loopback host - the documented local-evaluation case
 * (docs/AUTH.md §7) - never for a real hostname, where it would mean
 * shipping session cookies without the `Secure` attribute to real users
 * over an unencrypted connection.
 */
export function validateAppUrl(appUrl: string | undefined): URL {
  if (!appUrl) {
    throw new Error("APP_URL is not set. Copy .env.example to .env first.");
  }

  let parsed: URL;
  try {
    parsed = new URL(appUrl);
  } catch {
    throw new Error(`APP_URL is not a valid absolute URL: "${appUrl}".`);
  }

  if (parsed.protocol !== "http:" && parsed.protocol !== "https:") {
    throw new Error(`APP_URL must use http:// or https://, got "${parsed.protocol}".`);
  }

  if (
    process.env.NODE_ENV === "production" &&
    parsed.protocol !== "https:" &&
    !isLoopbackHost(parsed.hostname)
  ) {
    throw new Error(
      `NODE_ENV=production but APP_URL ("${appUrl}") is neither https:// nor a loopback ` +
        "address. This would ship session cookies without the Secure attribute to real " +
        "users. Set APP_URL to your real https:// origin for a genuine deployment, or use " +
        "localhost/127.0.0.1 only for local evaluation. See docs/AUTH.md §7.",
    );
  }

  return parsed;
}
