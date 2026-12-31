import { afterEach, describe, expect, it, vi } from "vitest";
import { validateAuthSecret, validateAppUrl } from "@/lib/auth/validate-auth-config";

describe("validateAuthSecret", () => {
  it("rejects a missing secret", () => {
    expect(() => validateAuthSecret(undefined)).toThrow(/not set/);
  });

  it("rejects the known public placeholder from .env.example", () => {
    expect(() => validateAuthSecret("replace-with-a-secure-random-secret")).toThrow(
      /placeholder/,
    );
  });

  it("rejects a secret that is clearly too short", () => {
    expect(() => validateAuthSecret("short")).toThrow(/too short/);
  });

  it("accepts a properly sized, non-placeholder secret", () => {
    const realistic = "a".repeat(43); // matches randomBytes(32).toString("base64url") length
    expect(validateAuthSecret(realistic)).toBe(realistic);
  });
});

describe("validateAppUrl", () => {
  afterEach(() => {
    vi.unstubAllEnvs();
  });

  it("rejects a missing APP_URL", () => {
    expect(() => validateAppUrl(undefined)).toThrow(/not set/);
  });

  it("rejects a malformed APP_URL", () => {
    expect(() => validateAppUrl("not a url")).toThrow(/valid absolute URL/);
  });

  it("rejects a non-http(s) scheme", () => {
    expect(() => validateAppUrl("ftp://example.com")).toThrow(/http:\/\/ or https:\/\//);
  });

  it("accepts plain http:// on localhost regardless of NODE_ENV (explicit local-evaluation support)", () => {
    vi.stubEnv("NODE_ENV", "production");
    const result = validateAppUrl("http://localhost:3000");
    expect(result.hostname).toBe("localhost");
  });

  it("accepts plain http:// in a non-production NODE_ENV even for a real hostname", () => {
    vi.stubEnv("NODE_ENV", "test");
    expect(() => validateAppUrl("http://studynest.example.com")).not.toThrow();
  });

  it("rejects a non-loopback, non-https APP_URL when NODE_ENV=production - the genuine misconfiguration case", () => {
    vi.stubEnv("NODE_ENV", "production");
    expect(() => validateAppUrl("http://studynest.example.com")).toThrow(
      /neither https:\/\/ nor a loopback/,
    );
  });

  it("accepts https:// for a real hostname in production", () => {
    vi.stubEnv("NODE_ENV", "production");
    expect(() => validateAppUrl("https://studynest.example.com")).not.toThrow();
  });
});
