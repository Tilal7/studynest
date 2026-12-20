import Link from "next/link";
import type { Metadata } from "next";
import { Role } from "@prisma/client";
import { requireRole } from "@/server/auth/current-user";
import {
  getEnrollmentsForStudent,
  type StudentEnrollmentSummary,
} from "@/server/services/enrollment-service";
import { DashboardShell } from "@/components/dashboard/dashboard-shell";
import { ProgressBar } from "@/components/dashboard/progress-bar";
import { categoryMeta, levelLabel } from "@/lib/category-meta";
import { CategoryIcon } from "@/components/courses/category-icon";

export const metadata: Metadata = { title: "My Learning — StudyNest" };
// This page reads the session cookie via requireRole(), which already
// makes Next.js render it dynamically - stated explicitly so a future
// edit can't accidentally reintroduce static caching of per-user data.
export const dynamic = "force-dynamic";

export default async function StudentDashboardPage() {
  const user = await requireRole(Role.STUDENT);
  const enrollments = await getEnrollmentsForStudent(user.id);

  return (
    <DashboardShell user={user} title="My Learning">
      {enrollments.length === 0 ? (
        <EmptyState />
      ) : (
        <div className="grid grid-cols-1 gap-5 sm:grid-cols-2 lg:grid-cols-3">
          {enrollments.map((enrollment) => (
            <EnrollmentCard key={enrollment.id} enrollment={enrollment} />
          ))}
        </div>
      )}
    </DashboardShell>
  );
}

function EmptyState() {
  return (
    <div className="rounded-xl border border-dashed border-border bg-canvas-raised px-6 py-16 text-center">
      <p className="font-heading text-lg font-semibold text-ink">
        You haven&apos;t enrolled in any courses yet
      </p>
      <p className="mt-2 text-sm text-ink-muted">
        Browse the catalogue to find something to learn next.
      </p>
      <Link
        href="/#catalogue"
        className="mt-6 inline-flex items-center rounded-lg bg-forest px-5 py-2.5 font-semibold text-canvas-raised transition-colors hover:bg-forest-dark"
      >
        Browse courses
      </Link>
    </div>
  );
}

function EnrollmentCard({ enrollment }: { enrollment: StudentEnrollmentSummary }) {
  const meta = categoryMeta[enrollment.course.category];

  return (
    <article className="flex flex-col gap-4 rounded-xl border border-border bg-canvas-raised p-5 shadow-sm">
      <div className="flex items-center gap-2">
        <span style={{ color: meta.accent }}>
          <CategoryIcon category={enrollment.course.category} className="h-4 w-4" />
        </span>
        <span className="text-sm font-semibold" style={{ color: meta.accent }}>
          {meta.label}
        </span>
      </div>
      <div>
        <h3 className="font-heading text-lg font-bold leading-snug text-ink">
          {enrollment.course.title}
        </h3>
        <p className="mt-1 text-sm text-ink-muted">
          {enrollment.course.instructorName} · {levelLabel[enrollment.course.level]}
        </p>
      </div>
      <div className="flex flex-col gap-2">
        <ProgressBar value={enrollment.progress} />
        <span className="text-sm font-medium text-ink">
          {enrollment.progress}% complete
        </span>
      </div>
    </article>
  );
}
