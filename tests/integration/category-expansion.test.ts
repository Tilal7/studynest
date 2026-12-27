import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { PrismaBetterSqlite3 } from "@prisma/adapter-better-sqlite3";
import { PrismaClient } from "@prisma/client";
import {
  applyMigrations,
  createTestDatabaseUrl,
  destroyTestDatabase,
} from "./helpers/test-db";

/**
 * Formalises the manual verification performed while writing the Day 5
 * `20261227101008_add_business_category` migration into a real,
 * repeatable regression test - against the actual applied migration
 * files (via `applyMigrations`/`prisma migrate deploy`), not a model of
 * what they're expected to do. Uses raw, parameterised SQL through
 * Prisma Client's own `$executeRawUnsafe`/`$queryRawUnsafe` (every other
 * integration test's existing database-connection pattern - no new
 * dependency needed), so this proves the CHECK constraint itself was
 * correctly expanded at the database level, not merely that the
 * generated client's TypeScript types happen to allow a fourth value.
 */
describe("Day 5: BUSINESS category migration", () => {
  let dbUrl: string;
  let prisma: PrismaClient;

  beforeAll(async () => {
    dbUrl = createTestDatabaseUrl();
    applyMigrations(dbUrl);
    prisma = new PrismaClient({ adapter: new PrismaBetterSqlite3({ url: dbUrl }) });

    await prisma.$executeRawUnsafe(
      `INSERT INTO users (id, name, email, passwordHash, role, createdAt, updatedAt) VALUES ('u-cat', 'Category Test Instructor', 'category-test@example.com', 'x', 'INSTRUCTOR', datetime('now'), datetime('now'))`,
    );
  });

  afterAll(async () => {
    await prisma.$disconnect();
    destroyTestDatabase(dbUrl);
  });

  async function insertCourse(
    id: string,
    category: string,
    priceCents = 0,
  ): Promise<void> {
    await prisma.$executeRawUnsafe(
      `INSERT INTO courses (id, title, slug, description, category, level, priceCents, instructorId, createdAt, updatedAt) VALUES (?,?,?,?,?,?,?,?,datetime('now'),datetime('now'))`,
      id,
      `Course ${id}`,
      `course-${id}`,
      "d",
      category,
      "BEGINNER",
      priceCents,
      "u-cat",
    );
  }

  it("accepts every pre-existing category value unchanged", async () => {
    for (const category of ["DEVELOPMENT", "DESIGN", "DATA_SCIENCE"]) {
      await expect(insertCourse(`pre-${category}`, category)).resolves.not.toThrow();
    }
  });

  it("accepts the new BUSINESS category", async () => {
    await expect(insertCourse("biz", "BUSINESS")).resolves.not.toThrow();
  });

  it("still rejects an unsupported category value", async () => {
    await expect(insertCourse("bad", "NOT_REAL_CATEGORY")).rejects.toThrow();
  });

  it("still rejects a negative price (the pre-existing CHECK constraint)", async () => {
    await expect(insertCourse("neg", "BUSINESS", -100)).rejects.toThrow();
  });

  it("still rejects an unsupported level value", async () => {
    await expect(
      prisma.$executeRawUnsafe(
        `INSERT INTO courses (id, title, slug, description, category, level, priceCents, instructorId, createdAt, updatedAt) VALUES ('bad-level','Bad Level','bad-level','d','BUSINESS','EXPERT',0,'u-cat',datetime('now'),datetime('now'))`,
      ),
    ).rejects.toThrow();
  });

  it("still rejects an unsupported publication status value", async () => {
    await expect(
      prisma.$executeRawUnsafe(
        `INSERT INTO courses (id, title, slug, description, category, level, priceCents, instructorId, status, createdAt, updatedAt) VALUES ('bad-status','Bad Status','bad-status','d','BUSINESS','BEGINNER',0,'u-cat','ARCHIVED',datetime('now'),datetime('now'))`,
      ),
    ).rejects.toThrow();
  });

  it("preserves the slug unique constraint", async () => {
    await insertCourse("dup-1", "BUSINESS");
    await expect(
      prisma.$executeRawUnsafe(
        `INSERT INTO courses (id, title, slug, description, category, level, priceCents, instructorId, createdAt, updatedAt) VALUES ('dup-2','Course dup-2','course-dup-1','d','BUSINESS','BEGINNER',0,'u-cat',datetime('now'),datetime('now'))`,
      ),
    ).rejects.toThrow();
  });

  it("passes PRAGMA foreign_key_check with no violations after all of the above", async () => {
    const violations = await prisma.$queryRawUnsafe<unknown[]>(
      "PRAGMA foreign_key_check",
    );
    expect(violations).toHaveLength(0);
  });

  it("preserves LessonCompletion cross-course rejection (the Day 4 composite-FK guarantee) through this schema change", async () => {
    await prisma.$executeRawUnsafe(
      `INSERT INTO users (id, name, email, passwordHash, role, createdAt, updatedAt) VALUES ('u-student-cat', 'Student', 'student-cat-test@example.com', 'x', 'STUDENT', datetime('now'), datetime('now'))`,
    );
    await insertCourse("course-a", "BUSINESS");
    await insertCourse("course-b", "DEVELOPMENT");
    await prisma.$executeRawUnsafe(
      `INSERT INTO lessons (id, title, content, position, courseId, createdAt, updatedAt) VALUES ('lesson-b','Lesson B','c',1,'course-b',datetime('now'),datetime('now'))`,
    );
    await prisma.$executeRawUnsafe(
      `INSERT INTO enrollments (id, studentId, courseId, enrolledAt, updatedAt) VALUES ('enrollment-a','u-student-cat','course-a',datetime('now'),datetime('now'))`,
    );

    await expect(
      prisma.$executeRawUnsafe(
        `INSERT INTO lesson_completions (id, enrollmentId, lessonId, courseId, completedAt) VALUES ('lc-cross','enrollment-a','lesson-b','course-a',datetime('now'))`,
      ),
    ).rejects.toThrow();
  });
});
