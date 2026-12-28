import { PublicationStatus } from "@prisma/client";
import { prisma } from "@/lib/prisma";

/** Thrown inside `createIfCoursePublished`'s transaction when the course is no longer PUBLISHED at the moment of insert - caught and translated by enrollment-service.ts, never surfaced raw. */
export class CourseNotPublishedError extends Error {
  constructor() {
    super("Course is not currently published.");
    this.name = "CourseNotPublishedError";
  }
}

export const enrollmentRepository = {
  /**
   * Enrolments for one student, restricted to courses that are
   * currently PUBLISHED. `studentId` must come from a verified session
   * - never a client-supplied value.
   *
   * The `course: { status: "PUBLISHED" }` filter is load-bearing, not
   * incidental: without it, a course an instructor later unpublishes
   * would keep showing its title, category, level, and instructor name
   * on that student's "My Learning" dashboard indefinitely - the exact
   * kind of unpublished-course exposure the API and public pages are
   * already careful to prevent. The enrolment row itself is never
   * deleted (the student's history/progress is preserved), it's simply
   * excluded from this read while the course is a draft, and reappears
   * automatically if the course is republished.
   */
  async findByStudent(studentId: string) {
    return prisma.enrollment.findMany({
      where: { studentId, course: { status: "PUBLISHED" } },
      orderBy: { enrolledAt: "desc" },
      select: {
        id: true,
        progress: true,
        enrolledAt: true,
        course: {
          select: {
            id: true,
            title: true,
            slug: true,
            category: true,
            level: true,
            coverKey: true,
            coverWidth: true,
            coverHeight: true,
            instructor: { select: { name: true } },
            _count: { select: { lessons: true } },
          },
        },
      },
    });
  },

  /**
   * Raw lookup by (studentId, courseId) - deliberately NOT filtered by
   * course publication state. Callers that need "is this student
   * enrolled in a course currently visible to them" must apply
   * `assertCanView` against the resolved course themselves first (the
   * mandatory outer gate - see docs/API.md "Entitlement composition");
   * this function only answers "does an enrolment row exist".
   */
  async findByStudentAndCourse(studentId: string, courseId: string) {
    return prisma.enrollment.findUnique({
      where: { studentId_courseId: { studentId, courseId } },
      select: { id: true, courseId: true, progress: true, enrolledAt: true },
    });
  },

  /** Throws the raw Prisma P2002 on a duplicate - the service layer decides how to respond (idempotent re-fetch, not an error). */
  async create(studentId: string, courseId: string) {
    return prisma.enrollment.create({
      data: { studentId, courseId },
      select: { id: true, courseId: true, progress: true, enrolledAt: true },
    });
  },

  /**
   * Re-checks the course's publication status and creates the
   * enrolment in the same transaction, so a course unpublished in the
   * window between the service's earlier `assertCanView` read and this
   * write cannot be enrolled into - closes the TOCTOU race explicitly
   * called out in the Day 4 refinements ("the published-eligibility
   * check must not go stale between validation and creation"). Throws
   * `CourseNotPublishedError` (translated to a concealing 404 by the
   * service) if the course is no longer published, or the raw Prisma
   * P2002 on a duplicate enrolment (the service re-fetches and treats
   * that as an idempotent "already enrolled" success, not an error).
   */
  async createIfCoursePublished(studentId: string, courseId: string) {
    return prisma.$transaction(async (tx) => {
      const course = await tx.course.findUnique({
        where: { id: courseId },
        select: { status: true },
      });
      if (!course || course.status !== PublicationStatus.PUBLISHED) {
        throw new CourseNotPublishedError();
      }
      return tx.enrollment.create({
        data: { studentId, courseId },
        select: { id: true, courseId: true, progress: true, enrolledAt: true },
      });
    });
  },
};
