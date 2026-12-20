import { adminRepository } from "@/server/repositories/admin-repository";
import type { Category } from "@prisma/client";

export type PlatformSummary = {
  totalStudents: number;
  totalInstructors: number;
  totalAdmins: number;
  totalCourses: number;
  totalLessons: number;
  totalEnrollments: number;
  coursesByCategory: { category: Category; count: number }[];
};

/** A read-only platform summary for the admin dashboard. No user PII, no password hashes, no session tokens - aggregate counts only. */
export async function getPlatformSummary(): Promise<PlatformSummary> {
  const counts = await adminRepository.getPlatformCounts();

  return {
    totalStudents: counts.totalStudents,
    totalInstructors: counts.totalInstructors,
    totalAdmins: counts.totalAdmins,
    totalCourses: counts.totalCourses,
    totalLessons: counts.totalLessons,
    totalEnrollments: counts.totalEnrollments,
    coursesByCategory: counts.coursesByCategory.map((c) => ({
      category: c.category,
      count: c._count._all,
    })),
  };
}
