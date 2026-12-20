import type { ReactNode } from "react";
import type { SafeUser } from "@/types/user";
import { ProtectedContentGuard } from "@/components/auth/protected-content-guard";

const roleLabel: Record<SafeUser["role"], string> = {
  STUDENT: "Student",
  INSTRUCTOR: "Instructor",
  ADMIN: "Administrator",
};

export function DashboardShell({
  user,
  title,
  children,
}: {
  user: SafeUser;
  title: string;
  children: ReactNode;
}) {
  return (
    <ProtectedContentGuard>
      <div className="mx-auto max-w-6xl px-6 py-12">
        <div className="mb-8 flex flex-col gap-1">
          <span className="text-xs font-semibold uppercase tracking-wide text-ink-muted">
            {roleLabel[user.role]}
          </span>
          <h1 className="font-heading text-2xl font-bold text-ink sm:text-3xl">
            {title}
          </h1>
          <p className="text-ink-muted">Welcome back, {user.name}.</p>
        </div>
        {children}
      </div>
    </ProtectedContentGuard>
  );
}
