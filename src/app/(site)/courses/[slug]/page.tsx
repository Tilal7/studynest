import type { Metadata } from "next";
import Link from "next/link";
import { notFound } from "next/navigation";
import { getCurrentUser } from "@/server/auth/current-user";
import { getCourseForActor } from "@/server/services/course-service";
import { getLessonsForActor } from "@/server/services/lesson-service";
import { ServiceError } from "@/lib/api/service-error";
import { categoryMeta, levelLabel } from "@/lib/category-meta";
import { CategoryIcon } from "@/components/courses/category-icon";
import { CourseStatusBadge } from "@/components/courses/course-status-badge";
import { formatPriceCents } from "@/lib/money";

type RouteParams = { params: Promise<{ slug: string }> };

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

export default async function CourseDetailPage({ params }: RouteParams) {
  const { slug } = await params;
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

      <section className="mt-10">
        <h2 className="font-heading text-xl font-bold text-ink">Curriculum</h2>
        {outline.length === 0 ? (
          <p className="mt-3 text-sm text-ink-muted">
            This course doesn&apos;t have any lessons yet.
          </p>
        ) : (
          <ol className="mt-4 flex flex-col gap-2">
            {outline.map((lesson) => (
              <li
                key={lesson.id}
                className="flex items-center gap-3 rounded-lg border border-border bg-canvas-raised px-4 py-3"
              >
                <span className="flex h-6 w-6 shrink-0 items-center justify-center rounded-full bg-forest/10 text-xs font-bold text-forest">
                  {lesson.position}
                </span>
                <span className="font-medium text-ink">{lesson.title}</span>
              </li>
            ))}
          </ol>
        )}
        <p className="mt-4 text-sm text-ink-muted">
          Full lesson content is available to enrolled students - enrolment is coming in a
          future update.
        </p>
      </section>
    </div>
  );
}
