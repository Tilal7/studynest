import type { Category, Level, PublicationStatus } from "@prisma/client";

export type { Category, Level, PublicationStatus };

/**
 * A course's cover image, whenever one is set - never present at all
 * when a course has no cover (render the branded placeholder instead).
 * `key` is a server-generated storage identifier, not a URL - every
 * consumer builds the actual image URL as
 * `/api/courses/{courseId}/cover/{key}` (see `CourseCoverImage`).
 * Replacing a cover always gets a brand-new key, so `key` also doubles
 * as a cache-busting version - the same key never refers to different
 * bytes. See docs/UPLOADS.md.
 */
export type CourseCoverDTO = {
  key: string;
  width: number;
  height: number;
};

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
  cover: CourseCoverDTO | null;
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
  cover: CourseCoverDTO | null;
  /**
   * Who most recently changed `status`, and when - a last-change
   * marker, not a full audit trail (see docs/DATABASE.md "Status-change
   * attribution"). `null` for courses whose status has never been
   * changed through the Day 6 attribution path (including every
   * pre-existing course at the moment this feature shipped - no
   * historical entry is fabricated for them).
   */
  statusChangedAt: string | null;
  statusChangedByName: string | null;
};
