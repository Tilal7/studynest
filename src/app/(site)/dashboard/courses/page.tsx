import type { Metadata } from "next";
import Link from "next/link";
import { Role } from "@prisma/client";
import { requireRole } from "@/server/auth/current-user";
import {
  getCoursesForInstructor,
  type InstructorCourseSummary,
} from "@/server/services/course-service";
import { DashboardShell } from "@/components/dashboard/dashboard-shell";
import { categoryMeta, levelLabel } from "@/lib/category-meta";
import { CategoryIcon } from "@/components/courses/category-icon";
import { CourseCoverImage } from "@/components/courses/course-cover-image";
import { CourseStatusBadge } from "@/components/courses/course-status-badge";
import { formatPriceCents } from "@/lib/money";

export const metadata: Metadata = { title: "My Courses — StudyNest" };
export const dynamic = "force-dynamic";

export default async function InstructorDashboardPage({
  searchParams,
}: {
  searchParams: Promise<{ deleted?: string }>;
}) {
  const user = await requireRole(Role.INSTRUCTOR);
  const { deleted } = await searchParams;
  const courses = await getCoursesForInstructor(user.id);

  const publishedCount = courses.filter((c) => c.status === "PUBLISHED").length;
  const draftCount = courses.length - publishedCount;

  return (
    <DashboardShell user={user} title="My Courses">
      {deleted && (
        <div
          role="status"
          className="mb-6 rounded-lg border border-forest/30 bg-forest/5 px-4 py-3 text-sm font-medium text-forest"
        >
          Course deleted.
        </div>
      )}

      <div className="mb-8 grid grid-cols-3 gap-4 sm:max-w-md">
        <Stat label="Total" value={courses.length} />
        <Stat label="Published" value={publishedCount} />
        <Stat label="Drafts" value={draftCount} />
      </div>

      <div className="mb-6">
        <Link
          href="/dashboard/courses/new"
          className="inline-flex items-center justify-center rounded-lg bg-forest px-5 py-2.5 text-sm font-semibold text-canvas-raised transition-colors hover:bg-forest-dark focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-forest"
        >
          Create course
        </Link>
      </div>

      {courses.length === 0 ? (
        <EmptyState />
      ) : (
        <div className="grid grid-cols-1 gap-5 sm:grid-cols-2 lg:grid-cols-3">
          {courses.map((course) => (
            <InstructorCourseCard key={course.id} course={course} />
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

function EmptyState() {
  return (
    <div className="rounded-xl border border-dashed border-border bg-canvas-raised px-6 py-16 text-center">
      <p className="font-heading text-lg font-semibold text-ink">
        You don&apos;t have any courses yet
      </p>
      <p className="mt-2 text-sm text-ink-muted">
        Create your first course - it starts as a draft only you can see.
      </p>
    </div>
  );
}

function InstructorCourseCard({ course }: { course: InstructorCourseSummary }) {
  const meta = categoryMeta[course.category];

  return (
    <article className="flex flex-col gap-4 overflow-hidden rounded-xl border border-border bg-canvas-raised shadow-sm">
      <CourseCoverImage
        slug={course.slug}
        cover={course.cover}
        category={course.category}
      />
      <div className="flex flex-col gap-4 px-5 pb-5">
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
        <div className="flex items-center justify-between border-t border-border pt-4 text-sm">
          <span className="text-ink-muted">
            {course.lessonCount} {course.lessonCount === 1 ? "lesson" : "lessons"}
          </span>
          <span className="text-ink-muted">
            {course.enrollmentCount}{" "}
            {course.enrollmentCount === 1 ? "student" : "students"}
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
      </div>
    </article>
  );
}
