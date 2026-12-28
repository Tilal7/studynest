import type { Metadata } from "next";
import Link from "next/link";
import { Role } from "@prisma/client";
import { requireRole } from "@/server/auth/current-user";
import {
  getCoursesForAdmin,
  type AdminCourseSummary,
} from "@/server/services/course-service";
import { DashboardShell } from "@/components/dashboard/dashboard-shell";
import { AdminNav } from "@/components/admin/admin-nav";
import { categoryMeta, levelLabel } from "@/lib/category-meta";
import { CategoryIcon } from "@/components/courses/category-icon";
import { CourseCoverImage } from "@/components/courses/course-cover-image";
import { CourseStatusBadge } from "@/components/courses/course-status-badge";
import { ConfirmSubmitButton } from "@/components/courses/confirm-submit-button";
import { SubmitButton } from "@/components/auth/submit-button";
import { formatPriceCents } from "@/lib/money";
import { formatDate } from "@/lib/format-date";
import { adminSetPublicationAction, adminDeleteCourseAction } from "./actions";

export const metadata: Metadata = { title: "Manage Courses — StudyNest" };
export const dynamic = "force-dynamic";

export default async function AdminCoursesPage({
  searchParams,
}: {
  searchParams: Promise<{ error?: string; published?: string; deleted?: string }>;
}) {
  const user = await requireRole(Role.ADMIN);
  const { error, published, deleted } = await searchParams;
  const courses = await getCoursesForAdmin();
  const publishedCount = courses.filter((c) => c.status === "PUBLISHED").length;

  return (
    <DashboardShell user={user} title="Manage courses">
      <AdminNav current="courses" />

      {error && (
        <div
          role="alert"
          className="mb-6 rounded-lg border border-error/30 bg-error-soft px-4 py-3 text-sm font-medium text-error"
        >
          {decodeURIComponent(error)}
        </div>
      )}
      {published !== undefined && (
        <div
          role="status"
          className="mb-6 rounded-lg border border-forest/30 bg-forest/10 px-4 py-3 text-sm font-medium text-forest"
        >
          Course {published === "1" ? "published" : "unpublished"}.
        </div>
      )}
      {deleted && (
        <div
          role="status"
          className="mb-6 rounded-lg border border-forest/30 bg-forest/10 px-4 py-3 text-sm font-medium text-forest"
        >
          Course deleted.
        </div>
      )}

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
        <div className="overflow-x-auto rounded-xl border border-border">
          <table className="w-full min-w-[920px] text-left text-sm">
            <thead className="border-b border-border bg-canvas-raised">
              <tr>
                <th scope="col" className="px-4 py-3 font-semibold text-ink">
                  Course
                </th>
                <th scope="col" className="px-4 py-3 font-semibold text-ink">
                  Instructor
                </th>
                <th scope="col" className="px-4 py-3 font-semibold text-ink">
                  Status
                </th>
                <th scope="col" className="px-4 py-3 font-semibold text-ink">
                  Lessons
                </th>
                <th scope="col" className="px-4 py-3 font-semibold text-ink">
                  Enrolled
                </th>
                <th scope="col" className="px-4 py-3 font-semibold text-ink">
                  Last updated
                </th>
                <th scope="col" className="px-4 py-3 font-semibold text-ink">
                  Actions
                </th>
              </tr>
            </thead>
            <tbody>
              {courses.map((course) => (
                <AdminCourseRow key={course.id} course={course} />
              ))}
            </tbody>
          </table>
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

function AdminCourseRow({ course }: { course: AdminCourseSummary }) {
  const meta = categoryMeta[course.category];
  const publishAction = course.status === "PUBLISHED" ? "UNPUBLISH" : "PUBLISH";

  return (
    <tr className="border-b border-border align-top last:border-0">
      <td className="px-4 py-3">
        <div className="flex items-start gap-3">
          <div className="w-20 shrink-0 overflow-hidden rounded-md border border-border">
            <CourseCoverImage
              slug={course.slug}
              cover={course.cover}
              category={course.category}
            />
          </div>
          <div className="min-w-0">
            <p className="truncate font-medium text-ink">{course.title}</p>
            <p className="mt-0.5 flex items-center gap-1 text-xs text-ink-muted">
              <span style={{ color: meta.accent }}>
                <CategoryIcon category={course.category} className="h-3.5 w-3.5" />
              </span>
              {meta.label} · {levelLabel[course.level]}
            </p>
            <p className="mt-0.5 text-xs text-ink-muted">
              {formatPriceCents(course.priceCents)}
            </p>
          </div>
        </div>
      </td>
      <td className="px-4 py-3 text-ink-muted">{course.instructorName}</td>
      <td className="px-4 py-3">
        <CourseStatusBadge status={course.status} />
        {course.statusChangedAt && (
          <p className="mt-1 text-xs text-ink-muted">
            by {course.statusChangedByName ?? "unknown"} ·{" "}
            {formatDate(course.statusChangedAt)}
          </p>
        )}
      </td>
      <td className="px-4 py-3 text-ink-muted">{course.lessonCount}</td>
      <td className="px-4 py-3 text-ink-muted">{course.enrollmentCount}</td>
      <td className="whitespace-nowrap px-4 py-3 text-ink-muted">
        {formatDate(course.updatedAt)}
      </td>
      <td className="px-4 py-3">
        <div className="flex flex-col gap-2">
          <Link
            href={`/dashboard/courses/${course.slug}/edit`}
            aria-label={`Manage ${course.title}`}
            className="inline-flex items-center justify-center rounded-lg border border-border px-3 py-1.5 text-xs font-semibold text-ink transition-colors hover:border-forest/50"
          >
            Manage
          </Link>
          <form action={adminSetPublicationAction}>
            <input type="hidden" name="slug" value={course.slug} />
            <input type="hidden" name="action" value={publishAction} />
            <SubmitButton
              pendingLabel={publishAction === "PUBLISH" ? "Publishing…" : "Unpublishing…"}
            >
              {publishAction === "PUBLISH" ? "Publish" : "Unpublish"}
            </SubmitButton>
          </form>
          <form action={adminDeleteCourseAction}>
            <input type="hidden" name="slug" value={course.slug} />
            <ConfirmSubmitButton
              confirmMessage={`Permanently delete "${course.title}"? This removes its ${course.lessonCount} lesson${course.lessonCount === 1 ? "" : "s"}, ${course.enrollmentCount} student enrolment${course.enrollmentCount === 1 ? "" : "s"} and their completion history, and its cover image. This cannot be undone.`}
            >
              Delete
            </ConfirmSubmitButton>
          </form>
        </div>
      </td>
    </tr>
  );
}
