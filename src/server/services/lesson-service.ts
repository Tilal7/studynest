import { Role, PublicationStatus } from "@prisma/client";
import {
  lessonRepository,
  ReorderMismatchError,
  type LessonRow,
} from "@/server/repositories/lesson-repository";
import { courseRepository } from "@/server/repositories/course-repository";
import { enrollmentRepository } from "@/server/repositories/enrollment-repository";
import { completionRepository } from "@/server/repositories/completion-repository";
import { resolveCourseForWrite } from "./course-service";
import { calculateProgress } from "./progress";
import { requireWriteActor, assertCanView } from "@/server/auth/course-authorization";
import { ServiceError } from "@/lib/api/service-error";
import type { SafeUser } from "@/types/user";
import type { CourseRowWithOwner } from "@/server/repositories/course-repository";
import type { CreateLessonInput, UpdateLessonInput } from "@/lib/courses/lesson-schemas";

export type LessonDTO = {
  id: string;
  title: string;
  content: string;
  videoUrl: string | null;
  position: number;
  courseId: string;
  createdAt: string;
  updatedAt: string;
};

export type LessonOutline = { id: string; title: string; position: number };

function toLessonDTO(row: LessonRow): LessonDTO {
  return {
    id: row.id,
    title: row.title,
    content: row.content,
    videoUrl: row.videoUrl,
    position: row.position,
    courseId: row.courseId,
    createdAt: row.createdAt.toISOString(),
    updatedAt: row.updatedAt.toISOString(),
  };
}

/**
 * Whether `actor` is entitled to FULL lesson content (not just the
 * outline) for `course`. Three tiers, in order:
 *
 *   1. Admin: always full (platform-wide preview).
 *   2. Owning instructor: always full (their own course's preview).
 *   3. Enrolled student: full, but ONLY while the course is currently
 *      PUBLISHED and only when a verified enrolment row for exactly
 *      this (studentId, courseId) exists.
 *   4. Everyone else (guest, non-enrolled student, non-owning
 *      instructor): outline only.
 *
 * Callers MUST have already applied `assertCanView` against `course` as
 * the outer gate before calling this - this function only ever ADDS
 * access on top for an enrolled student; it never substitutes for or
 * bypasses that outer visibility check (docs/API.md "Entitlement
 * composition"). Re-checks `course.status` itself (not trusting the
 * caller's earlier read) so an instructor unpublishing mid-session
 * revokes a currently-enrolled student's full access on the very next
 * request - the student's completion history is untouched, only
 * *content* access is withdrawn.
 */
async function hasFullLessonAccess(
  actor: SafeUser | null,
  course: Pick<CourseRowWithOwner, "id" | "instructorId" | "status">,
): Promise<boolean> {
  if (!actor) return false;
  if (actor.role === Role.ADMIN) return true;
  if (actor.role === Role.INSTRUCTOR) return course.instructorId === actor.id;
  if (actor.role !== Role.STUDENT) return false;
  if (course.status !== PublicationStatus.PUBLISHED) return false;

  const enrollment = await enrollmentRepository.findByStudentAndCourse(
    actor.id,
    course.id,
  );
  return enrollment !== null;
}

/**
 * Lesson visibility for a GET follows the parent course's visibility
 * first (a concealed draft's lessons are equally concealed - see
 * docs/API.md "Publication visibility policy"), then branches by
 * audience via `hasFullLessonAccess`: owner/admin/enrolled-student get
 * full rows (title, content, videoUrl); everyone else gets outline only
 * - id, title, position. Never content or a private video URL.
 */
export async function getLessonsForActor(
  slug: string,
  actor: SafeUser | null,
): Promise<{
  courseId: string;
  lessons: LessonDTO[] | LessonOutline[];
  full: boolean;
}> {
  const course = await courseRepository.findBySlugWithOwner(slug);
  if (!course) throw ServiceError.courseNotFound();
  assertCanView(actor, course);

  const rows = await lessonRepository.findByCourse(course.id);
  const canSeeFull = await hasFullLessonAccess(actor, course);

  if (canSeeFull) {
    return { courseId: course.id, lessons: rows.map(toLessonDTO), full: true };
  }
  return {
    courseId: course.id,
    lessons: rows.map((row) => ({
      id: row.id,
      title: row.title,
      position: row.position,
    })),
    full: false,
  };
}

