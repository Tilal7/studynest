import { prisma } from "@/lib/prisma";

export const enrollmentRepository = {
  /** Enrolments for one student. `studentId` must come from a verified session - never a client-supplied value. */
  async findByStudent(studentId: string) {
    return prisma.enrollment.findMany({
      where: { studentId },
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
