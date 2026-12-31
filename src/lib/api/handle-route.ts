import { randomUUID } from "node:crypto";
import { ZodError } from "zod";
import { NextResponse } from "next/server";
import { redactSensitiveText, isProductionLogging } from "@/lib/security/redact";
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
  // would put that into server logs unredacted.
  //
  // In PRODUCTION, only a fixed classification (`error.name`) and the
  // correlation id are logged - never `message`/`stack` at all, even
  // redacted. Pattern-based redaction (`redactSensitiveText`) can only
  // catch secret SHAPES it already knows about; a genuinely sensitive
  // value that doesn't match any of them (a plain sentence, a person's
  // name, a physical address) would still reach the log unchanged if
  // free text were logged at all. Excluding it entirely is the only
  // guarantee that's actually complete.
  //
  // In development and test, the full redacted `message`/`stack` is
  // still logged - genuinely useful for local debugging, and never a
  // real end user's data under this project's documented
  // local-evaluation posture (docs/SECURITY.md §14).
  const correlationId = randomUUID();
  const name = error instanceof Error ? error.name : typeof error;
  console.error(
    "[api] unexpected error",
    isProductionLogging()
      ? { correlationId, name }
      : {
          correlationId,
          name,
          message:
            error instanceof Error
              ? (redactSensitiveText(error.message) ?? "")
              : (redactSensitiveText(String(error)) ?? ""),
          stack: error instanceof Error ? redactSensitiveText(error.stack) : undefined,
        },
  );
  return apiErrorResponse(
    "INTERNAL_ERROR",
    `Something went wrong. Please try again. (ref: ${correlationId})`,
    500,
  );
}
