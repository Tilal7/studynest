import { ZodError } from "zod";
import { NextResponse } from "next/server";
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

  console.error("[api] unexpected error", error);
  return apiErrorResponse(
    "INTERNAL_ERROR",
    "Something went wrong. Please try again.",
    500,
  );
}