/**
 * The lesson a student should land on when they click "Continue
 * Learning" (or "Review Course" once everything is done): the first
 * lesson, in the course's existing position order, that isn't yet
 * completed for this enrolment. If every lesson is complete, returns
 * the first lesson so "Review Course" has somewhere meaningful to go.
 * `null` only for a genuinely lesson-less course.
 */
export async function getNextIncompleteLessonId(
  enrollmentId: string,
  courseId: string,
): Promise<string | null> {
  const rows = await lessonRepository.findByCourse(courseId);
  if (rows.length === 0) return null;

  const completedIds = new Set(
    await completionRepository.findLessonIdsByEnrollment(enrollmentId),
  );
  const next = rows.find((row) => !completedIds.has(row.id));
  return next ? next.id : rows[0].id;
}

export type LearnerCurriculumItem = {
  id: string;
  title: string;
  position: number;
  completed: boolean;
};

export type LearnerLessonView = {
  course: { id: string; slug: string; title: string };
  lesson: LessonDTO;
  /** True when an owning instructor or admin is viewing without a student enrolment - the player must show a clear preview indicator and this view creates no completion record. */
  isPreview: boolean;
  enrollmentId: string | null;
  curriculum: LearnerCurriculumItem[];
  previousLessonId: string | null;
  nextLessonId: string | null;
  completedLessonCount: number;
  totalLessonCount: number;
  progress: number;
};

/**
 * Resolves everything the lesson-player page (`/learn/[slug]/[lessonId]`)
 * needs in one call: the lesson itself, its place in the course's
 * existing position-ordered curriculum (never re-sorted by lesson id),
 * previous/next navigation targets, and - for a real student, not a
 * preview - completion state and freshly-derived progress.
 *
 * Applies the same composition as `hasFullLessonAccess`
 * (`assertCanView` outer gate, then owner/admin/enrolled-student), but
 * inlined rather than calling it, because this function also needs to
 * know *which* enrolment granted access (to look up its completions) -
 * `hasFullLessonAccess` only returns a boolean.
 */
export async function getLessonForLearner(
  actor: SafeUser | null,
  courseSlug: string,
  lessonId: string,
): Promise<LearnerLessonView> {
  const course = await courseRepository.findBySlugWithOwner(courseSlug);
  if (!course) throw ServiceError.courseNotFound();
  assertCanView(actor, course);

  const lesson = await lessonRepository.findByIdInCourse(lessonId, course.id);
  if (!lesson) throw ServiceError.lessonNotFound();

  const isOwnerOrAdmin =
    !!actor &&
    (actor.role === Role.ADMIN ||
      (actor.role === Role.INSTRUCTOR && course.instructorId === actor.id));

  let enrollment: { id: string } | null = null;
  if (!isOwnerOrAdmin) {
    if (
      !actor ||
      actor.role !== Role.STUDENT ||
      course.status !== PublicationStatus.PUBLISHED
    ) {
      throw ServiceError.forbidden("You do not have access to this lesson.");
    }
    enrollment = await enrollmentRepository.findByStudentAndCourse(actor.id, course.id);
    if (!enrollment) throw ServiceError.notEnrolled();
  }

  const rows = await lessonRepository.findByCourse(course.id);
  const index = rows.findIndex((row) => row.id === lesson.id);
  const previousLessonId = index > 0 ? rows[index - 1].id : null;
  const nextLessonId = index >= 0 && index < rows.length - 1 ? rows[index + 1].id : null;

  const completedLessonIds = enrollment
    ? new Set(await completionRepository.findLessonIdsByEnrollment(enrollment.id))
    : new Set<string>();

  return {
    course: { id: course.id, slug: course.slug, title: course.title },
    lesson: toLessonDTO(lesson),
    isPreview: isOwnerOrAdmin,
    enrollmentId: enrollment ? enrollment.id : null,
    curriculum: rows.map((row) => ({
      id: row.id,
      title: row.title,
      position: row.position,
      completed: completedLessonIds.has(row.id),
    })),
    previousLessonId,
    nextLessonId,
    completedLessonCount: completedLessonIds.size,
    totalLessonCount: rows.length,
    progress: calculateProgress(completedLessonIds.size, rows.length),
  };
}

