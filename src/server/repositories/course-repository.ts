import { prisma } from "@/lib/prisma";
import type { Category, Level } from "@prisma/client";

/**
 * Direct Prisma access for the Course model. Contains no business rules —
 * callers (the service layer) decide what the data means and how it's
 * shaped for a consumer.
 */
export const courseRepository = {
  async findPublished(filters: { category?: Category; level?: Level } = {}) {
    return prisma.course.findMany({
      where: {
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

  /** Courses owned by one instructor. `instructorId` must come from a verified session - never a client-supplied value (prepares the Day 3 ownership boundary). */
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
        createdAt: true,
        _count: { select: { lessons: true, enrollments: true } },
      },
    });
  },
};
