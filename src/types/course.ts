import type { Category, Level, PublicationStatus } from "@prisma/client";

export type { Category, Level, PublicationStatus };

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

/**
 * Full course detail DTO - used by the public course-detail page/API
 * (for guests, students and non-owning instructors, only ever returned
 * when `canViewCourse` allows it) and by owner/admin management views.
 * Never a raw Prisma `Course` row: no internal fields beyond what's
 * listed here are ever present.
 */
export type CourseDetailDTO = {
  id: string;
  title: string;
  slug: string;
  description: string;
  category: Category;
  level: Level;
  priceCents: number;
  instructorId: string;
  instructorName: string;
  lessonCount: number;
  status: PublicationStatus;
  publishedAt: string | null;
  createdAt: string;
  updatedAt: string;
};
