"use server";

import { redirect } from "next/navigation";
import { getSessionToken, clearSessionCookie } from "@/lib/auth/cookies";
import { invalidateSession } from "@/server/services/session-service";

/**
 * Genuine server-side logout: deletes the session row so the cookie
 * (if replayed) no longer validates, then clears the cookie itself. A
 * Server Action invoked from a <form>, not a GET link - Next.js
 * treats Server Action submissions as POST and applies its built-in
 * Origin-header check, which is this project's CSRF protection for
 * all auth mutations (see docs/AUTH.md "CSRF considerations").
 */
export async function logoutAction(): Promise<void> {
  const token = await getSessionToken();
  await invalidateSession(token);
  await clearSessionCookie();
  redirect("/");
}
