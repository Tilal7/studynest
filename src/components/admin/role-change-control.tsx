"use client";

import { useRouter } from "next/navigation";
import { useState } from "react";
import type { Role } from "@prisma/client";
import { cn } from "@/lib/cn";

const ROLE_OPTIONS: { value: Role; label: string }[] = [
  { value: "STUDENT", label: "Student" },
  { value: "INSTRUCTOR", label: "Instructor" },
  { value: "ADMIN", label: "Administrator" },
];

const roleLabel: Record<Role, string> = {
  STUDENT: "Student",
  INSTRUCTOR: "Instructor",
  ADMIN: "Administrator",
};

/**
 * Per-row role control on the admin users table. Every guard this
 * depends on (self-demotion, last-administrator, incompatible
 * relationships, concurrent changes) is enforced server-side by
 * `changeUserRole` - this component only renders its result and never
 * assumes the request will succeed just because the UI allowed it to
 * be submitted.
 */
export function RoleChangeControl({
  userId,
  currentRole,
  userName,
}: {
  userId: string;
  currentRole: Role;
  userName: string;
}) {
  const router = useRouter();
  const [role, setRole] = useState(currentRole);
  const [pending, setPending] = useState(false);
  const [message, setMessage] = useState<{
    kind: "success" | "error";
    text: string;
  } | null>(null);

  async function handleChange(nextRole: Role) {
    if (nextRole === role) return;
    if (
      !window.confirm(
        `Change ${userName}'s role from ${roleLabel[role]} to ${roleLabel[nextRole]}?`,
      )
    ) {
      return;
    }

    setPending(true);
    setMessage(null);
    let response: Response;
    try {
      response = await fetch(`/api/admin/users/${userId}/role`, {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ role: nextRole }),
      });
    } catch {
      setMessage({
        kind: "error",
        text: "Could not reach the server. Please try again.",
      });
      setPending(false);
      return;
    }

    if (response.status === 401) {
      // The admin's own session expired or was revoked mid-page - an
      // inline per-row message here would wrongly suggest only this
      // one change failed, when nothing on the page will work until
      // they sign in again.
      router.push("/login");
      return;
    }

    let body: {
      success: boolean;
      data?: { user: { role: Role } };
      error?: { message: string };
    };
    try {
      body = await response.json();
    } catch {
      setMessage({
        kind: "error",
        text: "The server returned an unexpected response. Please try again.",
      });
      setPending(false);
      return;
    }

    if (!response.ok || !body.success) {
      setMessage({
        kind: "error",
        text: body.error?.message ?? "This role change could not be completed.",
      });
      setPending(false);
      return;
    }
    setRole(body.data!.user.role);
    setMessage({ kind: "success", text: `Role updated to ${roleLabel[nextRole]}.` });
    setPending(false);
  }

  return (
    <div className="flex flex-col gap-1.5">
      <select
        aria-label={`Change role for ${userName}`}
        value={role}
        disabled={pending}
        onChange={(event) => handleChange(event.target.value as Role)}
        className={cn(
          "rounded-lg border border-border bg-canvas-raised py-1.5 pl-3 pr-7 text-sm text-ink focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-forest",
          pending && "cursor-not-allowed opacity-60",
        )}
      >
        {ROLE_OPTIONS.map((option) => (
          <option key={option.value} value={option.value}>
            {option.label}
          </option>
        ))}
      </select>
      <div role={message?.kind === "error" ? "alert" : "status"} aria-live="polite">
        {message && (
          <span
            className={cn(
              "text-xs font-medium",
              message.kind === "success" ? "text-forest" : "text-error",
            )}
          >
            {message.text}
          </span>
        )}
      </div>
    </div>
  );
}
