import { afterEach, describe, expect, it, vi } from "vitest";
import { ZodError, z } from "zod";
import { handleRouteError } from "@/lib/api/handle-route";
import { ServiceError } from "@/lib/api/service-error";

/**
 * `handleRouteError` is the one place every Route Handler funnels
 * thrown errors through (docs/API.md "Error-response contract"). These
 * tests use synthetic markers standing in for sensitive values (never
 * real secrets, per docs/SECURITY.md "Logging and error handling") to
 * prove an unexpected error's CLIENT-facing response never echoes them,
 * while the server-side log line stays narrow (name/message/stack only
 * - never the raw error object, which for some error shapes carries
 * bound query values via a `meta`-style property).
 */
describe("handleRouteError", () => {
  afterEach(() => {
    vi.restoreAllMocks();
  });

  it("maps a ServiceError to its documented status/code/message, unchanged", async () => {
    const response = handleRouteError(
      ServiceError.forbidden("Custom forbidden message."),
    );
    expect(response.status).toBe(403);
    const body = await response.json();
    expect(body).toEqual({
      success: false,
      error: { code: "FORBIDDEN", message: "Custom forbidden message." },
    });
  });

  it("maps a ZodError to a 400 VALIDATION_ERROR with field errors", async () => {
    const schema = z.object({ title: z.string().min(5) });
    const result = schema.safeParse({ title: "hi" });
    expect(result.success).toBe(false);
    const response = handleRouteError(result.error as ZodError);
    expect(response.status).toBe(400);
    const body = await response.json();
    expect(body.success).toBe(false);
    expect(body.error.code).toBe("VALIDATION_ERROR");
    expect(body.error.fieldErrors.title).toBeDefined();
  });

  it("maps an unexpected error to a generic 500 that never echoes the real error message", async () => {
    const consoleSpy = vi.spyOn(console, "error").mockImplementation(() => {});
    const sensitiveMarker = "SENSITIVE_MARKER_connection_string_or_sql_value";
    const unexpected = new Error(`Database exploded: ${sensitiveMarker}`);

    const response = handleRouteError(unexpected);
    expect(response.status).toBe(500);
    const body = await response.json();

    expect(body.success).toBe(false);
    expect(body.error.code).toBe("INTERNAL_ERROR");
    expect(JSON.stringify(body)).not.toContain(sensitiveMarker);
    expect(body.error.message).toMatch(/Something went wrong/);

    // A correlation id is present in the client-facing message so a
    // reviewer can match it to the server log line, but is itself an
    // opaque identifier - never a hint about the error's content.
    expect(body.error.message).toMatch(/\(ref: [0-9a-f-]+\)/i);
    expect(consoleSpy).toHaveBeenCalledOnce();
  });

  it("the server-side log entry is a narrow projection, never the raw error object's extra properties", () => {
    const consoleSpy = vi.spyOn(console, "error").mockImplementation(() => {});
    const errorWithExtraFields = Object.assign(new Error("boom"), {
      // Simulates a Prisma-style error carrying structured, potentially
      // sensitive metadata beyond the standard Error fields.
      meta: { sensitiveMarker: "RAW_BOUND_VALUE_SHOULD_NOT_BE_LOGGED" },
    });

    handleRouteError(errorWithExtraFields);

    expect(consoleSpy).toHaveBeenCalledOnce();
    const loggedPayload = consoleSpy.mock.calls[0]?.[1];
    expect(loggedPayload).toBeDefined();
    expect(Object.keys(loggedPayload as object).sort()).toEqual(
      ["correlationId", "message", "name", "stack"].sort(),
    );
    expect(JSON.stringify(loggedPayload)).not.toContain(
      "RAW_BOUND_VALUE_SHOULD_NOT_BE_LOGGED",
    );
  });

  it("handles a thrown non-Error value (e.g. a string) without crashing", async () => {
    const consoleSpy = vi.spyOn(console, "error").mockImplementation(() => {});
    const response = handleRouteError("a raw string was thrown");
    expect(response.status).toBe(500);
    const body = await response.json();
    expect(body.error.code).toBe("INTERNAL_ERROR");
    expect(consoleSpy).toHaveBeenCalledOnce();
  });
});
