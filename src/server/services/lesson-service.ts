import { Role } from "@prisma/client";
import {
  lessonRepository,
  ReorderMismatchError,
  type LessonRow,
} from "@/server/repositories/lesson-repository";
import { courseRepository } from "@/server/repositories/course-repository";
import { resolveCourseForWrite } from "./course-service";
import { requireWriteActor, assertCanView } from "@/server/auth/course-authorization";
import { ServiceError } from "@/lib/api/service-error";
import type { SafeUser } from "@/types/user";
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
 * Lesson visibility for a GET follows the parent course's visibility
 * first (a concealed draft's lessons are equally concealed - see
 * docs/API.md "Publication visibility policy"), then branches by
 * audience:
 *
 * - Owning instructor or admin: full rows (title, content, videoUrl).
 * - Everyone else on a course they CAN view (i.e. it's published, or
 *   they own/administer it): outline only - id, title, position. Never
 *   content or a private video URL.
 *
 * Day 4 adds enrolment-gated full content for students; deliberately
 * not implemented here yet (see docs/API.md "Day 4 readiness").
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
  const canSeeFull =
    !!actor &&
    (actor.role === Role.ADMIN ||
      (actor.role === Role.INSTRUCTOR && course.instructorId === actor.id));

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

  const existing = await lessonRepository.findByCourse(course.id);
  const nextPosition =
    existing.reduce((max, lesson) => Math.max(max, lesson.position), 0) + 1;

  const created = await lessonRepository.create({
    title: input.title,
    content: input.content,
    videoUrl: input.videoUrl,
    position: nextPosition,
    courseId: course.id,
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
