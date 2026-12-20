import { redirect } from "next/navigation";
import { getSessionToken } from "@/lib/auth/cookies";
import { validateSession } from "@/server/services/session-service";
import type { Role, SafeUser } from "@/types/user";

/**
 * Reads the session cookie and validates it against the database. The
 * only source of truth for "who is logged in" - never trust a role or
 * user id from client state, a form field, or a query parameter.
 */
export async function getCurrentUser(): Promise<SafeUser | null> {
  const token = await getSessionToken();
  return validateSession(token);
}

/** Redirects anonymous visitors to /login. Call this directly in every protected page - not only in a shared layout (see docs/AUTH.md "Protected-route policy"). */
export async function requireUser(): Promise<SafeUser> {
  const user = await getCurrentUser();
  if (!user) {
    redirect("/login");
  }
  return user;
}

/** Requires both a logged-in user and one of the given roles; redirects to /unauthorized otherwise. */
export async function requireRole(role: Role | Role[]): Promise<SafeUser> {
  const user = await requireUser();
  const allowed = Array.isArray(role) ? role : [role];
  if (!allowed.includes(user.role)) {
    redirect("/unauthorized");
  }
  return user;
}
