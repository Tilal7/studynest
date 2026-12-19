import type { Category, Level } from "@prisma/client";

export type { Category, Level };

/**
 * Public shape of a course as returned by the course service and the
 * `/api/courses` route. Deliberately excludes anything from the related
 * `User` row beyond the instructor's display name.
 */
export type CourseSummary = {
  id: string;
  title: string;
  slug: string;
  description: string;
  category: Category;
  level: Level;
  priceCents: number;
  instructorName: string;
  lessonCount: number;
  createdAt: string;
};

export type CourseFilters = {
  category?: Category;
  level?: Level;
};
