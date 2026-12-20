import { prisma } from "@/lib/prisma";
import { Role } from "@prisma/client";

export const adminRepository = {
  async getPlatformCounts() {
    const [
      totalStudents,
      totalInstructors,
      totalAdmins,
      totalCourses,
      totalLessons,
      totalEnrollments,
      coursesByCategory,
    ] = await Promise.all([
      prisma.user.count({ where: { role: Role.STUDENT } }),
      prisma.user.count({ where: { role: Role.INSTRUCTOR } }),
      prisma.user.count({ where: { role: Role.ADMIN } }),
      prisma.course.count(),
      prisma.lesson.count(),
      prisma.enrollment.count(),
      prisma.course.groupBy({ by: ["category"], _count: { _all: true } }),
    ]);

    return {
      totalStudents,
      totalInstructors,
      totalAdmins,
      totalCourses,
      totalLessons,
      totalEnrollments,
      coursesByCategory,
    };
  },
};
