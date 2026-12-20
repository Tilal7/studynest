import { z } from "zod";
import { normalizeEmail } from "./normalize-email";
import { BCRYPT_MAX_PASSWORD_BYTES } from "./password";

// Every schema below caps input length before any expensive work
// (bcrypt, DB lookups) runs, per "reject malformed or excessively
// large inputs safely."

const emailField = z
  .string()
  .trim()
  .max(254, "Email is too long")
  .email("Enter a valid email address")
  .transform(normalizeEmail);

const nameField = z
  .string()
  .trim()
  .min(1, "Name is required")
  .max(100, "Name is too long");

/**
 * Registration password: never trimmed (a trailing space the user
 * typed on purpose is part of the password), length-bounded on both
 * ends, and explicitly rejected (not silently truncated) if it would
 * exceed bcrypt's 72-byte input limit once UTF-8 encoded.
 */
const registrationPasswordField = z
  .string()
  .min(8, "Password must be at least 8 characters")
  .max(200, "Password must be at most 200 characters")
  .refine(
    (value) => Buffer.byteLength(value, "utf8") <= BCRYPT_MAX_PASSWORD_BYTES,
    "Password is too long (max 72 bytes once encoded)",
  );

export const registerSchema = z
  .object({
    name: nameField,
    email: emailField,
    password: registrationPasswordField,
    confirmPassword: z.string().max(200),
    // Public registration may only ever create STUDENT or INSTRUCTOR
    // accounts. ADMIN is never accepted here, regardless of what a
    // client sends — see docs/AUTH.md "Role assignment" for why this
    // can't be trusted from form data at all.
    role: z.enum(["STUDENT", "INSTRUCTOR"], { message: "Choose a valid account type" }),
  })
  .refine((data) => data.password === data.confirmPassword, {
    message: "Passwords do not match",
    path: ["confirmPassword"],
  });

export type RegisterInput = z.infer<typeof registerSchema>;

export const loginSchema = z.object({
  email: emailField,
  password: z.string().min(1, "Password is required").max(200, "Password is too long"),
});

export type LoginInput = z.infer<typeof loginSchema>;
