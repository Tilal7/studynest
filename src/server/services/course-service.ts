import { courseRepository } from "@/server/repositories/course-repository";
import type { CourseFilters, CourseSummary } from "@/types/course";

/**
 * Business-facing course operations. Components and route handlers call
 * only this module — never the repository directly — so there is a single
 * place that decides what "a course" looks like to the outside world.
 */
export async function getPublishedCourses(
  filters: CourseFilters = {},
): Promise<CourseSummary[]> {
  const courses = await courseRepository.findPublished(filters);

  return courses.map((course) => ({
    id: course.id,
    title: course.title,
    slug: course.slug,
    description: course.description,
    category: course.category,
    level: course.level,
    priceCents: course.priceCents,
    instructorName: course.instructor.name,
    lessonCount: course._count.lessons,
    createdAt: course.createdAt.toISOString(),
  }));
}

export type InstructorCourseSummary = {
  id: string;
  title: string;
  slug: string;
  category: CourseSummary["category"];
  level: CourseSummary["level"];
  priceCents: number;
  lessonCount: number;
  enrollmentCount: number;
  createdAt: string;
};

/** Only ever returns courses owned by `instructorId` - must be sourced from the verified session, never a route param or form field. */
export async function getCoursesForInstructor(
  instructorId: string,
): Promise<InstructorCourseSummary[]> {
  const courses = await courseRepository.findByInstructor(instructorId);

  return courses.map((course) => ({
    id: course.id,
    title: course.title,
    slug: course.slug,
    category: course.category,
    level: course.level,
    priceCents: course.priceCents,
    lessonCount: course._count.lessons,
    enrollmentCount: course._count.enrollments,
    createdAt: course.createdAt.toISOString(),
  }));
}
