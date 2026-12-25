import { prisma } from "@/lib/prisma";

const lessonSelect = {
  id: true,
  title: true,
  content: true,
  videoUrl: true,
  position: true,
  courseId: true,
  createdAt: true,
  updatedAt: true,
} as const;

export type LessonRow = {
  id: string;
  title: string;
  content: string;
  videoUrl: string | null;
  position: number;
  courseId: string;
  createdAt: Date;
  updatedAt: Date;
};

/** Thrown inside the reorder transaction to trigger a rollback when the submitted lesson-id set doesn't exactly match the course's actual lessons. Caught and translated by lesson-service.ts - never surfaced raw. */
export class ReorderMismatchError extends Error {
  constructor() {
    super("Submitted lesson ids do not match this course's current lessons.");
    this.name = "ReorderMismatchError";
  }
}

/**
 * Direct Prisma access for the Lesson model. No authorization decisions
 * here - every function is scoped by `courseId`, and the caller
 * (lesson-service.ts) is responsible for having already authorized that
 * course for the current actor before calling any of these.
 */
export const lessonRepository = {
  async findByCourse(courseId: string): Promise<LessonRow[]> {
    return prisma.lesson.findMany({
      where: { courseId },
      orderBy: { position: "asc" },
      select: lessonSelect,
    });
  },

  /** Scoped by lesson id AND courseId together - a lesson id that belongs to a different course simply doesn't match, closing the owned-course-slug + foreign-lesson-id bypass. */
  async findByIdInCourse(lessonId: string, courseId: string): Promise<LessonRow | null> {
    return prisma.lesson.findFirst({
      where: { id: lessonId, courseId },
      select: lessonSelect,
    });
  },

  /** The current, authoritative lesson count for one course - the progress denominator. Queried fresh rather than reused from an earlier `_count.lessons` read, since a lesson add/delete between that read and a completion mutation must not leave progress computed against a stale total. */
  async countByCourse(courseId: string): Promise<number> {
    return prisma.lesson.count({ where: { courseId } });
  },

  /**
   * Appends a new lesson at the end of a course, computing its position
   * and inserting it in one transaction - not a separate "read the
   * current max" call followed by a separate `create`. Two concurrent
   * append requests for the *same* course would otherwise both read the
   * same max and both try to insert the same next position, with the
   * loser hitting the `@@unique([courseId, position])` constraint as a
   * raw error. Wrapping both steps in a single `$transaction` relies on
   * the same serialization the login-attempt lockout logic already
   * depends on (`login-attempt-repository.ts` - short transactions,
   * SQLite's busy-timeout queues the second one rather than
   * interleaving it): the second transaction's read of "current max"
   * only happens after the first has fully committed, so it always
   * sees the lesson the first one just added.
   */
  async createAppended(
    courseId: string,
    data: { title: string; content: string; videoUrl?: string },
  ): Promise<LessonRow> {
    return prisma.$transaction(async (tx) => {
      const existing = await tx.lesson.findMany({
        where: { courseId },
        select: { position: true },
      });
      const nextPosition =
        existing.reduce((max, lesson) => Math.max(max, lesson.position), 0) + 1;

      return tx.lesson.create({
        data: { ...data, position: nextPosition, courseId },
        select: lessonSelect,
      });
    });
  },

  async updateInCourse(
    lessonId: string,
    courseId: string,
    data: Partial<{ title: string; content: string; videoUrl: string | null }>,
  ): Promise<{ count: number }> {
    return prisma.lesson.updateMany({ where: { id: lessonId, courseId }, data });
  },

  async deleteInCourse(lessonId: string, courseId: string): Promise<{ count: number }> {
    return prisma.lesson.deleteMany({ where: { id: lessonId, courseId } });
  },

  /**
   * Atomic, all-or-nothing reorder. Re-validates set-equality between
   * `orderedLessonIds` and the course's *actual* current lessons inside
   * the same transaction the write happens in (not just in a prior,
   * separate check), so a lesson added or removed concurrently between
   * the caller's own validation and this call cannot silently corrupt
   * the result - it aborts the whole transaction instead.
   *
   * Two-phase write: every lesson first moves to a temporary position
   * strictly above the course's current maximum, then all are assigned
   * their final 1..N position in submitted order. Because the temp
   * range is entirely above the max and the final range is entirely at
   * or below it, no single-row update in either phase can ever collide
   * with another row's position and trip the `@@unique([courseId,
   * position])` constraint, regardless of execution order.
   */
  async reorderWithinCourse(courseId: string, orderedLessonIds: string[]): Promise<void> {
    await prisma.$transaction(async (tx) => {
      const current = await tx.lesson.findMany({
        where: { courseId },
        select: { id: true, position: true },
      });

      const currentIds = new Set(current.map((lesson) => lesson.id));
      const submittedIds = new Set(orderedLessonIds);
      const matches =
        currentIds.size === submittedIds.size &&
        [...currentIds].every((id) => submittedIds.has(id));
      if (!matches) {
        throw new ReorderMismatchError();
      }

      const maxPosition = current.reduce(
        (max, lesson) => Math.max(max, lesson.position),
        0,
      );

      for (let i = 0; i < orderedLessonIds.length; i++) {
        await tx.lesson.update({
          where: { id: orderedLessonIds[i] },
          data: { position: maxPosition + 1 + i },
        });
      }
      for (let i = 0; i < orderedLessonIds.length; i++) {
        await tx.lesson.update({
          where: { id: orderedLessonIds[i] },
          data: { position: i + 1 },
        });
      }
    });
  },
};
