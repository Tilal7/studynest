import { enrollmentRepository } from "@/server/repositories/enrollment-repository";
import type { Category, Level } from "@prisma/client";

export type StudentEnrollmentSummary = {
  id: string;
  progress: number;
  enrolledAt: string;
  course: {
    id: string;
    title: string;
    slug: string;
    category: Category;
    level: Level;
    instructorName: string;
    lessonCount: number;
  };
};

/** Only ever returns enrolments belonging to `studentId` - must be sourced from the verified session, never a route param or form field. */
export async function getEnrollmentsForStudent(
  studentId: string,
): Promise<StudentEnrollmentSummary[]> {
  const rows = await enrollmentRepository.findByStudent(studentId);

  return rows.map((row) => ({
    id: row.id,
    progress: row.progress,
    enrolledAt: row.enrolledAt.toISOString(),
    course: {
      id: row.course.id,
      title: row.course.title,
      slug: row.course.slug,
      category: row.course.category,
      level: row.course.level,
      instructorName: row.course.instructor.name,
      lessonCount: row.course._count.lessons,
    },
  }));
}
