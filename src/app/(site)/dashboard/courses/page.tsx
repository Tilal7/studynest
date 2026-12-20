import type { Metadata } from "next";
import { Role } from "@prisma/client";
import { requireRole } from "@/server/auth/current-user";
import {
  getCoursesForInstructor,
  type InstructorCourseSummary,
} from "@/server/services/course-service";
import { DashboardShell } from "@/components/dashboard/dashboard-shell";
import { categoryMeta, levelLabel } from "@/lib/category-meta";
import { CategoryIcon } from "@/components/courses/category-icon";
import { formatPriceCents } from "@/lib/money";

export const metadata: Metadata = { title: "My Courses — StudyNest" };
export const dynamic = "force-dynamic";

export default async function InstructorDashboardPage() {
  const user = await requireRole(Role.INSTRUCTOR);
  const courses = await getCoursesForInstructor(user.id);

  return (
    <DashboardShell user={user} title="My Courses">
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

function EmptyState() {
  return (
    <div className="rounded-xl border border-dashed border-border bg-canvas-raised px-6 py-16 text-center">
      <p className="font-heading text-lg font-semibold text-ink">
        You don&apos;t have any courses yet
      </p>
      <p className="mt-2 text-sm text-ink-muted">
        Course creation is part of Day 3 - check back once that lands.
      </p>
    </div>
  );
}

function InstructorCourseCard({ course }: { course: InstructorCourseSummary }) {
  const meta = categoryMeta[course.category];

  return (
    <article className="flex flex-col gap-4 rounded-xl border border-border bg-canvas-raised p-5 shadow-sm">
      <div className="flex items-center gap-2">
        <span style={{ color: meta.accent }}>
          <CategoryIcon category={course.category} className="h-4 w-4" />
        </span>
        <span className="text-sm font-semibold" style={{ color: meta.accent }}>
          {meta.label}
        </span>
        <span className="text-xs text-ink-muted">· {levelLabel[course.level]}</span>
      </div>
      <h3 className="font-heading text-lg font-bold leading-snug text-ink">
        {course.title}
      </h3>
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
    </article>
  );
}
