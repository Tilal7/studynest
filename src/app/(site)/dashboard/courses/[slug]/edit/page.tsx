import type { Metadata } from "next";
import { notFound, redirect } from "next/navigation";
import { getCurrentUser } from "@/server/auth/current-user";
import { getCourseForManagement } from "@/server/services/course-service";
import { getLessonsForActor, type LessonDTO } from "@/server/services/lesson-service";
import { ServiceError } from "@/lib/api/service-error";
import { DashboardShell } from "@/components/dashboard/dashboard-shell";
import { CourseStatusBadge } from "@/components/courses/course-status-badge";
import { CourseCoverUpload } from "@/components/courses/course-cover-upload";
import { SubmitButton } from "@/components/auth/submit-button";
import { ConfirmSubmitButton } from "@/components/courses/confirm-submit-button";
import { setPublicationAction, deleteCourseAction } from "../../actions";
import { EditCourseForm } from "./edit-course-form";
import { LessonList } from "./lesson-list";
import { AddLessonForm } from "./add-lesson-form";

export const metadata: Metadata = { title: "Edit Course — StudyNest" };
export const dynamic = "force-dynamic";

export default async function EditCoursePage({
  params,
  searchParams,
}: {
  params: Promise<{ slug: string }>;
  searchParams: Promise<{ error?: string }>;
}) {
  const { slug } = await params;
  const { error } = await searchParams;
  const user = await getCurrentUser();
  if (!user) redirect("/login");

  let course;
  try {
    course = await getCourseForManagement(user, slug);
  } catch (caught) {
    if (caught instanceof ServiceError && caught.code === "COURSE_NOT_FOUND") notFound();
    if (caught instanceof ServiceError && caught.code === "FORBIDDEN")
      redirect("/unauthorized");
    throw caught;
  }

  const { lessons, full } = await getLessonsForActor(slug, user);
  const fullLessons = full ? (lessons as LessonDTO[]) : [];

  return (
    <DashboardShell user={user} title={course.title}>
      <div className="mb-6 flex flex-wrap items-center gap-3">
        <CourseStatusBadge status={course.status} />
        <span className="text-sm text-ink-muted">/{course.slug}</span>
      </div>

      {error && (
        <div
          role="alert"
          className="mb-6 rounded-lg border border-error/30 bg-error-soft px-4 py-3 text-sm font-medium text-error"
        >
          {decodeURIComponent(error)}
        </div>
      )}

      <div className="grid grid-cols-1 gap-8 lg:grid-cols-[2fr_1fr]">
        <div className="flex flex-col gap-8">
          <section className="rounded-xl border border-border bg-canvas-raised p-6 sm:p-8">
            <h2 className="mb-5 font-heading text-lg font-bold text-ink">
              Course details
            </h2>
            <EditCourseForm course={course} />
          </section>

          <section className="rounded-xl border border-border bg-canvas-raised p-6 sm:p-8">
            <CourseCoverUpload
              slug={course.slug}
              initialCover={course.cover}
              category={course.category}
            />
          </section>

          <section>
            <h2 className="mb-4 font-heading text-lg font-bold text-ink">
              Curriculum ({fullLessons.length}{" "}
              {fullLessons.length === 1 ? "lesson" : "lessons"})
            </h2>
            <div className="flex flex-col gap-5">
              <LessonList slug={course.slug} lessons={fullLessons} />
              <AddLessonForm slug={course.slug} />
            </div>
          </section>
        </div>

        <aside className="flex flex-col gap-4">
          <div className="rounded-xl border border-border bg-canvas-raised p-5">
            <h2 className="font-heading text-base font-bold text-ink">Publication</h2>
            <p className="mt-2 text-sm text-ink-muted">
              {course.status === "PUBLISHED"
                ? "This course is live on the public catalogue."
                : "This course is a draft - only you (and administrators) can see it."}
            </p>
            <form action={setPublicationAction} className="mt-4">
              <input type="hidden" name="slug" value={course.slug} />
              <input
                type="hidden"
                name="action"
                value={course.status === "PUBLISHED" ? "UNPUBLISH" : "PUBLISH"}
              />
              <SubmitButton
                pendingLabel={
                  course.status === "PUBLISHED" ? "Unpublishing…" : "Publishing…"
                }
              >
                {course.status === "PUBLISHED" ? "Unpublish" : "Publish"}
              </SubmitButton>
            </form>
          </div>

          <div className="rounded-xl border border-error/20 bg-canvas-raised p-5">
            <h2 className="font-heading text-base font-bold text-ink">
              Delete this course
            </h2>
            <p className="mt-2 text-sm text-ink-muted">
              Permanently deletes this course, its {fullLessons.length}{" "}
              {fullLessons.length === 1 ? "lesson" : "lessons"}, and removes any student
              enrolment records (including their progress). This cannot be undone.
            </p>
            <form action={deleteCourseAction} className="mt-4">
              <input type="hidden" name="slug" value={course.slug} />
              <ConfirmSubmitButton
                confirmMessage={`Permanently delete "${course.title}" and all of its lessons? Student enrolment records for this course will also be removed. This cannot be undone.`}
              >
                Delete course
              </ConfirmSubmitButton>
            </form>
          </div>
        </aside>
      </div>
    </DashboardShell>
  );
}
