import { describe, expect, it } from "vitest";
import { registerSchema, loginSchema } from "@/lib/auth/schemas";

const validRegistration = {
  name: "Jane Doe",
  email: "Jane.Doe@Example.com",
  password: "SecurePass123!",
  confirmPassword: "SecurePass123!",
  role: "STUDENT",
};

describe("registerSchema", () => {
  it("accepts a valid student registration and normalises the email", () => {
    const result = registerSchema.safeParse(validRegistration);
    expect(result.success).toBe(true);
    if (result.success) {
      expect(result.data.email).toBe("jane.doe@example.com");
    }
  });

  it("accepts a valid instructor registration", () => {
    const result = registerSchema.safeParse({ ...validRegistration, role: "INSTRUCTOR" });
    expect(result.success).toBe(true);
  });

  it("rejects a missing name", () => {
    const result = registerSchema.safeParse({ ...validRegistration, name: "" });
    expect(result.success).toBe(false);
  });

  it("rejects an invalid email", () => {
    const result = registerSchema.safeParse({
      ...validRegistration,
      email: "not-an-email",
    });
    expect(result.success).toBe(false);
  });

  it("rejects a password under 8 characters", () => {
    const result = registerSchema.safeParse({
      ...validRegistration,
      password: "Short1!",
      confirmPassword: "Short1!",
    });
    expect(result.success).toBe(false);
  });

  it("rejects mismatched password confirmation", () => {
    const result = registerSchema.safeParse({
      ...validRegistration,
      confirmPassword: "SomethingElse123!",
    });
    expect(result.success).toBe(false);
  });

  it("rejects a password whose UTF-8 encoding exceeds 72 bytes, rather than truncating it", () => {
    const longPassword = "a".repeat(73);
    const result = registerSchema.safeParse({
      ...validRegistration,
      password: longPassword,
      confirmPassword: longPassword,
    });
    expect(result.success).toBe(false);
  });

  it("accepts a password at exactly 72 bytes", () => {
    const password = "a".repeat(72);
    const result = registerSchema.safeParse({
      ...validRegistration,
      password,
      confirmPassword: password,
    });
    expect(result.success).toBe(true);
  });

  it("rejects ADMIN as a public registration role", () => {
    const result = registerSchema.safeParse({ ...validRegistration, role: "ADMIN" });
    expect(result.success).toBe(false);
  });

  it("rejects an arbitrary/forged role value", () => {
    const result = registerSchema.safeParse({ ...validRegistration, role: "SUPERUSER" });
    expect(result.success).toBe(false);
  });
});

describe("loginSchema", () => {
  it("accepts valid credentials and normalises the email", () => {
    const result = loginSchema.safeParse({
      email: " Test@Example.com ",
      password: "anything",
    });
    expect(result.success).toBe(true);
    if (result.success) {
      expect(result.data.email).toBe("test@example.com");
    }
  });

  it("rejects an empty password", () => {
    const result = loginSchema.safeParse({ email: "test@example.com", password: "" });
    expect(result.success).toBe(false);
  });

  it("rejects an excessively long password input", () => {
    const result = loginSchema.safeParse({
      email: "test@example.com",
      password: "a".repeat(500),
    });
    expect(result.success).toBe(false);
  });
});
