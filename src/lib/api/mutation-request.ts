import type { NextRequest } from "next/server";
import { ServiceError } from "./service-error";

const MAX_JSON_BODY_BYTES = 100_000;

function configuredOrigin(): string | null {
  try {
    return new URL(process.env.APP_URL ?? "").origin;
  } catch {
    return null;
  }
}

/**
 * Same-origin check for cookie-authenticated, state-changing Route
 * Handler requests. Server Actions get Next.js's built-in Origin
 * verification automatically; plain Route Handlers do not, so this
 * reproduces the same fail-closed policy by hand: a missing, malformed
 * or mismatched `Origin` header is rejected, never treated as trusted.
 * Deliberately does not consult `X-Forwarded-*` headers - this app
 * doesn't run behind a header-stripping reverse proxy, so those are
 * attacker-controllable. See docs/API.md "Mutation origin / CSRF policy".
 */
export function assertTrustedOrigin(request: NextRequest): void {
  const expected = configuredOrigin();
  const origin = request.headers.get("origin");

  if (!expected || !origin) {
    throw ServiceError.forbidden(
      "This request is missing a trusted Origin header and was rejected.",
    );
  }

  let actual: string;
  try {
    actual = new URL(origin).origin;
  } catch {
    throw ServiceError.forbidden("This request's Origin header is malformed.");
  }

  if (actual !== expected) {
    throw ServiceError.forbidden(
      "Cross-origin requests are not permitted for this operation.",
    );
  }
}

/**
 * Validates Content-Type, applies a generous body-size ceiling (field
 * length limits in the Zod schemas are the real bound; this just stops
 * an oversized body from being buffered into memory at all), and parses
 * JSON without ever surfacing a raw parser error to the client.
 */
export async function parseJsonBody(request: NextRequest): Promise<unknown> {
  const contentType = request.headers.get("content-type") ?? "";
  if (!contentType.toLowerCase().includes("application/json")) {
    throw ServiceError.invalidRequest("Content-Type must be application/json.");
  }

  const contentLength = Number(request.headers.get("content-length") ?? "0");
  if (Number.isFinite(contentLength) && contentLength > MAX_JSON_BODY_BYTES) {
    throw ServiceError.invalidRequest("Request body is too large.");
  }

  try {
    return await request.json();
  } catch {
    throw ServiceError.invalidRequest("Request body must be valid JSON.");
  }
}
