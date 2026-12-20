import Link from "next/link";
import { logoutAction } from "@/server/auth/logout-action";
import { dashboardPathForRole } from "@/lib/auth/dashboard-path";
import type { SafeUser } from "@/types/user";

const roleLabel: Record<SafeUser["role"], string> = {
  STUDENT: "Student",
  INSTRUCTOR: "Instructor",
  ADMIN: "Administrator",
};

export function AccountArea({ user }: { user: SafeUser | null }) {
  if (!user) {
    return (
      <div className="flex items-center gap-3">
        <Link
          href="/login"
          className="font-medium text-ink-muted transition-colors hover:text-forest focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-forest"
        >
          Sign in
        </Link>
        <Link
          href="/register"
          className="rounded-lg bg-forest px-4 py-2 font-semibold text-canvas-raised transition-colors hover:bg-forest-dark focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-forest"
        >
          Create account
        </Link>
      </div>
    );
  }

  const destination = user.role === "ADMIN" ? "/admin" : dashboardPathForRole(user.role);
  const destinationLabel = user.role === "ADMIN" ? "Admin" : "Dashboard";

  return (
    <div className="flex items-center gap-4">
      <div className="flex max-w-40 flex-col items-end leading-tight">
        <span className="w-full truncate text-right text-sm font-semibold text-ink">
          {user.name}
        </span>
        <span className="text-xs text-ink-muted">{roleLabel[user.role]}</span>
      </div>
      <Link
        href={destination}
        className="font-medium text-ink-muted transition-colors hover:text-forest focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-forest"
      >
        {destinationLabel}
      </Link>
      <form action={logoutAction}>
        <button
          type="submit"
          className="rounded-lg border border-border px-3 py-2 text-sm font-medium text-ink-muted transition-colors hover:border-forest hover:text-forest focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-forest"
        >
          Sign out
        </button>
      </form>
    </div>
  );
}
