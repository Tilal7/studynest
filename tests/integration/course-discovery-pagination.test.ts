import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { PrismaBetterSqlite3 } from "@prisma/adapter-better-sqlite3";
import { Category, Level, PrismaClient, PublicationStatus, Role } from "@prisma/client";
import {
  applyMigrations,
  createTestDatabaseUrl,
  destroyTestDatabase,
} from "./helpers/test-db";

/**
 * Genuine multi-page pagination, kept in its own file deliberately: this
 * project's dynamic-`import()`-after-setting-`DATABASE_URL` test pattern
 * caches the `@/lib/prisma` singleton against whichever database URL was
 * set at the FIRST import in a given Vitest worker - a second `describe`
 * block in the same file reassigning `DATABASE_URL` does not get a fresh
 * client, it silently keeps querying the first block's database. One
 * database per test file (the convention every other integration test
 * already follows) avoids that trap entirely.
 */
describe("searchPublishedCourses - multi-page pagination", () => {
  let dbUrl: string;
  let setupClient: PrismaClient;
  let searchPublishedCourses: (typeof import("@/server/services/course-service"))["searchPublishedCourses"];

  const PAGE_SIZE = 9;
  const TOTAL_FIXTURES = 11; // 9 + 2: a full first page and a genuinely partial second page.

  beforeAll(async () => {
    dbUrl = createTestDatabaseUrl();
    applyMigrations(dbUrl);
    process.env.DATABASE_URL = dbUrl;
    setupClient = new PrismaClient({ adapter: new PrismaBetterSqlite3({ url: dbUrl }) });

    const instructor = await setupClient.user.create({
      data: {
        name: "Pagination Instructor",
        email: "pagination-instructor@example.com",
        passwordHash: "x",
        role: Role.INSTRUCTOR,
      },
    });

    await setupClient.course.createMany({
      data: Array.from({ length: TOTAL_FIXTURES }, (_, i) => ({
        title: `Pagination Fixture ${String(i + 1).padStart(2, "0")}`,
        slug: `pagination-fixture-${i + 1}`,
        description: "A fixture course used only to exercise pagination.",
        category: Category.DEVELOPMENT,
        level: Level.BEGINNER,
        priceCents: 1000,
        instructorId: instructor.id,
        status: PublicationStatus.PUBLISHED,
        publishedAt: new Date("2026-01-01T00:00:00.000Z"),
        createdAt: new Date(Date.UTC(2026, 0, i + 1)),
      })),
    });

    ({ searchPublishedCourses } = await import("@/server/services/course-service"));
  });

  afterAll(async () => {
    await setupClient.$disconnect();
    destroyTestDatabase(dbUrl);
  });

  it("returns a full first page with correct pagination metadata", async () => {
    const result = await searchPublishedCourses({ sort: "title-asc", page: 1 });
    expect(result.courses).toHaveLength(PAGE_SIZE);
    expect(result.pagination).toEqual({
      page: 1,
      pageSize: PAGE_SIZE,
      totalResults: TOTAL_FIXTURES,
      totalPages: 2,
      hasPreviousPage: false,
      hasNextPage: true,
    });
  });

  it("returns only the genuine remaining records on the final partial page", async () => {
    const result = await searchPublishedCourses({ sort: "title-asc", page: 2 });
    expect(result.courses).toHaveLength(TOTAL_FIXTURES - PAGE_SIZE);
    expect(result.pagination.hasNextPage).toBe(false);
    expect(result.pagination.hasPreviousPage).toBe(true);
  });

  it("has no duplicated and no omitted records across consecutive pages", async () => {
    const page1 = await searchPublishedCourses({ sort: "title-asc", page: 1 });
    const page2 = await searchPublishedCourses({ sort: "title-asc", page: 2 });
    const allIds = [...page1.courses, ...page2.courses].map((c) => c.id);
    expect(new Set(allIds).size).toBe(TOTAL_FIXTURES);
  });

  it("sorting is applied to the entire filtered set before pagination, not only within each page", async () => {
    const page1 = await searchPublishedCourses({ sort: "title-asc", page: 1 });
    const page2 = await searchPublishedCourses({ sort: "title-asc", page: 2 });
    const combinedTitles = [...page1.courses, ...page2.courses].map((c) => c.title);
    expect(combinedTitles).toEqual([...combinedTitles].sort());
  });

  it("an exactly-one-page result set reports no next page", async () => {
    const result = await searchPublishedCourses({
      sort: "title-asc",
      page: 1,
      search: "Pagination Fixture 0", // matches fixtures 01-09 only (9 results = exactly one page)
    });
    expect(result.pagination.totalResults).toBe(9);
    expect(result.pagination.totalPages).toBe(1);
    expect(result.pagination.hasNextPage).toBe(false);
  });
});
