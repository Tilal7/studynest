import { describe, expect, it } from "vitest";
import { normalizeEmail } from "@/lib/auth/normalize-email";

describe("normalizeEmail", () => {
  it("lowercases the email", () => {
    expect(normalizeEmail("Test@Example.com")).toBe("test@example.com");
  });

  it("trims surrounding whitespace", () => {
    expect(normalizeEmail("  test@example.com  ")).toBe("test@example.com");
  });

  it("combines trimming and lowercasing", () => {
    expect(normalizeEmail("  Test@Example.COM ")).toBe("test@example.com");
  });
});
