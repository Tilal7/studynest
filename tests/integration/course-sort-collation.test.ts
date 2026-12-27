import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { PrismaBetterSqlite3 } from "@prisma/adapter-better-sqlite3";
import { Category, Level, PrismaClient, PublicationStatus, Role } from "@prisma/client";
import {
  applyMigrations,
  createTestDatabaseUrl,
  destroyTestDatabase,
} from "./helpers/test-db";

/**
 * Isolated, single-purpose fixture for `title-asc`'s `COLLATE NOCASE`
 * behaviour - kept in its own database (see the one-database-per-file
 * convention noted in `course-discovery.test.ts`/
 * `course-discovery-pagination.test.ts`) specifically so these two
 * deliberately mixed-case titles don't perturb the carefully-tuned
 * result counts the other discovery fixtures assert on.
 *
 * Without `COLLATE NOCASE`, SQLite's default BINARY collation sorts
 * every uppercase-first title before every lowercase-first title
 * regardless of the letters that follow - "Banana Bread Basics" would
 * sort before "apple pie recipes" even though "apple" comes first
 * alphabetically. This proves the actual fix, not just the already-
 * uniformly-capitalised seed titles the broader discovery fixture uses.
 */
describe("title-asc sort with mixed-case titles", () => {
  let dbUrl: string;
  let setupClient: PrismaClient;
  let searchPublishedCourses: (typeof import("@/server/services/course-service"))["searchPublishedCourses"];

  beforeAll(async () => {
    dbUrl = createTestDatabaseUrl();
    applyMigrations(dbUrl);
    process.env.DATABASE_URL = dbUrl;
    setupClient = new PrismaClient({ adapter: new PrismaBetterSqlite3({ url: dbUrl }) });

    const instructor = await setupClient.user.create({
      data: {
        name: "Collation Instructor",
        email: "collation-instructor@example.com",
        passwordHash: "x",
        role: Role.INSTRUCTOR,
      },
    });

    await setupClient.course.createMany({
      data: [
        {
          title: "Banana Bread Basics",
          slug: "collation-banana-bread-basics",
          description: "A fixture course for collation tests.",
          category: Category.DEVELOPMENT,
          level: Level.BEGINNER,
          priceCents: 1000,
          instructorId: instructor.id,
          status: PublicationStatus.PUBLISHED,
          publishedAt: new Date("2026-01-01T00:00:00.000Z"),
        },
        {
          title: "apple pie recipes",
          slug: "collation-apple-pie-recipes",
          description: "A fixture course for collation tests.",
          category: Category.DEVELOPMENT,
          level: Level.BEGINNER,
          priceCents: 2000,
          instructorId: instructor.id,
          status: PublicationStatus.PUBLISHED,
          publishedAt: new Date("2026-01-02T00:00:00.000Z"),
        },
        {
          title: "Cherry Scones 101",
          slug: "collation-cherry-scones-101",
          description: "A fixture course for collation tests.",
          category: Category.DEVELOPMENT,
          level: Level.BEGINNER,
          priceCents: 3000,
          instructorId: instructor.id,
          status: PublicationStatus.PUBLISHED,
          publishedAt: new Date("2026-01-03T00:00:00.000Z"),
        },
      ],
    });

    ({ searchPublishedCourses } = await import("@/server/services/course-service"));
  });

  afterAll(async () => {
    await setupClient.$disconnect();
    destroyTestDatabase(dbUrl);
  });

  it("sorts case-insensitively - a lowercase-first title sorts by letter, not after every uppercase-first title", async () => {
    const result = await searchPublishedCourses({ sort: "title-asc", page: 1 });
    expect(result.courses.map((c) => c.title)).toEqual([
      "apple pie recipes",
      "Banana Bread Basics",
      "Cherry Scones 101",
    ]);
  });
});
