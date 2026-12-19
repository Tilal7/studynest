import { courseRepository } from "@/server/repositories/course-repository";
import type { CourseFilters, CourseSummary } from "@/types/course";

/**
 * Business-facing course operations. Components and route handlers call
 * only this module — never the repository directly — so there is a single
 * place that decides what "a course" looks like to the outside world.
 */
export async function getPublishedCourses(filters: CourseFilters = {}): Promise<CourseSummary[]> {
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

export async function getCourseBySlug(slug: string) {
  const course = await courseRepository.findBySlug(slug);
  if (!course) return null;

  return {
    id: course.id,
    title: course.title,
    slug: course.slug,
    description: course.description,
    category: course.category,
    level: course.level,
    priceCents: course.priceCents,
    instructorName: course.instructor.name,
    createdAt: course.createdAt.toISOString(),
    lessons: course.lessons.map((lesson) => ({
      id: lesson.id,
      title: lesson.title,
      position: lesson.position,
      videoUrl: lesson.videoUrl,
    })),
  };
}
