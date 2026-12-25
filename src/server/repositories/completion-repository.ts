import { prisma } from "@/lib/prisma";

/**
 * Direct Prisma access for LessonCompletion. No authorization or
 * progress-calculation decisions here - the caller (completion-service)
 * has already verified the student's enrolment, the course's publication
 * state, and that the lesson belongs to that course before calling any
 * of these.
 */
export const completionRepository = {
  /** All completed lesson ids for one enrolment - used both to render tick-marks in the player/curriculum and to compute progress. */
  async findLessonIdsByEnrollment(enrollmentId: string): Promise<string[]> {
    const rows = await prisma.lessonCompletion.findMany({
      where: { enrollmentId },
      select: { lessonId: true },
    });
    return rows.map((row) => row.lessonId);
  },

  async countByEnrollment(enrollmentId: string): Promise<number> {
    return prisma.lessonCompletion.count({ where: { enrollmentId } });
  },

  /** Completed-lesson counts for many enrolments in one query (grouped, not N+1) - the dashboard's per-course progress needs one count per enrolment, and looping a single-enrolment count call per course would be exactly the per-course query pattern the brief says to avoid. Enrolments with zero completions are simply absent from the map; callers should default a missing key to 0. */
  async countGroupedByEnrollment(enrollmentIds: string[]): Promise<Map<string, number>> {
    if (enrollmentIds.length === 0) return new Map();
    const groups = await prisma.lessonCompletion.groupBy({
      by: ["enrollmentId"],
      where: { enrollmentId: { in: enrollmentIds } },
      _count: { _all: true },
    });
    return new Map(groups.map((group) => [group.enrollmentId, group._count._all]));
  },

  async isCompleted(enrollmentId: string, lessonId: string): Promise<boolean> {
    const row = await prisma.lessonCompletion.findUnique({
      where: { enrollmentId_lessonId: { enrollmentId, lessonId } },
      select: { id: true },
    });
    return row !== null;
  },

  /** Throws the raw Prisma P2002 on a duplicate - the service layer decides whether that means "already complete, treat as success" or something else. */
  async create(enrollmentId: string, lessonId: string, courseId: string): Promise<void> {
    await prisma.lessonCompletion.create({
      data: { enrollmentId, lessonId, courseId },
    });
  },

  /** Idempotent by construction - deleting a row that doesn't exist (already incomplete) matches zero rows and succeeds silently. */
  async deleteByEnrollmentAndLesson(
    enrollmentId: string,
    lessonId: string,
  ): Promise<void> {
    await prisma.lessonCompletion.deleteMany({ where: { enrollmentId, lessonId } });
  },
};
