import type { Metadata } from "next";
import Link from "next/link";
import { notFound } from "next/navigation";
import { getCurrentUser } from "@/server/auth/current-user";
import { getCourseForActor } from "@/server/services/course-service";
import {
  getLessonsForActor,
  getNextIncompleteLessonId,
} from "@/server/services/lesson-service";
import {
  getStudentEnrollmentStatus,
  type EnrollmentStatus,
} from "@/server/services/enrollment-service";
import { getCompletedLessonIds } from "@/server/services/completion-service";
import { ServiceError } from "@/lib/api/service-error";
import { categoryMeta, levelLabel } from "@/lib/category-meta";
import { CategoryIcon } from "@/components/courses/category-icon";
import { CourseCoverImage } from "@/components/courses/course-cover-image";
import { CourseStatusBadge } from "@/components/courses/course-status-badge";
import { ProgressBar } from "@/components/dashboard/progress-bar";
import { formatPriceCents } from "@/lib/money";
import { FormError } from "@/components/auth/form-error";
import { SubmitButton } from "@/components/auth/submit-button";
import { cn } from "@/lib/cn";
import { enrollAction } from "./actions";

type RouteParams = {
  params: Promise<{ slug: string }>;
  searchParams: Promise<{ enrolled?: string; error?: string }>;
};

export async function generateMetadata({ params }: RouteParams): Promise<Metadata> {
  const { slug } = await params;
  const user = await getCurrentUser();
  try {
    const course = await getCourseForActor(slug, user);
    return { title: `${course.title} — StudyNest` };
  } catch {
    return { title: "Course — StudyNest" };
  }
}

export const dynamic = "force-dynamic";

export default async function CourseDetailPage({ params, searchParams }: RouteParams) {
  const { slug } = await params;
  const { enrolled, error: errorMessage } = await searchParams;
  const user = await getCurrentUser();

  let course;
  try {
    course = await getCourseForActor(slug, user);
  } catch (error) {
    if (error instanceof ServiceError && error.code === "COURSE_NOT_FOUND") notFound();
    throw error;
  }

  const { lessons } = await getLessonsForActor(slug, user);
  const outline = lessons
    .map((lesson) => ({ id: lesson.id, title: lesson.title, position: lesson.position }))
    .sort((a, b) => a.position - b.position);

  const isOwnerOrAdmin =
    !!user &&
    (user.role === "ADMIN" ||
      (user.role === "INSTRUCTOR" && user.id === course.instructorId));
  const isStudent = !!user && user.role === "STUDENT";

  const enrollmentStatus = isStudent
    ? await getStudentEnrollmentStatus(user!.id, course.id, course.lessonCount)
    : null;

  const completedIds = enrollmentStatus
    ? await getCompletedLessonIds(enrollmentStatus.enrollmentId)
    : new Set<string>();

  const nextLessonId = enrollmentStatus
    ? await getNextIncompleteLessonId(enrollmentStatus.enrollmentId, course.id)
    : null;

  const canOpenLessons = isOwnerOrAdmin || !!enrollmentStatus;
  const meta = categoryMeta[course.category];

  return (
    <div className="mx-auto max-w-4xl px-6 py-12">
      {isOwnerOrAdmin && course.status === "DRAFT" && (
        <div className="mb-6 flex flex-wrap items-center justify-between gap-3 rounded-lg border border-amber/40 bg-amber/10 px-4 py-3 text-sm text-amber-dark">
          <span>
            This course is a draft - only you and administrators can see this page.
          </span>
          <Link
            href={`/dashboard/courses/${course.slug}/edit`}
            className="font-semibold underline underline-offset-2"
          >
            Manage course
          </Link>
        </div>
      )}

      <div className="mb-6 overflow-hidden rounded-xl border border-border">
        <CourseCoverImage
          slug={course.slug}
          cover={course.cover}
          category={course.category}
        />
      </div>

      <div className="mb-6 flex items-center gap-3">
        <span
          className="flex h-10 w-10 shrink-0 items-center justify-center rounded-lg"
          style={{ backgroundColor: meta.accentSoft, color: meta.accent }}
        >
          <CategoryIcon category={course.category} className="h-5 w-5" />
        </span>
        <div className="flex flex-col">
          <span className="text-sm font-semibold" style={{ color: meta.accent }}>
            {meta.label}
          </span>
          <span className="text-xs text-ink-muted">{levelLabel[course.level]}</span>
        </div>
        {isOwnerOrAdmin && <CourseStatusBadge status={course.status} />}
      </div>

      <h1 className="font-heading text-3xl font-bold text-ink sm:text-4xl">
        {course.title}
      </h1>
      <p className="mt-2 text-ink-muted">Taught by {course.instructorName}</p>

      <div className="mt-6 flex flex-wrap items-center gap-4">
        <span className="font-heading text-2xl font-bold text-forest">
          {formatPriceCents(course.priceCents)}
        </span>
        <span className="text-sm text-ink-muted">
          {course.lessonCount} {course.lessonCount === 1 ? "lesson" : "lessons"}
        </span>
      </div>

      <p className="mt-8 whitespace-pre-line leading-relaxed text-ink">
        {course.description}
      </p>

      <section className="mt-10 rounded-xl border border-border bg-canvas-raised p-6">
        {isOwnerOrAdmin ? (
          <PreviewPanel slug={course.slug} firstLessonId={outline[0]?.id ?? null} />
        ) : isStudent ? (
          enrollmentStatus ? (
            <EnrolledPanel
              slug={course.slug}
              status={enrollmentStatus}
              nextLessonId={nextLessonId}
              justEnrolled={enrolled === "1"}
            />
          ) : (
            <EnrollPanel
              slug={course.slug}
              priceCents={course.priceCents}
              errorMessage={errorMessage}
            />
          )
        ) : (
          <GuestPanel priceCents={course.priceCents} />
        )}
      </section>

      <section className="mt-10">
        <h2 className="font-heading text-xl font-bold text-ink">Curriculum</h2>
        {outline.length === 0 ? (
          <p className="mt-3 text-sm text-ink-muted">
            This course doesn&apos;t have any lessons yet.
          </p>
        ) : (
          <ol className="mt-4 flex flex-col gap-2">
            {outline.map((lesson) => {
              const completed = completedIds.has(lesson.id);
              const marker = (
                <span
                  aria-hidden="true"
                  className={cn(
                    "flex h-6 w-6 shrink-0 items-center justify-center rounded-full text-xs font-bold",
                    completed
                      ? "bg-forest text-canvas-raised"
                      : "bg-forest/10 text-forest",
                  )}
                >
                  {completed ? "✓" : lesson.position}
                </span>
              );

              return (
                <li key={lesson.id}>
                  {canOpenLessons ? (
                    <Link
                      href={`/learn/${course.slug}/${lesson.id}`}
                      className="flex items-center gap-3 rounded-lg border border-border bg-canvas-raised px-4 py-3 transition-colors hover:border-forest/40"
                    >
                      {marker}
                      <span className="font-medium text-ink">{lesson.title}</span>
                      {completed && <span className="sr-only">(completed)</span>}
                    </Link>
                  ) : (
                    <div className="flex items-center gap-3 rounded-lg border border-border bg-canvas-raised px-4 py-3 opacity-80">
                      {marker}
                      <span className="font-medium text-ink">{lesson.title}</span>
                    </div>
                  )}
                </li>
              );
            })}
          </ol>
        )}
        {!canOpenLessons && outline.length > 0 && (
          <p className="mt-4 text-sm text-ink-muted">
            {isStudent
              ? "Enrol above to unlock full lesson content."
              : "Log in as a student and enrol to unlock full lesson content."}
          </p>
        )}
      </section>
    </div>
  );
}

