import Link from "next/link";
import type { Metadata } from "next";
import { Role } from "@prisma/client";
import { requireRole } from "@/server/auth/current-user";
import {
  getEnrollmentsForStudent,
  type StudentEnrollmentSummary,
} from "@/server/services/enrollment-service";
import { getNextIncompleteLessonId } from "@/server/services/lesson-service";
import { calculateAverageProgress } from "@/server/services/progress";
import { DashboardShell } from "@/components/dashboard/dashboard-shell";
import { ProgressBar } from "@/components/dashboard/progress-bar";
import { categoryMeta, levelLabel } from "@/lib/category-meta";
import { CategoryIcon } from "@/components/courses/category-icon";
import { CourseCoverImage } from "@/components/courses/course-cover-image";

export const metadata: Metadata = { title: "My Learning — StudyNest" };
// This page reads the session cookie via requireRole(), which already
// makes Next.js render it dynamically - stated explicitly so a future
// edit can't accidentally reintroduce static caching of per-user data.
export const dynamic = "force-dynamic";

type EnrollmentWithNext = StudentEnrollmentSummary & { nextLessonId: string | null };

export default async function StudentDashboardPage() {
  const user = await requireRole(Role.STUDENT);
  const enrollments = await getEnrollmentsForStudent(user.id);

  if (enrollments.length === 0) {
    return (
      <DashboardShell user={user} title="My Learning">
        <EmptyState />
      </DashboardShell>
    );
  }

  // One small query per enrolled course to find its "continue" target -
  // unlike the completed-lesson counts above (which are grouped into a
  // single query), there is no cheap batched way to compute "first
  // not-yet-completed lesson, in this course's own position order" across
  // many different courses at once. Student enrolment counts are small in
  // practice, so this stays a bounded, not an unbounded, cost.
  const withNext: EnrollmentWithNext[] = await Promise.all(
    enrollments.map(async (enrollment) => ({
      ...enrollment,
      nextLessonId: await getNextIncompleteLessonId(enrollment.id, enrollment.course.id),
    })),
  );

  const lessonsCompletedCount = enrollments.reduce(
    (total, enrollment) => total + enrollment.completedLessonCount,
    0,
  );
  const averageProgress = calculateAverageProgress(enrollments.map((e) => e.progress));

  const inProgress = withNext.filter((e) => e.progress > 0 && e.progress < 100);
  const rest = withNext.filter((e) => !(e.progress > 0 && e.progress < 100));

  return (
    <DashboardShell user={user} title="My Learning">
      <div className="mb-8 grid grid-cols-1 gap-4 sm:grid-cols-3">
        <StatCard label="Enrolled courses" value={enrollments.length} />
        <StatCard label="Lessons completed" value={lessonsCompletedCount} />
        <StatCard label="Average progress" value={`${averageProgress}%`} />
      </div>

      {inProgress.length > 0 && (
        <section className="mb-10">
          <h2 className="mb-4 font-heading text-lg font-bold text-ink">
            Continue learning
          </h2>
          <div className="grid grid-cols-1 gap-5 sm:grid-cols-2 lg:grid-cols-3">
            {inProgress.map((enrollment) => (
              <EnrollmentCard key={enrollment.id} enrollment={enrollment} />
            ))}
          </div>
        </section>
      )}

      {rest.length > 0 && (
        <section>
          {inProgress.length > 0 && (
            <h2 className="mb-4 font-heading text-lg font-bold text-ink">Your courses</h2>
          )}
          <div className="grid grid-cols-1 gap-5 sm:grid-cols-2 lg:grid-cols-3">
            {rest.map((enrollment) => (
              <EnrollmentCard key={enrollment.id} enrollment={enrollment} />
            ))}
          </div>
        </section>
      )}
    </DashboardShell>
  );
}

function StatCard({ label, value }: { label: string; value: string | number }) {
  return (
    <div className="rounded-xl border border-border bg-canvas-raised p-5">
      <p className="text-sm text-ink-muted">{label}</p>
      <p className="mt-1 font-heading text-2xl font-bold text-ink">{value}</p>
    </div>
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

function EnrollmentCard({ enrollment }: { enrollment: EnrollmentWithNext }) {
  const meta = categoryMeta[enrollment.course.category];
  const hasLessons = enrollment.course.lessonCount > 0;
  const isComplete = hasLessons && enrollment.progress >= 100;

  return (
    <article className="flex flex-col gap-4 overflow-hidden rounded-xl border border-border bg-canvas-raised shadow-sm">
      <CourseCoverImage
        slug={enrollment.course.slug}
        cover={enrollment.course.cover}
        category={enrollment.course.category}
      />
      <div className="flex flex-col gap-4 px-5 pb-5">
        <div className="flex items-center justify-between gap-2">
          <div className="flex items-center gap-2">
            <span style={{ color: meta.accent }}>
              <CategoryIcon category={enrollment.course.category} className="h-4 w-4" />
            </span>
            <span className="text-sm font-semibold" style={{ color: meta.accent }}>
              {meta.label}
            </span>
          </div>
          {isComplete && (
            <span className="rounded-full bg-forest/10 px-2.5 py-1 text-xs font-semibold text-forest">
              Completed
            </span>
          )}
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
            {enrollment.progress}% complete · {enrollment.completedLessonCount}/
            {enrollment.course.lessonCount} lessons
          </span>
        </div>
        {hasLessons && enrollment.nextLessonId ? (
          <Link
            href={`/learn/${enrollment.course.slug}/${enrollment.nextLessonId}`}
            className="inline-flex items-center justify-center rounded-lg bg-forest px-4 py-2.5 text-sm font-semibold text-canvas-raised transition-colors hover:bg-forest-dark"
          >
            {isComplete
              ? "Review course"
              : enrollment.completedLessonCount > 0
                ? "Continue learning"
                : "Start learning"}
          </Link>
        ) : (
          <p className="text-sm text-ink-muted">
            This course doesn&apos;t have any lessons yet.
          </p>
        )}
      </div>
    </article>
  );
}
