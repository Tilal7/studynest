import { describe, expect, it } from "vitest";
import { redactSensitiveText } from "@/lib/security/redact";

describe("redactSensitiveText", () => {
  it("returns undefined unchanged, without requiring a null check at call sites", () => {
    expect(redactSensitiveText(undefined)).toBeUndefined();
  });

  it("leaves ordinary diagnostic text untouched", () => {
    const text = "Connection timed out after 5000ms while querying courses table";
    expect(redactSensitiveText(text)).toBe(text);
  });

  it("redacts a PEM private key block", () => {
    const key =
      "-----BEGIN RSA PRIVATE KEY-----\nMIIEpQIBAAKCAQEA\n-----END RSA PRIVATE KEY-----";
    const result = redactSensitiveText(`Failed to parse key: ${key}`);
    expect(result).not.toContain("MIIEpQIBAAKCAQEA");
    expect(result).toContain("[REDACTED_PRIVATE_KEY]");
  });

  it("redacts an AWS access key id", () => {
    const result = redactSensitiveText("Invalid credentials: AKIAIOSFODNN7EXAMPLE");
    expect(result).not.toContain("AKIAIOSFODNN7EXAMPLE");
    expect(result).toContain("[REDACTED_AWS_KEY]");
  });

  it("redacts a GitHub personal access token", () => {
    const token = "ghp_" + "a".repeat(36);
    const result = redactSensitiveText(`Auth failed for token ${token}`);
    expect(result).not.toContain(token);
    expect(result).toContain("[REDACTED_GITHUB_TOKEN]");
  });

  it("redacts a JWT-shaped token", () => {
    const jwt =
      "eyJhbGciOiJIUzI1NiJ9.eyJzdWIiOiIxMjM0NTY3ODkwIn0.dQw4w9WgXcQ-dQw4w9WgXcQdQw4w9WgXcQ";
    const result = redactSensitiveText(`Bad token: ${jwt}`);
    expect(result).not.toContain(jwt);
    expect(result).toContain("[REDACTED_JWT]");
  });

  it("redacts a Bearer authorization header value", () => {
    const result = redactSensitiveText(
      "Request failed with header Authorization: Bearer abc123def456ghi789",
    );
    expect(result).not.toContain("abc123def456ghi789");
    expect(result).toContain("Bearer [REDACTED]");
  });

  it("redacts explicit password/secret/token/key assignments", () => {
    expect(redactSensitiveText("password=Sup3rSecret!")).toBe("password=[REDACTED]");
    expect(redactSensitiveText("secret: my-actual-secret-value")).toBe(
      "secret=[REDACTED]",
    );
    expect(redactSensitiveText("apiKey=sk_live_abcdef")).toBe("apiKey=[REDACTED]");
  });

  it("redacts credentials embedded in a connection-string-style URL", () => {
    const result = redactSensitiveText(
      "could not connect to postgres://admin:hunter2@db.internal:5432/app",
    );
    expect(result).not.toContain("hunter2");
    expect(result).toContain("postgres://admin:[REDACTED]@db.internal:5432/app");
  });

  it("redacts a long token-like string even with no other context (generic backstop)", () => {
    const sessionLikeToken = "x".repeat(44);
    const result = redactSensitiveText(`Session lookup failed for ${sessionLikeToken}`);
    expect(result).not.toContain(sessionLikeToken);
    expect(result).toContain("[REDACTED_TOKEN_LIKE_VALUE]");
  });

  it("truncates an overly long, non-token-shaped message rather than logging it in full", () => {
    // Space-separated words, not one long alphanumeric run - this
    // exercises truncation specifically, independent of the generic
    // token-shaped-string redaction rule (a single 5000-character run
    // would itself already be fully redacted as token-shaped, which is
    // correct but would not test truncation).
    const huge = "word ".repeat(1000);
    const result = redactSensitiveText(huge, 100);
    expect(result!.length).toBeLessThan(200);
    expect(result).toContain("truncated");
    expect(result).toContain(`${huge.length} total characters`);
  });

  it("redacts sensitive content embedded anywhere inside a multi-line stack trace", () => {
    const sensitiveValue = "a".repeat(44);
    const stack = `Error: boom\n    at handler (/app/src/route.ts:12:5)\n    context: token=${sensitiveValue}`;
    const result = redactSensitiveText(stack);
    expect(result).not.toContain(sensitiveValue);
  });
});
