import type { Metadata } from "next";
import Link from "next/link";
import { notFound, redirect } from "next/navigation";
import { getCurrentUser } from "@/server/auth/current-user";
import { getCourseForManagement } from "@/server/services/course-service";
import { getLessonForManagement } from "@/server/services/lesson-service";
import { ServiceError } from "@/lib/api/service-error";
import { DashboardShell } from "@/components/dashboard/dashboard-shell";
import { EditLessonForm } from "./edit-lesson-form";

export const metadata: Metadata = { title: "Edit Lesson — StudyNest" };
export const dynamic = "force-dynamic";

export default async function EditLessonPage({
  params,
}: {
  params: Promise<{ slug: string; lessonId: string }>;
}) {
  const { slug, lessonId } = await params;
  const user = await getCurrentUser();
  if (!user) redirect("/login");

  let course;
  let lesson;
  try {
    course = await getCourseForManagement(user, slug);
    lesson = await getLessonForManagement(user, slug, lessonId);
  } catch (caught) {
    if (
      caught instanceof ServiceError &&
      (caught.code === "COURSE_NOT_FOUND" || caught.code === "LESSON_NOT_FOUND")
    ) {
      notFound();
    }
    if (caught instanceof ServiceError && caught.code === "FORBIDDEN")
      redirect("/unauthorized");
    throw caught;
  }

  return (
    <DashboardShell user={user} title={`Edit lesson — ${course.title}`}>
      <Link
        href={`/dashboard/courses/${slug}/edit`}
        className="mb-6 inline-block text-sm font-medium text-forest hover:underline"
      >
        ← Back to {course.title}
      </Link>
      <div className="max-w-2xl rounded-xl border border-border bg-canvas-raised p-6 sm:p-8">
        <EditLessonForm slug={slug} lesson={lesson} />
      </div>
    </DashboardShell>
  );
}
