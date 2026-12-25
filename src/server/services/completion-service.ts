import { Role } from "@prisma/client";
import { courseRepository } from "@/server/repositories/course-repository";
import { lessonRepository } from "@/server/repositories/lesson-repository";
import { enrollmentRepository } from "@/server/repositories/enrollment-repository";
import { completionRepository } from "@/server/repositories/completion-repository";
import { assertCanView } from "@/server/auth/course-authorization";
import { ServiceError } from "@/lib/api/service-error";
import { isUniqueConstraintConflict } from "@/lib/db/unique-constraint";
import { calculateProgress } from "./progress";
import type { SafeUser } from "@/types/user";

export type CompletionResult = {
  lessonId: string;
  completed: boolean;
  completedLessonCount: number;
  totalLessonCount: number;
  progress: number;
};

/**
 * Sets a lesson's completion state for the current student to the
 * REQUESTED desired state (`completed: true`/`false`) - not a toggle -
 * so a duplicate "mark complete" click or a retried request lands on the
 * same state rather than flipping it.
 *
 * Authorization composition (docs/API.md "Entitlement composition"),
 * applied in this exact order:
 *
 *   1. `assertCanView` - the mandatory OUTER gate. An unpublished or
 *      concealed course is inaccessible here exactly as everywhere
 *      else; an existing enrolment never overrides publication.
 *   2. Role check - only STUDENT may mutate completion. Owning
 *      instructors/admins can preview lesson content elsewhere, but
 *      must never create a completion record for themselves.
 *   3. Enrolment check - the student must actually be enrolled; a
 *      forged/guessed slug with no enrolment gets `notEnrolled`, not a
 *      silent no-op.
 *   4. Lesson-belongs-to-course check, scoped exactly like every other
 *      lesson lookup (`findByIdInCourse`) - closes the "authorised
 *      course slug + foreign lesson id" bypass.
 *
 * The returned `progress` is always freshly recalculated from current
 * LessonCompletion rows and the course's current lesson count - never
 * read from (or written to) the legacy `Enrollment.progress` column.
 */
export async function setLessonCompletion(
  actor: SafeUser | null,
  courseSlug: string,
  lessonId: string,
  completed: boolean,
): Promise<CompletionResult> {
  const course = await courseRepository.findBySlugWithOwner(courseSlug);
  if (!course) throw ServiceError.courseNotFound();
  assertCanView(actor, course);

  if (!actor || actor.role !== Role.STUDENT) {
    throw ServiceError.forbidden(
      "Only enrolled students can mark lessons complete. Instructors and administrators preview course content without creating completion records.",
    );
  }

  const enrollment = await enrollmentRepository.findByStudentAndCourse(
    actor.id,
    course.id,
  );
  if (!enrollment) throw ServiceError.notEnrolled();

  const lesson = await lessonRepository.findByIdInCourse(lessonId, course.id);
  if (!lesson) throw ServiceError.lessonNotFound();

  if (completed) {
    try {
      await completionRepository.create(enrollment.id, lesson.id, course.id);
    } catch (error) {
      if (!isUniqueConstraintConflict(error, ["enrollmentId", "lessonId"])) throw error;
      // Already completed by an earlier request - idempotent no-op.
    }
  } else {
    await completionRepository.deleteByEnrollmentAndLesson(enrollment.id, lesson.id);
  }

  const [completedLessonCount, totalLessonCount] = await Promise.all([
    completionRepository.countByEnrollment(enrollment.id),
    lessonRepository.countByCourse(course.id),
  ]);

  return {
    lessonId: lesson.id,
    completed,
    completedLessonCount,
    totalLessonCount,
    progress: calculateProgress(completedLessonCount, totalLessonCount),
  };
}

/** Which of a course's lessons the student has completed, keyed by lesson id - used to render tick-marks in the curriculum sidebar and player without an N+1 query per lesson. */
export async function getCompletedLessonIds(enrollmentId: string): Promise<Set<string>> {
  const ids = await completionRepository.findLessonIdsByEnrollment(enrollmentId);
  return new Set(ids);
}
