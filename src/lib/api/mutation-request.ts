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

/**
 * Reads a multipart/form-data body with a hard byte ceiling enforced
 * WHILE reading the stream - not after buffering the whole thing, and
 * not relying on `Content-Length` alone (a client can send that header
 * inaccurately or omit it; a cheap early check against it here is only
 * a fast-path rejection, never the actual security boundary). Once
 * `maxBytes` is exceeded the stream is cancelled immediately and a
 * client-safe `413` is thrown - no further bytes are read or buffered.
 * `maxBytes` should be set to the real upload limit plus a small,
 * fixed allowance for genuine multipart overhead (boundary markers,
 * field headers) - never an open-ended body size.
 */
export async function parseBoundedFormData(
  request: NextRequest,
  maxBytes: number,
): Promise<FormData> {
  const contentType = request.headers.get("content-type") ?? "";
  if (!contentType.toLowerCase().startsWith("multipart/form-data")) {
    throw ServiceError.invalidRequest("Content-Type must be multipart/form-data.");
  }

  const contentLength = Number(request.headers.get("content-length") ?? "0");
  if (Number.isFinite(contentLength) && contentLength > maxBytes) {
    throw ServiceError.payloadTooLarge("Request body is too large.");
  }

  if (!request.body) {
    throw ServiceError.invalidRequest("Request body is missing.");
  }

  const reader = request.body.getReader();
  const chunks: Uint8Array[] = [];
  let total = 0;
  for (;;) {
    const { done, value } = await reader.read();
    if (done) break;
    total += value.byteLength;
    if (total > maxBytes) {
      await reader.cancel();
      throw ServiceError.payloadTooLarge("Request body is too large.");
    }
    chunks.push(value);
  }

  const bounded = new Request(request.url, {
    method: request.method,
    headers: request.headers,
    body: Buffer.concat(chunks),
  });
  try {
    return await bounded.formData();
  } catch {
    throw ServiceError.invalidRequest("Request body must be valid multipart/form-data.");
  }
}
