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

  async findBySlug(slug: string) {
    return prisma.course.findUnique({
      where: { slug },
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
        lessons: {
          orderBy: { position: "asc" },
          select: { id: true, title: true, position: true, videoUrl: true },
        },
      },
    });
  },
};