function GuestPanel({ priceCents }: { priceCents: number }) {
  return (
    <div className="flex flex-col items-start gap-3 sm:flex-row sm:items-center sm:justify-between">
      <p className="text-sm text-ink-muted">
        {priceCents === 0
          ? "Free to enrol."
          : `${formatPriceCents(priceCents)} — no real payment is collected for this demo.`}{" "}
        Log in as a student to get started.
      </p>
      <Link
        href="/login"
        className="inline-flex shrink-0 items-center rounded-lg bg-forest px-5 py-2.5 font-semibold text-canvas-raised transition-colors hover:bg-forest-dark"
      >
        Log in to enrol
      </Link>
    </div>
  );
}

function EnrollPanel({
  slug,
  priceCents,
  errorMessage,
}: {
  slug: string;
  priceCents: number;
  errorMessage?: string;
}) {
  return (
    <form action={enrollAction} className="flex flex-col gap-3">
      <input type="hidden" name="slug" value={slug} />
      <FormError message={errorMessage} />
      <div className="flex flex-col items-start gap-3 sm:flex-row sm:items-center sm:justify-between">
        <p className="text-sm text-ink-muted">
          {priceCents === 0
            ? "This course is free."
            : "No real payment is collected — enrolment is instant."}
        </p>
        <div className="sm:w-auto">
          <SubmitButton pendingLabel="Enrolling…">
            {priceCents === 0
              ? "Enrol for free"
              : `Enrol — ${formatPriceCents(priceCents)}`}
          </SubmitButton>
        </div>
      </div>
    </form>
  );
}

function EnrolledPanel({
  slug,
  status,
  nextLessonId,
  justEnrolled,
}: {
  slug: string;
  status: NonNullable<EnrollmentStatus>;
  nextLessonId: string | null;
  justEnrolled: boolean;
}) {
  const isComplete = status.progress >= 100 && status.totalLessonCount > 0;
  return (
    <div className="flex flex-col gap-4">
      {justEnrolled && (
        <div
          role="status"
          className="rounded-lg border border-forest/30 bg-forest/10 px-4 py-3 text-sm font-medium text-forest"
        >
          You&apos;re enrolled! Start learning below.
        </div>
      )}
      <div className="flex flex-col gap-2">
        <ProgressBar value={status.progress} />
        <span className="text-sm font-medium text-ink">
          {status.progress}% complete · {status.completedLessonCount}/
          {status.totalLessonCount} lessons
        </span>
      </div>
      {status.totalLessonCount === 0 ? (
        <p className="text-sm text-ink-muted">
          This course doesn&apos;t have any lessons yet — check back soon.
        </p>
      ) : (
        <Link
          href={`/learn/${slug}/${nextLessonId}`}
          className="inline-flex w-full items-center justify-center rounded-lg bg-forest px-6 py-3 font-semibold text-canvas-raised transition-colors hover:bg-forest-dark sm:w-auto"
        >
          {isComplete ? "Review course" : "Continue learning"}
        </Link>
      )}
    </div>
  );
}

function PreviewPanel({
  slug,
  firstLessonId,
}: {
  slug: string;
  firstLessonId: string | null;
}) {
  return (
    <div className="flex flex-col items-start gap-3 sm:flex-row sm:items-center sm:justify-between">
      <p className="text-sm text-ink-muted">
        You&apos;re previewing this course. Opening a lesson here never creates a student
        completion record.
      </p>
      {firstLessonId && (
        <Link
          href={`/learn/${slug}/${firstLessonId}`}
          className="inline-flex shrink-0 items-center rounded-lg border border-forest px-5 py-2.5 font-semibold text-forest transition-colors hover:bg-forest/10"
        >
          Preview lessons
        </Link>
      )}
    </div>
  );
}
