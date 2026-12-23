import { Prisma } from "@prisma/client";
import { prisma } from "@/lib/prisma";
import type { Category, Level, PublicationStatus } from "@prisma/client";

const courseWithOwnerSelect = {
  id: true,
  title: true,
  slug: true,
  description: true,
  category: true,
  level: true,
  priceCents: true,
  instructorId: true,
  status: true,
  publishedAt: true,
  createdAt: true,
  updatedAt: true,
  instructor: { select: { id: true, name: true } },
  _count: { select: { lessons: true } },
} satisfies Prisma.CourseSelect;

export type CourseRowWithOwner = Prisma.CourseGetPayload<{
  select: typeof courseWithOwnerSelect;
}>;

/**
 * Direct Prisma access for the Course model. Contains no business rules
 * or authorization decisions - callers (the service layer) decide what
 * the data means, who may see it, and how writes are scoped.
 */
export const courseRepository = {
  async findPublished(filters: { category?: Category; level?: Level } = {}) {
    return prisma.course.findMany({
      where: {
        status: "PUBLISHED",
        ...(filters.category ? { category: filters.category } : {}),
        ...(filters.level ? { level: filters.level } : {}),
      },
      orderBy: { createdAt: "asc" },
      select: {
        id: true,
        title: true,
        slug: true,
        description: true,
        category: true,
        level: true,
        priceCents: true,
        createdAt: true,
        instructor: {
          select: { name: true },
        },
        _count: {
          select: { lessons: true },
        },
      },
    });
  },

  /** Courses owned by one instructor, including drafts. `instructorId` must come from a verified session - never a client-supplied value. */
  async findByInstructor(instructorId: string) {
    return prisma.course.findMany({
      where: { instructorId },
      orderBy: { createdAt: "asc" },
      select: {
        id: true,
        title: true,
        slug: true,
        category: true,
        level: true,
        priceCents: true,
        status: true,
        publishedAt: true,
        createdAt: true,
        _count: { select: { lessons: true, enrollments: true } },
      },
    });
  },

  /** Every course on the platform, including drafts, for administrative listing. */
  async findAll() {
    return prisma.course.findMany({
      orderBy: { createdAt: "asc" },
      select: {
        id: true,
        title: true,
        slug: true,
        category: true,
        level: true,
        priceCents: true,
        status: true,
        publishedAt: true,
        createdAt: true,
        instructor: { select: { id: true, name: true } },
        _count: { select: { lessons: true, enrollments: true } },
      },
    });
  },

  /** Full row including ownership/publication fields - the one lookup both read-visibility and write-authorization decisions are made from. */
  async findBySlugWithOwner(slug: string): Promise<CourseRowWithOwner | null> {
    return prisma.course.findUnique({
      where: { slug },
      select: courseWithOwnerSelect,
    });
  },

  async create(data: {
    title: string;
    slug: string;
    description: string;
    category: Category;
    level: Level;
    priceCents: number;
    instructorId: string;
  }): Promise<CourseRowWithOwner> {
    return prisma.course.create({ data, select: courseWithOwnerSelect });
  },

  /**
   * Updates a course scoped by id and (for non-admin actors) owning
   * instructor, in one statement - the write itself enforces ownership,
   * not just the read that happened beforehand. `count === 0` means the
   * course was deleted or reassigned between the authorization check and
   * this call; the caller treats that as a conflict, not a silent no-op.
   */
  async updateOwnedByInstructor(
    courseId: string,
    scopeInstructorId: string | null,
    data: Partial<{
      title: string;
      description: string;
      category: Category;
      level: Level;
      priceCents: number;
      status: PublicationStatus;
      publishedAt: Date | null;
    }>,
  ): Promise<{ count: number }> {
    return prisma.course.updateMany({
      where: {
        id: courseId,
        ...(scopeInstructorId ? { instructorId: scopeInstructorId } : {}),
      },
      data,
    });
  },

  async deleteOwnedByInstructor(
    courseId: string,
    scopeInstructorId: string | null,
  ): Promise<{ count: number }> {
    return prisma.course.deleteMany({
      where: {
        id: courseId,
        ...(scopeInstructorId ? { instructorId: scopeInstructorId } : {}),
      },
    });
  },
};
