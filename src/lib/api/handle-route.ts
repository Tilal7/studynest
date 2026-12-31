import { randomUUID } from "node:crypto";
import { ZodError } from "zod";
import { NextResponse } from "next/server";
import { redactSensitiveText } from "@/lib/security/redact";
import { ServiceError } from "./service-error";
import { apiErrorResponse, type ApiError } from "./response";

/**
 * Single place every Day 3 route handler funnels thrown errors through.
 * A `ServiceError` or `ZodError` maps to its documented client-safe
 * shape; anything else (a Prisma error that slipped past a service, a
 * genuine bug) is logged server-side and returned as a generic
 * INTERNAL_ERROR - never the raw error, stack trace, or SQL. See
 * docs/API.md "Error-response contract".
 */
export function handleRouteError(error: unknown): NextResponse<ApiError> {
  if (error instanceof ServiceError) {
    return apiErrorResponse(error.code, error.message, error.status, error.fieldErrors);
  }

  if (error instanceof ZodError) {
    const fieldErrors: Record<string, string[]> = {};
    for (const issue of error.issues) {
      const key = issue.path.length > 0 ? issue.path.join(".") : "_";
      (fieldErrors[key] ??= []).push(issue.message);
    }
    return apiErrorResponse(
      "VALIDATION_ERROR",
      "Please correct the highlighted fields.",
      400,
      fieldErrors,
    );
  }

  // Logs a deliberately NARROW projection, never the raw error object.
  // A Prisma error's own properties (`meta`, `clientVersion`, the raw
  // query in some driver-adapter error shapes) can carry bound argument
  // values that originated from user input - logging the whole object
  // would put that into server logs unredacted. `name`/`message`/
  // `stack` are standard `Error` fields intended for diagnosis and don't
  // carry request data BY CONSTRUCTION - but their TEXT content isn't
  // guaranteed sensitive-value-free just because the field itself is a
  // standard one: a library can still embed an attacker- or environment-
  // influenced value directly in its message or stack, and a thrown
  // non-Error value can be any string at all. `redactSensitiveText`
  // (src/lib/security/redact.ts) strips known secret-shaped substrings
  // from `message`/`stack` before they're ever written to the log - the
  // field-name narrowing alone was not "effective redaction." The
  // correlation id lets a reviewer match this log line to the generic
  // client-facing message without the response itself revealing
  // anything internal.
  const correlationId = randomUUID();
  const safeMessage =
    error instanceof Error
      ? (redactSensitiveText(error.message) ?? "")
      : (redactSensitiveText(String(error)) ?? "");
  console.error("[api] unexpected error", {
    correlationId,
    name: error instanceof Error ? error.name : typeof error,
    message: safeMessage,
    stack: error instanceof Error ? redactSensitiveText(error.stack) : undefined,
  });
  return apiErrorResponse(
    "INTERNAL_ERROR",
    `Something went wrong. Please try again. (ref: ${correlationId})`,
    500,
  );
}
