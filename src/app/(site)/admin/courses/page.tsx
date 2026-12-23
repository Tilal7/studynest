import type { Metadata } from "next";
import Link from "next/link";
import { Role } from "@prisma/client";
import { requireRole } from "@/server/auth/current-user";
import {
  getCoursesForAdmin,
  type AdminCourseSummary,
} from "@/server/services/course-service";
import { DashboardShell } from "@/components/dashboard/dashboard-shell";
import { categoryMeta, levelLabel } from "@/lib/category-meta";
import { CategoryIcon } from "@/components/courses/category-icon";
import { CourseStatusBadge } from "@/components/courses/course-status-badge";
import { formatPriceCents } from "@/lib/money";

export const metadata: Metadata = { title: "Manage Courses — StudyNest" };
export const dynamic = "force-dynamic";

export default async function AdminCoursesPage() {
  const user = await requireRole(Role.ADMIN);
  const courses = await getCoursesForAdmin();
  const publishedCount = courses.filter((c) => c.status === "PUBLISHED").length;

  return (
    <DashboardShell user={user} title="Manage courses">
      <div className="mb-8 grid grid-cols-3 gap-4 sm:max-w-md">
        <Stat label="Total" value={courses.length} />
        <Stat label="Published" value={publishedCount} />
        <Stat label="Drafts" value={courses.length - publishedCount} />
      </div>

      {courses.length === 0 ? (
        <p className="rounded-xl border border-dashed border-border bg-canvas-raised px-6 py-16 text-center text-ink-muted">
          No courses have been created yet.
        </p>
      ) : (
        <div className="grid grid-cols-1 gap-5 sm:grid-cols-2 lg:grid-cols-3">
          {courses.map((course) => (
            <AdminCourseCard key={course.id} course={course} />
          ))}
        </div>
      )}
    </DashboardShell>
  );
}

function Stat({ label, value }: { label: string; value: number }) {
  return (
    <div className="rounded-xl border border-border bg-canvas-raised p-4 text-center">
      <div className="font-heading text-2xl font-bold text-forest">{value}</div>
      <div className="mt-1 text-xs text-ink-muted">{label}</div>
    </div>
  );
}

function AdminCourseCard({ course }: { course: AdminCourseSummary }) {
  const meta = categoryMeta[course.category];

  return (
    <article className="flex flex-col gap-4 rounded-xl border border-border bg-canvas-raised p-5 shadow-sm">
      <div className="flex items-center justify-between gap-2">
        <div className="flex items-center gap-2">
          <span style={{ color: meta.accent }}>
            <CategoryIcon category={course.category} className="h-4 w-4" />
          </span>
          <span className="text-sm font-semibold" style={{ color: meta.accent }}>
            {meta.label}
          </span>
          <span className="text-xs text-ink-muted">· {levelLabel[course.level]}</span>
        </div>
        <CourseStatusBadge status={course.status} />
      </div>
      <h3 className="font-heading text-lg font-bold leading-snug text-ink">
        {course.title}
      </h3>
      <p className="text-sm text-ink-muted">by {course.instructorName}</p>
      <div className="flex items-center justify-between border-t border-border pt-4 text-sm">
        <span className="text-ink-muted">
          {course.lessonCount} {course.lessonCount === 1 ? "lesson" : "lessons"}
        </span>
        <span className="text-ink-muted">
          {course.enrollmentCount} {course.enrollmentCount === 1 ? "student" : "students"}
        </span>
      </div>
      <div className="font-heading text-base font-bold text-forest">
        {formatPriceCents(course.priceCents)}
      </div>
      <Link
        href={`/dashboard/courses/${course.slug}/edit`}
        className="inline-flex items-center justify-center rounded-lg border border-border px-4 py-2 text-sm font-semibold text-ink transition-colors hover:border-forest/50"
      >
        Manage course
      </Link>
    </article>
  );
}
