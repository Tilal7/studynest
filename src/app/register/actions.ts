"use server";

import { redirect } from "next/navigation";
import { registerSchema } from "@/lib/auth/schemas";
import { registerUser } from "@/server/services/auth-service";
import { createSession } from "@/server/services/session-service";
import { setSessionCookie } from "@/lib/auth/cookies";
import { dashboardPathForRole } from "@/lib/auth/dashboard-path";
import {
  checkRegistrationRateLimit,
  formatRateLimitMessage,
  cleanupExpiredRateLimitBuckets,
} from "@/server/services/rate-limit-service";
import type { RegisterFormState } from "./form-state";

export async function registerAction(
  _prevState: RegisterFormState,
  formData: FormData,
): Promise<RegisterFormState> {
  const raw = {
    name: String(formData.get("name") ?? ""),
    email: String(formData.get("email") ?? ""),
    password: String(formData.get("password") ?? ""),
    confirmPassword: String(formData.get("confirmPassword") ?? ""),
    role: String(formData.get("role") ?? ""),
  };
  // Never echo the password back in form state - only non-sensitive
  // fields are preserved for re-populating the form after an error.
  const values = { name: raw.name, email: raw.email, role: raw.role };

  const parsed = registerSchema.safeParse(raw);
  if (!parsed.success) {
    const fieldErrors: RegisterFormState["fieldErrors"] = {};
    for (const issue of parsed.error.issues) {
      const key = issue.path[0];
      if (
        key === "name" ||
        key === "email" ||
        key === "password" ||
        key === "confirmPassword" ||
        key === "role"
      ) {
        fieldErrors[key] = issue.message;
      }
    }
    return { status: "error", fieldErrors, values };
  }

  // Rate-limit check runs BEFORE registerUser's bcrypt hash (see
  // docs/SECURITY.md "Login and registration rate limiting") - an
  // over-limit request is rejected without ever paying that cost.
  const rateLimit = await checkRegistrationRateLimit(parsed.data.email);
  if (!rateLimit.allowed) {
    return {
      status: "error",
      message: formatRateLimitMessage(rateLimit.retryAfterMs),
      values,
    };
  }
  // Opportunistic, bounded-retention cleanup - a small fixed chance per
  // registration attempt rather than a scheduled job (docs/SECURITY.md).
  void cleanupExpiredRateLimitBuckets();

  const result = await registerUser(parsed.data);
  if (!result.ok) {
    // Deliberately reveals that this email is already registered, as
    // the assignment requires - see docs/AUTH.md "Account enumeration
    // trade-off" for why this is a documented exception to the
    // enumeration-resistant posture login takes.
    return {
      status: "error",
      fieldErrors: { email: "This email is already registered." },
      values,
    };
  }

  const session = await createSession(result.user.id);
  await setSessionCookie(session.token);
  redirect(dashboardPathForRole(result.user.role));
}
