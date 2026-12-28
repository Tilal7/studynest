import { Role } from "@prisma/client";
import {
  enrollmentRepository,
  CourseNotPublishedError,
} from "@/server/repositories/enrollment-repository";
import { courseRepository } from "@/server/repositories/course-repository";
import { lessonRepository } from "@/server/repositories/lesson-repository";
import { completionRepository } from "@/server/repositories/completion-repository";
import { assertCanView } from "@/server/auth/course-authorization";
import { ServiceError } from "@/lib/api/service-error";
import { isUniqueConstraintConflict } from "@/lib/db/unique-constraint";
import { calculateProgress } from "./progress";
import { toCoverDTO } from "./course-service";
import type { SafeUser } from "@/types/user";
import type { Category, Level, CourseCoverDTO } from "@/types/course";

export type StudentEnrollmentSummary = {
  id: string;
  /** Read-time derived progress (`completedLessonCount` / `course.lessonCount`, see `calculateProgress`) - never the legacy `Enrollment.progress` column. */
  progress: number;
  completedLessonCount: number;
  enrolledAt: string;
  course: {
    id: string;
    title: string;
    slug: string;
    category: Category;
    level: Level;
    instructorName: string;
    lessonCount: number;
    cover: CourseCoverDTO | null;
  };
};

/**
 * Only ever returns enrolments belonging to `studentId` - must be
 * sourced from the verified session, never a route param or form field.
 *
 * Progress is computed with one grouped query across all of this
 * student's enrolments (`countGroupedByEnrollment`), not one query per
 * course - a dashboard with N enrolled courses still does a fixed
 * number of database round trips, not N.
 */
export async function getEnrollmentsForStudent(
  studentId: string,
): Promise<StudentEnrollmentSummary[]> {
  const rows = await enrollmentRepository.findByStudent(studentId);
  const completedCounts = await completionRepository.countGroupedByEnrollment(
    rows.map((row) => row.id),
  );

  return rows.map((row) => {
    const completedLessonCount = completedCounts.get(row.id) ?? 0;
    const totalLessonCount = row.course._count.lessons;
    return {
      id: row.id,
      progress: calculateProgress(completedLessonCount, totalLessonCount),
      completedLessonCount,
      enrolledAt: row.enrolledAt.toISOString(),
      course: {
        id: row.course.id,
        title: row.course.title,
        slug: row.course.slug,
        category: row.course.category,
        level: row.course.level,
        instructorName: row.course.instructor.name,
        lessonCount: totalLessonCount,
        cover: toCoverDTO(row.course),
      },
    };
  });
}

export type EnrollmentStatus = {
  enrollmentId: string;
  completedLessonCount: number;
  totalLessonCount: number;
  progress: number;
} | null;

/**
 * Whether `studentId` is enrolled in `courseId`, and if so their current
 * derived progress - the single lookup the course-detail page, the
 * dashboard, and the "Continue Learning" link all use to decide between
 * the guest/non-enrolled/enrolled states. Returns `null` for "not
 * enrolled", never throws - callers decide what that means for their
 * page (show an Enrol button, a login prompt, etc.), this function only
 * answers the yes/no + progress question.
 */
export async function getStudentEnrollmentStatus(
  studentId: string,
  courseId: string,
  totalLessonCount: number,
): Promise<EnrollmentStatus> {
  const enrollment = await enrollmentRepository.findByStudentAndCourse(
    studentId,
    courseId,
  );
  if (!enrollment) return null;
  const completedLessonCount = await completionRepository.countByEnrollment(
    enrollment.id,
  );
  return {
    enrollmentId: enrollment.id,
    completedLessonCount,
    totalLessonCount,
    progress: calculateProgress(completedLessonCount, totalLessonCount),
  };
}

export type EnrollmentOutcome = {
  enrollmentId: string;
  courseId: string;
  courseSlug: string;
  /** `false` for a brand-new enrolment, `true` when the student was already enrolled - the client uses this to decide whether to show "Enrolled!" or just route straight to "Continue Learning", but both are 200-success, never an error. */
  alreadyEnrolled: boolean;
  enrolledAt: string;
  progress: number;
  completedLessonCount: number;
  totalLessonCount: number;
};

/**
 * Enrols a student in a course - free and paid courses go through the
 * identical path; no payment data is collected anywhere, so price is
 * purely informational at this step.
 *
 * STUDENT role only. The course must be visible to this actor via the
 * usual `assertCanView` outer gate, which for a STUDENT actor already
 * means PUBLISHED (the STUDENT branch of `canViewCourse` only returns
 * true for a published course) - a concealed draft never reaches the
 * enrolment attempt at all.
 *
 * Idempotent: a student who is already enrolled gets back their
 * existing enrolment (`alreadyEnrolled: true`) as a success, not an
 * error - "Enrol" and "Continue Learning" resolve to the same request
 * once already enrolled. See `enrollmentRepository.createIfCoursePublished`
 * for how the enrol/unpublish race between this function's visibility
 * check and the actual insert is closed at the database mutation
 * boundary, and `isUniqueConstraintConflict` for why the concurrent
 * double-enrol race is detected by its actual better-sqlite3 error
 * shape rather than a pre-check-then-insert that would itself race.
 */
export async function enrollInCourse(
  actor: SafeUser | null,
  slug: string,
): Promise<EnrollmentOutcome> {
  if (!actor) throw ServiceError.unauthenticated();
  if (actor.role !== Role.STUDENT) {
    throw ServiceError.forbidden("Only students can enrol in courses.");
  }

  const course = await courseRepository.findBySlugWithOwner(slug);
  if (!course) throw ServiceError.courseNotFound();
  assertCanView(actor, course);

  const totalLessonCount = await lessonRepository.countByCourse(course.id);

  try {
    const enrollment = await enrollmentRepository.createIfCoursePublished(
      actor.id,
      course.id,
    );
    return {
      enrollmentId: enrollment.id,
      courseId: course.id,
      courseSlug: course.slug,
      alreadyEnrolled: false,
      enrolledAt: enrollment.enrolledAt.toISOString(),
      progress: 0,
      completedLessonCount: 0,
      totalLessonCount,
    };
  } catch (error) {
    if (error instanceof CourseNotPublishedError) {
      throw ServiceError.courseNotFound();
    }
    if (isUniqueConstraintConflict(error, ["studentId", "courseId"])) {
      const existing = await enrollmentRepository.findByStudentAndCourse(
        actor.id,
        course.id,
      );
      if (existing) {
        const completedLessonCount = await completionRepository.countByEnrollment(
          existing.id,
        );
        return {
          enrollmentId: existing.id,
          courseId: course.id,
          courseSlug: course.slug,
          alreadyEnrolled: true,
          enrolledAt: existing.enrolledAt.toISOString(),
          progress: calculateProgress(completedLessonCount, totalLessonCount),
          completedLessonCount,
          totalLessonCount,
        };
      }
    }
    throw error;
  }
}
