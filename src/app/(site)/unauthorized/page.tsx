import Link from "next/link";
import type { Metadata } from "next";
import { getCurrentUser } from "@/server/auth/current-user";
import { dashboardPathForRole } from "@/lib/auth/dashboard-path";

export const metadata: Metadata = { title: "Access denied — StudyNest" };
export const dynamic = "force-dynamic";

export default async function UnauthorizedPage() {
  const user = await getCurrentUser();

  return (
    <div className="mx-auto flex min-h-[60vh] max-w-lg flex-col items-center justify-center px-6 text-center">
      <span className="text-xs font-semibold uppercase tracking-wide text-error">
        403 · Access denied
      </span>
      <h1 className="mt-3 font-heading text-2xl font-bold text-ink">
        You don&apos;t have access to this page
      </h1>
      <p className="mt-3 text-ink-muted">
        Your account doesn&apos;t have permission to view this. If you think this is a
        mistake, contact your administrator.
      </p>
      <Link
        href={user ? dashboardPathForRole(user.role) : "/"}
        className="mt-6 inline-flex items-center rounded-lg bg-forest px-5 py-2.5 font-semibold text-canvas-raised transition-colors hover:bg-forest-dark"
      >
        {user ? "Go to your dashboard" : "Go home"}
      </Link>
    </div>
  );
}
