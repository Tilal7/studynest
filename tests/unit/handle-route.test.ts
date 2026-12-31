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

  // The four cases below specifically close the gap an independent
  // review identified: the pre-existing tests above proved a marker is
  // absent from the CLIENT response, and that logging is narrow by
  // FIELD NAME (never the raw error object's extra properties) - but
  // none of them proved a marker embedded INSIDE message/stack text
  // itself doesn't reach the server log, which is the actual threat a
  // library- or environment-influenced error string poses. These assert
  // the logged payload directly, not just the client response.
  describe("sensitive content embedded in error text is redacted from server logs", () => {
    it("a marker embedded in error.message does not reach the log", () => {
      const consoleSpy = vi.spyOn(console, "error").mockImplementation(() => {});
      const marker = "token=" + "s".repeat(44);
      handleRouteError(new Error(`Connection failed: ${marker}`));

      expect(consoleSpy).toHaveBeenCalledOnce();
      const loggedPayload = consoleSpy.mock.calls[0]?.[1] as Record<string, unknown>;
      expect(JSON.stringify(loggedPayload)).not.toContain("s".repeat(44));
    });

    it("a marker embedded in error.stack does not reach the log", () => {
      const consoleSpy = vi.spyOn(console, "error").mockImplementation(() => {});
      const marker = "token=" + "s".repeat(44);
      const error = new Error("boom");
      error.stack = `Error: boom\n    at handler (/app/route.ts:1:1)\n    ${marker}`;
      handleRouteError(error);

      expect(consoleSpy).toHaveBeenCalledOnce();
      const loggedPayload = consoleSpy.mock.calls[0]?.[1] as Record<string, unknown>;
      expect(JSON.stringify(loggedPayload)).not.toContain("s".repeat(44));
    });

    it("a marker embedded in structured error metadata (e.g. a Prisma-style `meta` property) does not reach the log", () => {
      const consoleSpy = vi.spyOn(console, "error").mockImplementation(() => {});
      const marker = "token=" + "s".repeat(44);
      const errorWithMeta = Object.assign(new Error("Query failed"), {
        meta: { detail: marker },
      });
      handleRouteError(errorWithMeta);

      expect(consoleSpy).toHaveBeenCalledOnce();
      const loggedPayload = consoleSpy.mock.calls[0]?.[1] as Record<string, unknown>;
      // Not logged at all - handleRouteError never reads `.meta` in the
      // first place, so even an unredacted marker there can't leak.
      expect(JSON.stringify(loggedPayload)).not.toContain("s".repeat(44));
      expect(Object.keys(loggedPayload).sort()).toEqual(
        ["correlationId", "message", "name", "stack"].sort(),
      );
    });

    it("a marker embedded in a thrown non-Error string does not reach the log or the client response", async () => {
      const consoleSpy = vi.spyOn(console, "error").mockImplementation(() => {});
      const marker = "token=" + "s".repeat(44);
      const response = handleRouteError(`Unexpected failure: ${marker}`);

      const body = await response.json();
      expect(JSON.stringify(body)).not.toContain("s".repeat(44));

      expect(consoleSpy).toHaveBeenCalledOnce();
      const loggedPayload = consoleSpy.mock.calls[0]?.[1] as Record<string, unknown>;
      expect(JSON.stringify(loggedPayload)).not.toContain("s".repeat(44));
    });
  });

  // A second independent review raised a further, sharper point: pattern
  // redaction (above) can only ever catch secret SHAPES it already
  // knows about. A genuinely sensitive value that doesn't match any of
  // them - a plain sentence, not a token/key/password-looking string at
  // all - would still reach the log, "redacted"-but-unchanged, if
  // message/stack were logged at all. In production, no free text is
  // logged regardless of whether it matches a pattern; these tests use
  // exactly such a value to prove that directly, rather than relying on
  // the pattern-matching tests above (which, by their nature, can only
  // ever prove the patterns they name work - never that logging freetext
  // detail is safe in general).
  describe("production logging omits free-text detail entirely, even for a value no redaction pattern would catch", () => {
    afterEach(() => {
      vi.unstubAllEnvs();
    });

    // Deliberately NOT token/password/key-shaped - no "=", no long
    // unbroken alphanumeric run, no known credential format. This is
    // exactly the kind of value src/lib/security/redact.ts's pattern
    // list cannot and does not claim to catch.
    const unpatternedSensitiveValue =
      "the customer's home address on file is 742 Evergreen Terrace";

    it("in production, this value never reaches the server log at all", () => {
      vi.stubEnv("NODE_ENV", "production");
      const consoleSpy = vi.spyOn(console, "error").mockImplementation(() => {});

      handleRouteError(new Error(`Lookup failed: ${unpatternedSensitiveValue}`));

      expect(consoleSpy).toHaveBeenCalledOnce();
      const loggedPayload = consoleSpy.mock.calls[0]?.[1] as Record<string, unknown>;
      expect(JSON.stringify(loggedPayload)).not.toContain(unpatternedSensitiveValue);
      // Not just "the value is absent" - the whole shape is the fixed,
      // bounded classification only, proving nothing free-text-shaped
      // is logged at all in production, not merely this one value.
      expect(Object.keys(loggedPayload).sort()).toEqual(["correlationId", "name"].sort());
    });

    it("in production, the client-facing response is unaffected by this change - still generic, still carries a correlation ref", async () => {
      vi.stubEnv("NODE_ENV", "production");
      vi.spyOn(console, "error").mockImplementation(() => {});

      const response = handleRouteError(new Error(unpatternedSensitiveValue));
      const body = await response.json();
      expect(JSON.stringify(body)).not.toContain(unpatternedSensitiveValue);
      expect(body.error.message).toMatch(/\(ref: [0-9a-f-]+\)/i);
    });

    it("documents the actual limitation this fix closes: outside production, this same value is NOT caught by pattern redaction and would still appear in the (developer-only, local) log", () => {
      // NODE_ENV is whatever Vitest itself runs under here (never
      // "production" - verified directly elsewhere in this suite), so
      // this exercises the development/test branch.
      const consoleSpy = vi.spyOn(console, "error").mockImplementation(() => {});

      handleRouteError(new Error(`Lookup failed: ${unpatternedSensitiveValue}`));

      const loggedPayload = consoleSpy.mock.calls[0]?.[1] as Record<string, unknown>;
      // This is the honestly-documented gap pattern-based redaction
      // cannot close on its own - recorded here as a passing assertion
      // of ACTUAL behaviour, not hidden. It's accepted because these
      // logs are developer-only local output (docs/SECURITY.md §14),
      // never a real production log, which is exactly why production
      // takes the stronger "no free text at all" approach proven above
      // instead of relying on this same pattern redaction.
      expect(String(loggedPayload.message)).toContain(unpatternedSensitiveValue);
    });
  });
});
