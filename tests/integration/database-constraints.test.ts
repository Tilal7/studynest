import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { PrismaBetterSqlite3 } from "@prisma/adapter-better-sqlite3";
import { Category, Level, PrismaClient, Role } from "@prisma/client";
import {
  applyMigrations,
  createTestDatabaseUrl,
  destroyTestDatabase,
} from "./helpers/test-db";

/**
 * Exercises the constraints documented in docs/DATABASE.md against a real,
 * freshly-migrated SQLite database — through Prisma Client, the same way
 * application code would hit them, not via raw SQL.
 */
describe("database constraints", () => {
  let prisma: PrismaClient;
  let dbUrl: string;

  beforeAll(() => {
    dbUrl = createTestDatabaseUrl();
    applyMigrations(dbUrl);
    prisma = new PrismaClient({ adapter: new PrismaBetterSqlite3({ url: dbUrl }) });
  });

  afterAll(async () => {
    await prisma.$disconnect();
    destroyTestDatabase(dbUrl);
  });

  it("rejects a course referencing a non-existent instructor", async () => {
    await expect(
      prisma.course.create({
        data: {
          title: "Ghost Course",
          slug: "ghost-course",
          description: "d",
          category: Category.DEVELOPMENT,
          level: Level.BEGINNER,
          priceCents: 100,
          instructorId: "does-not-exist",
        },
      }),
    ).rejects.toThrow();
  });

  it("rejects a negative price", async () => {
    const instructor = await prisma.user.create({
      data: {
        name: "Instructor A",
        email: "constraints-a@example.com",
        passwordHash: "x",
        role: Role.INSTRUCTOR,
      },
    });
    await expect(
      prisma.course.create({
        data: {
          title: "Negative Price Course",
          slug: "negative-price-course",
          description: "d",
          category: Category.DEVELOPMENT,
          level: Level.BEGINNER,
          priceCents: -500,
          instructorId: instructor.id,
        },
      }),
    ).rejects.toThrow();
  });

  it("rejects progress outside the 0-100 range", async () => {
    const instructor = await prisma.user.create({
      data: {
        name: "Instructor B",
        email: "constraints-b@example.com",
        passwordHash: "x",
        role: Role.INSTRUCTOR,
      },
    });
    const student = await prisma.user.create({
      data: {
        name: "Student A",
        email: "constraints-student-a@example.com",
        passwordHash: "x",
        role: Role.STUDENT,
      },
    });
    const course = await prisma.course.create({
      data: {
        title: "Progress Course",
        slug: "progress-course",
        description: "d",
        category: Category.DATA_SCIENCE,
        level: Level.BEGINNER,
        priceCents: 100,
        instructorId: instructor.id,
      },
    });

    await expect(
      prisma.enrollment.create({
        data: { studentId: student.id, courseId: course.id, progress: 150 },
      }),
    ).rejects.toThrow();
  });

  it("rejects a duplicate enrollment for the same student and course", async () => {
    const instructor = await prisma.user.create({
      data: {
        name: "Instructor C",
        email: "constraints-c@example.com",
        passwordHash: "x",
        role: Role.INSTRUCTOR,
      },
    });
    const student = await prisma.user.create({
      data: {
        name: "Student B",
        email: "constraints-student-b@example.com",
        passwordHash: "x",
        role: Role.STUDENT,
      },
    });
    const course = await prisma.course.create({
      data: {
        title: "Duplicate Enrollment Course",
        slug: "duplicate-enrollment-course",
        description: "d",
        category: Category.DESIGN,
        level: Level.BEGINNER,
        priceCents: 100,
        instructorId: instructor.id,
      },
    });

    await prisma.enrollment.create({
      data: { studentId: student.id, courseId: course.id, progress: 10 },
    });

    await expect(
      prisma.enrollment.create({
        data: { studentId: student.id, courseId: course.id, progress: 20 },
      }),
    ).rejects.toThrow();
  });

  it("rejects a duplicate course slug", async () => {
    const instructor = await prisma.user.create({
      data: {
        name: "Instructor D",
        email: "constraints-d@example.com",
        passwordHash: "x",
        role: Role.INSTRUCTOR,
      },
    });
    await prisma.course.create({
      data: {
        title: "First Course",
        slug: "duplicate-slug-course",
        description: "d",
        category: Category.DESIGN,
        level: Level.BEGINNER,
        priceCents: 100,
        instructorId: instructor.id,
      },
    });

    await expect(
      prisma.course.create({
        data: {
          title: "Second Course",
          slug: "duplicate-slug-course",
          description: "d",
          category: Category.DESIGN,
          level: Level.BEGINNER,
          priceCents: 200,
          instructorId: instructor.id,
        },
      }),
    ).rejects.toThrow();
  });

  it("rejects a duplicate lesson position within the same course", async () => {
    const instructor = await prisma.user.create({
      data: {
        name: "Instructor E",
        email: "constraints-e@example.com",
        passwordHash: "x",
        role: Role.INSTRUCTOR,
      },
    });
    const course = await prisma.course.create({
      data: {
        title: "Lesson Position Course",
        slug: "lesson-position-course",
        description: "d",
        category: Category.DEVELOPMENT,
        level: Level.BEGINNER,
        priceCents: 100,
        instructorId: instructor.id,
      },
    });
    await prisma.lesson.create({
      data: { title: "Lesson 1", content: "c", position: 1, courseId: course.id },
    });

    await expect(
      prisma.lesson.create({
        data: { title: "Lesson 1 again", content: "c", position: 1, courseId: course.id },
      }),
    ).rejects.toThrow();
  });

  it("restricts deleting an instructor who still has courses", async () => {
    const instructor = await prisma.user.create({
      data: {
        name: "Instructor F",
        email: "constraints-f@example.com",
        passwordHash: "x",
        role: Role.INSTRUCTOR,
      },
    });
    await prisma.course.create({
      data: {
        title: "Restrict Delete Course",
        slug: "restrict-delete-course",
        description: "d",
        category: Category.DEVELOPMENT,
        level: Level.BEGINNER,
        priceCents: 100,
        instructorId: instructor.id,
      },
    });

    await expect(prisma.user.delete({ where: { id: instructor.id } })).rejects.toThrow();
  });

  it("cascades: deleting a course removes its lessons and enrollments", async () => {
    const instructor = await prisma.user.create({
      data: {
        name: "Instructor G",
        email: "constraints-g@example.com",
        passwordHash: "x",
        role: Role.INSTRUCTOR,
      },
    });
    const student = await prisma.user.create({
      data: {
        name: "Student C",
        email: "constraints-student-c@example.com",
        passwordHash: "x",
        role: Role.STUDENT,
      },
    });
    const course = await prisma.course.create({
      data: {
        title: "Cascade Delete Course",
        slug: "cascade-delete-course",
        description: "d",
        category: Category.DEVELOPMENT,
        level: Level.BEGINNER,
        priceCents: 100,
        instructorId: instructor.id,
      },
    });
    await prisma.lesson.create({
      data: { title: "Lesson", content: "c", position: 1, courseId: course.id },
    });
    await prisma.enrollment.create({
      data: { studentId: student.id, courseId: course.id, progress: 0 },
    });

    await prisma.course.delete({ where: { id: course.id } });

    expect(await prisma.lesson.count({ where: { courseId: course.id } })).toBe(0);
    expect(await prisma.enrollment.count({ where: { courseId: course.id } })).toBe(0);
  });
});
