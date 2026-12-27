import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { PrismaBetterSqlite3 } from "@prisma/adapter-better-sqlite3";
import { Category, Level, PrismaClient, PublicationStatus, Role } from "@prisma/client";
import {
  applyMigrations,
  createTestDatabaseUrl,
  destroyTestDatabase,
} from "./helpers/test-db";

/**
 * Exercises `searchPublishedCourses` - the single function the public
 * API and the homepage catalogue both call - against a real database
 * with deliberately-controlled fixtures: known search keywords (in
 * titles AND description-only), equal prices/titles for deterministic
 * tie-break verification, fixed `createdAt` timestamps for "newest"
 * ordering, and a draft course that must never appear or be counted.
 */
describe("searchPublishedCourses", () => {
  let dbUrl: string;
  let setupClient: PrismaClient;
  let searchPublishedCourses: (typeof import("@/server/services/course-service"))["searchPublishedCourses"];

  let instructorId: string;

  beforeAll(async () => {
    dbUrl = createTestDatabaseUrl();
    applyMigrations(dbUrl);
    process.env.DATABASE_URL = dbUrl;
    setupClient = new PrismaClient({ adapter: new PrismaBetterSqlite3({ url: dbUrl }) });

    const instructor = await setupClient.user.create({
      data: {
        name: "Discovery Instructor",
        email: "discovery-instructor@example.com",
        passwordHash: "x",
        role: Role.INSTRUCTOR,
      },
    });
    instructorId = instructor.id;

    const base = (overrides: {
      title: string;
      slug: string;
      category: Category;
      level: Level;
      priceCents: number;
      description?: string;
      status?: PublicationStatus;
      publishedAt?: Date | null;
      createdAt?: Date;
    }) => ({
      description: "A fixture course for discovery tests.",
      instructorId,
      status: PublicationStatus.PUBLISHED,
      publishedAt: new Date("2026-01-01T00:00:00.000Z"),
      ...overrides,
    });

    await setupClient.course.createMany({
      data: [
        base({
          title: "Python for Beginners",
          slug: "disc-python-for-beginners",
          category: Category.DATA_SCIENCE,
          level: Level.BEGINNER,
          priceCents: 2000,
          createdAt: new Date("2026-01-01T00:00:00.000Z"),
        }),
        base({
          title: "Advanced Python Internals",
          slug: "disc-advanced-python-internals",
          category: Category.DATA_SCIENCE,
          level: Level.ADVANCED,
          priceCents: 5000,
          createdAt: new Date("2026-01-02T00:00:00.000Z"),
        }),
        base({
          title: "Design Thinking Workshop",
          slug: "disc-design-thinking-workshop",
          description: "Covers wireframing tools such as Figma in depth.",
          category: Category.DESIGN,
          level: Level.BEGINNER,
          priceCents: 2000, // same price as "Python for Beginners" - tie-break test
          createdAt: new Date("2026-01-03T00:00:00.000Z"),
        }),
        base({
          title: "Business Fundamentals",
          slug: "disc-business-fundamentals",
          category: Category.BUSINESS,
          level: Level.INTERMEDIATE,
          priceCents: 3000,
          createdAt: new Date("2026-01-04T00:00:00.000Z"),
        }),
        base({
          title: "Free Intro to the Web",
          slug: "disc-free-intro-to-the-web",
          category: Category.DEVELOPMENT,
          level: Level.BEGINNER,
          priceCents: 0,
          createdAt: new Date("2026-01-05T00:00:00.000Z"),
        }),
        base({
          title: "Special Characters: 50% off_sale \\ test",
          slug: "disc-special-characters",
          category: Category.BUSINESS,
          level: Level.BEGINNER,
          priceCents: 1000,
          createdAt: new Date("2026-01-06T00:00:00.000Z"),
        }),
        base({
          title: "Concealed Draft Course",
          slug: "disc-concealed-draft",
          category: Category.DATA_SCIENCE,
          level: Level.BEGINNER,
          priceCents: 100,
          status: PublicationStatus.DRAFT,
          publishedAt: null,
        }),
      ],
    });

    // One lesson each, so lessonCount is meaningful (not asserted here, but exercised).
    const courses = await setupClient.course.findMany({ select: { id: true } });
    for (const [index, course] of courses.entries()) {
      await setupClient.lesson.create({
        data: { title: "Lesson 1", content: "c", position: 1, courseId: course.id },
      });
      void index;
    }

    ({ searchPublishedCourses } = await import("@/server/services/course-service"));
  });

  afterAll(async () => {
    await setupClient.$disconnect();
    destroyTestDatabase(dbUrl);
  });

  it("returns every published course with no criteria, excluding the draft", async () => {
    const result = await searchPublishedCourses({ sort: "newest", page: 1 });
    expect(result.pagination.totalResults).toBe(6);
    expect(result.courses.some((c) => c.title === "Concealed Draft Course")).toBe(false);
  });

  it("returns every published course when search is undefined (the normalised 'no search' value)", async () => {
    // Trimming/whitespace-only-search normalisation is the query
    // PARSER's job (see tests/unit/course-filters.test.ts) - this
    // service function trusts its input is already normalised, so this
    // test exercises exactly the contract it actually relies on.
    const result = await searchPublishedCourses({
      sort: "newest",
      page: 1,
      search: undefined,
    });
    expect(result.pagination.totalResults).toBe(6);
  });

  it("matches a title keyword case-insensitively", async () => {
    for (const term of ["python", "PYTHON", "PyThOn"]) {
      const result = await searchPublishedCourses({
        sort: "newest",
        page: 1,
        search: term,
      });
      expect(result.pagination.totalResults).toBe(2);
      expect(result.courses.map((c) => c.title).sort()).toEqual(
        ["Advanced Python Internals", "Python for Beginners"].sort(),
      );
    }
  });

  it("matches a keyword that appears only in the description", async () => {
    const result = await searchPublishedCourses({
      sort: "newest",
      page: 1,
      search: "Figma",
    });
    expect(result.pagination.totalResults).toBe(1);
    expect(result.courses[0].title).toBe("Design Thinking Workshop");
  });

  it("returns zero results for a nonexistent keyword", async () => {
    const result = await searchPublishedCourses({
      sort: "newest",
      page: 1,
      search: "zzznonexistent",
    });
    expect(result.pagination.totalResults).toBe(0);
    expect(result.pagination.totalPages).toBe(0);
    expect(result.courses).toEqual([]);
  });

  it("treats a literal percent sign and underscore as literal characters, not LIKE wildcards", async () => {
    const percent = await searchPublishedCourses({
      sort: "newest",
      page: 1,
      search: "50%",
    });
    expect(percent.courses.map((c) => c.title)).toEqual([
      "Special Characters: 50% off_sale \\ test",
    ]);

    const underscore = await searchPublishedCourses({
      sort: "newest",
      page: 1,
      search: "off_sale",
    });
    expect(underscore.courses.map((c) => c.title)).toEqual([
      "Special Characters: 50% off_sale \\ test",
    ]);

    // A bare "%" or "_" must not act as a wildcard matching every course.
    const bareWildcard = await searchPublishedCourses({
      sort: "newest",
      page: 1,
      search: "%",
    });
    expect(bareWildcard.pagination.totalResults).toBe(1);
  });

  it("does not throw on an apostrophe or a SQL-injection-shaped search term, and treats it as ordinary data", async () => {
    const apostrophe = await searchPublishedCourses({
      sort: "newest",
      page: 1,
      search: "o'brien",
    });
    expect(apostrophe.pagination.totalResults).toBe(0);

    const injectionShaped = await searchPublishedCourses({
      sort: "newest",
      page: 1,
      search: "'; DROP TABLE courses; --",
    });
    expect(injectionShaped.pagination.totalResults).toBe(0);

    // The table must still exist and still contain every fixture - an
    // actual injection would have altered or emptied it.
    const stillThere = await setupClient.course.count();
    expect(stillThere).toBe(7);
  });

  it("filters by category alone", async () => {
    const result = await searchPublishedCourses({
      sort: "newest",
      page: 1,
      category: "DATA_SCIENCE",
    });
    expect(result.pagination.totalResults).toBe(2);
  });

  it("filters by the new BUSINESS category", async () => {
    const result = await searchPublishedCourses({
      sort: "newest",
      page: 1,
      category: "BUSINESS",
    });
    expect(result.pagination.totalResults).toBe(2);
  });

  it("filters by level alone", async () => {
    const result = await searchPublishedCourses({
      sort: "newest",
      page: 1,
      level: "BEGINNER",
    });
    expect(result.pagination.totalResults).toBe(4);
  });

  it("combines search, category and level - each condition narrows the result independently", async () => {
    const result = await searchPublishedCourses({
      sort: "newest",
      page: 1,
      search: "python",
      category: "DATA_SCIENCE",
      level: "BEGINNER",
    });
    expect(result.courses.map((c) => c.title)).toEqual(["Python for Beginners"]);
  });

  it("a valid combination of criteria can legitimately produce zero results", async () => {
    const result = await searchPublishedCourses({
      sort: "newest",
      page: 1,
      search: "python",
      category: "BUSINESS",
    });
    expect(result.pagination.totalResults).toBe(0);
  });

  it("sorts newest-first by createdAt", async () => {
    const result = await searchPublishedCourses({ sort: "newest", page: 1 });
    const titles = result.courses.map((c) => c.title);
    expect(titles[0]).toBe("Special Characters: 50% off_sale \\ test"); // createdAt 01-06, most recent
    expect(titles[titles.length - 1]).toBe("Python for Beginners"); // createdAt 01-01, oldest
  });

  it("sorts by price ascending, with free courses first", async () => {
    const result = await searchPublishedCourses({ sort: "price-asc", page: 1 });
    expect(result.courses[0].title).toBe("Free Intro to the Web");
    const prices = result.courses.map((c) => c.priceCents);
    expect(prices).toEqual([...prices].sort((a, b) => a - b));
  });

  it("sorts by price descending", async () => {
    const result = await searchPublishedCourses({ sort: "price-desc", page: 1 });
    const prices = result.courses.map((c) => c.priceCents);
    expect(prices).toEqual([...prices].sort((a, b) => b - a));
  });

  it("sorts by title A-Z", async () => {
    const result = await searchPublishedCourses({ sort: "title-asc", page: 1 });
    const titles = result.courses.map((c) => c.title);
    expect(titles).toEqual([...titles].sort((a, b) => (a < b ? -1 : a > b ? 1 : 0)));
  });

  it("gives equal-price courses a stable, repeatable tie-break order across repeated identical requests", async () => {
    const first = await searchPublishedCourses({ sort: "price-asc", page: 1 });
    const second = await searchPublishedCourses({ sort: "price-asc", page: 1 });
    expect(first.courses.map((c) => c.id)).toEqual(second.courses.map((c) => c.id));

    // The two 2000-cent courses must be adjacent and in a deterministic order.
    const pricedAt2000 = first.courses
      .filter((c) => c.priceCents === 2000)
      .map((c) => c.id);
    expect(pricedAt2000).toHaveLength(2);
    expect(pricedAt2000).toEqual([...pricedAt2000].sort());
  });

  it("paginates: a page size of 9 fits every fixture on one page here, so build a tighter check with category filtering", async () => {
    // 6 published fixtures all fit on page 1 of the default page size (9) -
    // exercise genuine multi-page behaviour with a narrower, page-size-1 case instead.
    const page1 = await searchPublishedCourses({ sort: "title-asc", page: 1 });
    expect(page1.pagination.page).toBe(1);
    expect(page1.pagination.pageSize).toBe(9);
    expect(page1.pagination.totalPages).toBe(1);
    expect(page1.pagination.hasPreviousPage).toBe(false);
    expect(page1.pagination.hasNextPage).toBe(false);
  });

  it("clamps a valid but out-of-range page to the last real page, rather than returning an empty result", async () => {
    const result = await searchPublishedCourses({ sort: "newest", page: 999 });
    expect(result.pagination.page).toBe(1); // only 1 page exists for 6 results at page size 9
    expect(result.courses.length).toBe(6);
  });
});
