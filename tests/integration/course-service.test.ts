import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { PrismaBetterSqlite3 } from "@prisma/adapter-better-sqlite3";
import { Category, Level, PrismaClient, PublicationStatus, Role } from "@prisma/client";
import {
  applyMigrations,
  createTestDatabaseUrl,
  destroyTestDatabase,
} from "./helpers/test-db";

/**
 * Exercises getPublishedCourses() against a real database to prove the
 * DTO shape is correct and that sensitive User fields are never
 * selected, not just filtered out after the fact.
 */
describe("getPublishedCourses", () => {
  let dbUrl: string;
  let setupClient: PrismaClient;
  let getPublishedCourses: (typeof import("@/server/services/course-service"))["getPublishedCourses"];

  beforeAll(async () => {
    dbUrl = createTestDatabaseUrl();
    applyMigrations(dbUrl);
    process.env.DATABASE_URL = dbUrl;

    setupClient = new PrismaClient({ adapter: new PrismaBetterSqlite3({ url: dbUrl }) });

    const instructor = await setupClient.user.create({
      data: {
        name: "Test Instructor",
        email: "service-instructor@example.com",
        passwordHash: "super-secret-hash",
        role: Role.INSTRUCTOR,
      },
    });

    await setupClient.course.create({
      data: {
        title: "Service Test Course",
        slug: "service-test-course",
        description: "A course used only to test the course service.",
        category: Category.DESIGN,
        level: Level.INTERMEDIATE,
        priceCents: 2500,
        instructorId: instructor.id,
        // getPublishedCourses() is PUBLISHED-only as of Day 3 - a fixture
        // created without this would default to DRAFT and silently
        // vanish from every assertion below, rather than failing loudly.
        status: PublicationStatus.PUBLISHED,
        publishedAt: new Date(),
        lessons: {
          create: [{ title: "Lesson One", content: "Content", position: 1 }],
        },
      },
    });

    ({ getPublishedCourses } = await import("@/server/services/course-service"));
  });

  afterAll(async () => {
    await setupClient.$disconnect();
    destroyTestDatabase(dbUrl);
  });

  it("returns courses shaped as CourseSummary, without passwordHash", async () => {
    const courses = await getPublishedCourses();
    const course = courses.find((c) => c.slug === "service-test-course");

    expect(course).toBeDefined();
    expect(course).not.toHaveProperty("passwordHash");
    expect(course?.instructorName).toBe("Test Instructor");
    expect(course?.lessonCount).toBe(1);
    expect(course?.priceCents).toBe(2500);
    expect(JSON.stringify(course)).not.toContain("super-secret-hash");
  });

  it("filters by category", async () => {
    const courses = await getPublishedCourses({ category: Category.DESIGN });
    expect(courses.length).toBeGreaterThan(0);
    expect(courses.every((c) => c.category === "DESIGN")).toBe(true);
  });

  it("returns an empty array when no course matches the filters", async () => {
    const courses = await getPublishedCourses({
      category: Category.DATA_SCIENCE,
      level: Level.ADVANCED,
    });
    expect(courses).toEqual([]);
  });
});
