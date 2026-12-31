/**
 * Pattern-based redaction for free-text error content (`message`,
 * `stack`, or a raw thrown string) before it reaches ANY log line -
 * server console, browser console, or anywhere else this project logs
 * an error. `error.name`/`error.stack`'s FIELD NAMES are safe by
 * construction (they're standard `Error` properties, not something an
 * attacker populates with structured data), but the TEXT inside
 * `message` and `stack` is not: a library can embed an attacker- or
 * environment-influenced value directly in its error message (a
 * malformed-URL error echoing the input, a driver error whose text
 * happens to include a bound parameter), and a thrown non-Error value
 * can be any string at all. The original Day 7 implementation treated
 * "never log the raw error OBJECT" as sufficient; it logged `message`/
 * `stack` verbatim, which does not actually guarantee those strings
 * are free of sensitive content - this module closes that gap.
 *
 * Deliberately pure string transforms with no Node-specific imports -
 * usable from both server code (`handle-route.ts`, `cover-storage.ts`)
 * and client components (the error boundaries, which log to the
 * browser's own console).
 *
 * Mirrors the same secret-SHAPE patterns `scripts/audit-submission.mjs`
 * already uses for static-file scanning, applied here at runtime to
 * log text instead of file contents.
 */

type RedactionRule = { pattern: RegExp; replacement: string };

// Order matters: more specific, more diagnostic patterns run first, so
// (for example) "token: <a real JWT>" is labelled [REDACTED_JWT] rather
// than the generic assignment rule consuming it first and hiding which
// specific shape was actually found. Every rule is still equally safe
// regardless of order - this only affects which label ends up in the
// log, never whether the sensitive text survives.
const REDACTION_RULES: RedactionRule[] = [
  // PEM-style private key blocks.
  {
    pattern:
      /-----BEGIN [A-Z0-9 ]*PRIVATE KEY-----[\s\S]*?-----END [A-Z0-9 ]*PRIVATE KEY-----/g,
    replacement: "[REDACTED_PRIVATE_KEY]",
  },
  // AWS access key IDs.
  { pattern: /\bAKIA[0-9A-Z]{16}\b/g, replacement: "[REDACTED_AWS_KEY]" },
  // GitHub personal/OAuth/app/refresh tokens.
  { pattern: /\bgh[pousr]_[A-Za-z0-9]{36,}\b/g, replacement: "[REDACTED_GITHUB_TOKEN]" },
  // JWT-shaped three-segment base64url tokens.
  {
    pattern: /\beyJ[A-Za-z0-9_-]{10,}\.[A-Za-z0-9_-]{10,}\.[A-Za-z0-9_-]{10,}\b/g,
    replacement: "[REDACTED_JWT]",
  },
  // Authorization/Bearer headers embedded in a message.
  { pattern: /\bBearer\s+[A-Za-z0-9._-]{10,}/gi, replacement: "Bearer [REDACTED]" },
  // A connection-string-style "scheme://user:password@host" credential pair.
  { pattern: /(:\/\/[^\s:/@]+):[^\s:/@]+@/g, replacement: "$1:[REDACTED]@" },
  // Explicit password/secret/token/key-style assignments. The
  // "(?!\[REDACTED)" guard stops this rule from re-consuming a value a
  // more specific rule above has already redacted (e.g. "token:
  // [REDACTED_JWT]" staying exactly that, not getting overwritten a
  // second time as "token=[REDACTED]").
  {
    pattern:
      /\b(password|passwd|pwd|secret|token|api[_-]?key)\s*[:=]\s*(?!\[REDACTED)\S+/gi,
    replacement: "$1=[REDACTED]",
  },
  // Generic backstop: any long run of token-alphabet characters, the
  // same shape this project's own session tokens and AUTH_SECRET take
  // (base64url, 32+ bytes -> 40+ characters). Deliberately broad - it
  // will occasionally redact a long, genuinely non-sensitive identifier
  // (a SHA-1 commit hash, say), which is an accepted, safer failure
  // mode than under-redacting a real token that happened to land in an
  // error message. Runs LAST so a value already labelled by a more
  // specific rule above doesn't get double-processed.
  { pattern: /\b[A-Za-z0-9_-]{40,}\b/g, replacement: "[REDACTED_TOKEN_LIKE_VALUE]" },
];

const DEFAULT_MAX_LENGTH = 2000;

/**
 * Redacts known secret-shaped substrings from a single piece of error
 * text and bounds its length so one runaway message/stack can't blow
 * up log storage. Returns `undefined` unchanged (so callers can redact
 * an optional `stack` without an extra null check).
 */
export function redactSensitiveText(
  value: string | undefined,
  maxLength: number = DEFAULT_MAX_LENGTH,
): string | undefined {
  if (value === undefined) return undefined;

  let redacted = value;
  for (const rule of REDACTION_RULES) {
    redacted = redacted.replace(rule.pattern, rule.replacement);
  }

  if (redacted.length > maxLength) {
    redacted = `${redacted.slice(0, maxLength)}... [truncated, ${value.length} total characters]`;
  }

  return redacted;
}

/**
 * Whether this process is a real production deployment, for the one
 * purpose this module cares about: deciding how much error detail is
 * safe to log. Pattern-based redaction (`redactSensitiveText` above)
 * can only ever be as complete as its list of known secret SHAPES - a
 * genuinely sensitive value that doesn't match any of them (a plain
 * sentence, a person's name, a physical address, anything free-form)
 * would still reach the log, redacted-but-unchanged, if `message`/
 * `stack` were logged at all. In production, every caller of this
 * function logs a FIXED classification (`error.name`) plus a
 * correlation id instead of any free text - the only guarantee that is
 * actually complete, not merely best-effort. In development and test,
 * the full redacted `message`/`stack` is still logged, since those
 * logs are developer-only and genuinely useful for local debugging -
 * never a real end user's data, under this project's documented
 * local-evaluation posture (docs/SECURITY.md §14).
 */
export function isProductionLogging(): boolean {
  return process.env.NODE_ENV === "production";
}
