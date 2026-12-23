import { prisma } from "@/lib/prisma";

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
            instructor: { select: { name: true } },
            _count: { select: { lessons: true } },
          },
        },
      },
    });
  },
};