/** For the lesson-editor page itself: resolves and authorizes the parent course for a write, then the specific lesson within it - the same two-step scoping every lesson mutation uses. */
export async function getLessonForManagement(
  actor: SafeUser | null,
  courseSlug: string,
  lessonId: string,
): Promise<LessonDTO> {
  const writer = requireWriteActor(actor);
  const course = await resolveCourseForWrite(courseSlug, writer);
  const lesson = await lessonRepository.findByIdInCourse(lessonId, course.id);
  if (!lesson) throw ServiceError.lessonNotFound();
  return toLessonDTO(lesson);
}

/** New lessons are appended - the server derives `position`, never the client. */
export async function createLesson(
  actor: SafeUser | null,
  courseSlug: string,
  input: CreateLessonInput,
): Promise<LessonDTO> {
  const writer = requireWriteActor(actor);
  const course = await resolveCourseForWrite(courseSlug, writer);

  const created = await lessonRepository.createAppended(course.id, {
    title: input.title,
    content: input.content,
    videoUrl: input.videoUrl,
  });
  return toLessonDTO(created);
}

/**
 * Updates a lesson scoped by both lesson id AND the authorized course's
 * id - an owned course slug combined with another course's lesson id
 * simply matches zero rows and is reported as not-found, not applied.
 * `videoUrl` distinguishes "omitted" (leave unchanged, key absent) from
 * "explicitly cleared" (key present with value `undefined` after the
 * schema's `""` -> `undefined` transform) via `in`, since both would
 * otherwise look identical as plain property access.
 */
export async function updateLesson(
  actor: SafeUser | null,
  courseSlug: string,
  lessonId: string,
  input: UpdateLessonInput,
): Promise<LessonDTO> {
  const writer = requireWriteActor(actor);
  const course = await resolveCourseForWrite(courseSlug, writer);

  const data: Partial<{ title: string; content: string; videoUrl: string | null }> = {};
  if (input.title !== undefined) data.title = input.title;
  if (input.content !== undefined) data.content = input.content;
  if ("videoUrl" in input) data.videoUrl = input.videoUrl ?? null;

  const result = await lessonRepository.updateInCourse(lessonId, course.id, data);
  if (result.count === 0) throw ServiceError.lessonNotFound();

  const updated = await lessonRepository.findByIdInCourse(lessonId, course.id);
  if (!updated) throw ServiceError.lessonNotFound();
  return toLessonDTO(updated);
}

export async function deleteLesson(
  actor: SafeUser | null,
  courseSlug: string,
  lessonId: string,
): Promise<void> {
  const writer = requireWriteActor(actor);
  const course = await resolveCourseForWrite(courseSlug, writer);

  const result = await lessonRepository.deleteInCourse(lessonId, course.id);
  if (result.count === 0) throw ServiceError.lessonNotFound();
}

/** Atomic reorder - see `lessonRepository.reorderWithinCourse` for the transactional strategy. */
export async function reorderLessons(
  actor: SafeUser | null,
  courseSlug: string,
  lessonIds: string[],
): Promise<LessonDTO[]> {
  const writer = requireWriteActor(actor);
  const course = await resolveCourseForWrite(courseSlug, writer);

  try {
    await lessonRepository.reorderWithinCourse(course.id, lessonIds);
  } catch (error) {
    if (error instanceof ReorderMismatchError) {
      throw ServiceError.invalidRequest(
        "The submitted lesson ids do not exactly match this course's current lessons.",
      );
    }
    throw error;
  }

  const rows = await lessonRepository.findByCourse(course.id);
  return rows.map(toLessonDTO);
}
