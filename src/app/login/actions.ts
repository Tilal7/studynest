"use server";

import { redirect } from "next/navigation";
import { loginSchema } from "@/lib/auth/schemas";
import { authenticateUser } from "@/server/services/auth-service";
import { setSessionCookie } from "@/lib/auth/cookies";
import { dashboardPathForRole } from "@/lib/auth/dashboard-path";
import {
  checkLoginRateLimit,
  formatRateLimitMessage,
  cleanupExpiredRateLimitBuckets,
} from "@/server/services/rate-limit-service";
import type { LoginFormState } from "./form-state";

export async function loginAction(
  _prevState: LoginFormState,
  formData: FormData,
): Promise<LoginFormState> {
  const raw = {
    email: String(formData.get("email") ?? ""),
    password: String(formData.get("password") ?? ""),
  };
  const values = { email: raw.email };

  const parsed = loginSchema.safeParse(raw);
  if (!parsed.success) {
    const fieldErrors: LoginFormState["fieldErrors"] = {};
    for (const issue of parsed.error.issues) {
      const key = issue.path[0];
      if (key === "email" || key === "password") fieldErrors[key] = issue.message;
    }
    return { status: "error", fieldErrors, values };
  }

  // A bounded GLOBAL backstop (docs/SECURITY.md "Login and registration
  // rate limiting"), separate from and in addition to the existing
  // per-account LoginAttempt lockout inside authenticateUser - runs
  // before that call so an over-limit request never reaches bcrypt.
  const rateLimit = await checkLoginRateLimit();
  if (!rateLimit.allowed) {
    return {
      status: "error",
      message: formatRateLimitMessage(rateLimit.retryAfterMs),
      values,
    };
  }
  void cleanupExpiredRateLimitBuckets();

  const result = await authenticateUser(parsed.data);

  if (!result.ok) {
    if (result.error === "LOCKED") {
      return { status: "error", message: result.message, values };
    }
    // Identical message for "no such account" and "wrong password" -
    // the assignment's explicit anti-enumeration requirement.
    return { status: "error", message: "Invalid email or password", values };
  }

  await setSessionCookie(result.token);
  redirect(dashboardPathForRole(result.user.role));
}
