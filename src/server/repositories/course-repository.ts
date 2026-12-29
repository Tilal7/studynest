import { Prisma } from "@prisma/client";
import { prisma } from "@/lib/prisma";
import type { Category, Level, PublicationStatus } from "@prisma/client";
import type { CourseSort } from "@/lib/course-filters";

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
  coverKey: true,
  coverWidth: true,
  coverHeight: true,
  statusChangedAt: true,
  statusChangedBy: { select: { name: true } },
  instructor: { select: { id: true, name: true } },
  _count: { select: { lessons: true } },
} satisfies Prisma.CourseSelect;

export type CourseRowWithOwner = Prisma.CourseGetPayload<{
  select: typeof courseWithOwnerSelect;
}>;

export type CourseDiscoveryFilters = {
  /** Already trimmed and length-bounded by `course-filters.ts` - this layer only escapes it for safe literal LIKE matching. */
  search?: string;
  category?: Category;
  level?: Level;
};

export type CourseDiscoveryRow = {
  id: string;
  title: string;
  slug: string;
  description: string;
  category: Category;
  level: Level;
  priceCents: number;
  createdAt: Date;
  instructorName: string;
  lessonCount: number;
  coverKey: string | null;
  coverWidth: number | null;
  coverHeight: number | null;
};

/**
 * Escapes SQLite `LIKE` metacharacters (`%`, `_`) and the escape
 * character itself (`\`) in a user-supplied search term, so it can only
 * ever match its own literal characters - never act as a wildcard.
 * Verified empirically against this project's actual better-sqlite3
 * adapter (not assumed from Postgres-flavoured documentation): without
 * this, a bare `%` or `_` in a search term matched nearly every course
 * in the catalogue, which is exactly the Prisma `contains` limitation
 * this project works around. See docs/API.md "Search implementation".
 */
function escapeLikeTerm(term: string): string {
  return term.replace(/\\/g, "\\\\").replace(/%/g, "\\%").replace(/_/g, "\\_");
}

/**
 * Builds the full `WHERE` clause as one composed, parameterised
 * `Prisma.sql` fragment - every value (`category`, `level`, the LIKE
 * pattern) is bound as a query parameter via `Prisma.sql`'s own tagged-
 * template interpolation, never concatenated into the SQL string. This
 * is what "never interpolate user-controlled search terms into raw SQL"
 * means in practice: the string template only ever contains fixed SQL
 * syntax, and `${...}` holes are always parameter bindings, regardless
 * of what the caller passes.
 */
function buildPublishedWhereSql(filters: CourseDiscoveryFilters): Prisma.Sql {
  const fragments: Prisma.Sql[] = [Prisma.sql`"status" = 'PUBLISHED'`];
  if (filters.category) fragments.push(Prisma.sql`"category" = ${filters.category}`);
  if (filters.level) fragments.push(Prisma.sql`"level" = ${filters.level}`);
  if (filters.search) {
    const pattern = `%${escapeLikeTerm(filters.search)}%`;
    fragments.push(
      Prisma.sql`("title" LIKE ${pattern} ESCAPE '\\' OR "description" LIKE ${pattern} ESCAPE '\\')`,
    );
  }

  let whereSql = fragments[0];
  for (let i = 1; i < fragments.length; i++) {
    whereSql = Prisma.sql`${whereSql} AND ${fragments[i]}`;
  }
  return whereSql;
}

/**
 * Every ordering is an allowlisted, hand-written SQL fragment selected
 * by a `switch` over the validated `CourseSort` union - never a raw
 * sort expression built from client input. Each branch includes `"id"`
 * as a deterministic tie-breaker, so two courses with an identical
 * price, title, or `createdAt` still sort in a stable, repeatable order
 * instead of drifting between otherwise-identical requests.
 *
 * Title sorting uses SQLite's built-in `NOCASE` collation, which
 * case-folds the ASCII A-Z/a-z range before comparing (so "apple" and
 * "Apple" sort together by letter rather than every uppercase title
 * sorting before every lowercase one). This is still not a locale-aware
 * collation - accented Latin characters and non-ASCII scripts are not
 * case-folded by `NOCASE`, the same documented limitation as search. See
 * docs/API.md "Sorting".
 */
function buildOrderBySql(sort: CourseSort): Prisma.Sql {
  switch (sort) {
    case "price-asc":
      return Prisma.sql`"priceCents" ASC, "id" ASC`;
    case "price-desc":
      return Prisma.sql`"priceCents" DESC, "id" ASC`;
    case "title-asc":
      return Prisma.sql`"title" COLLATE NOCASE ASC, "id" ASC`;
    case "newest":
      return Prisma.sql`"createdAt" DESC, "id" ASC`;
  }
}

type RawCourseDiscoveryRow = {
  id: string;
  title: string;
  slug: string;
  description: string;
  category: Category;
  level: Level;
  priceCents: number;
  createdAt: Date;
  instructorName: string;
  lessonCount: bigint;
  coverKey: string | null;
  coverWidth: number | null;
  coverHeight: number | null;
};

/**
 * Direct Prisma access for the Course model. Contains no business rules
 * or authorization decisions - callers (the service layer) decide what
 * the data means, who may see it, and how writes are scoped.
 */
export const courseRepository = {
  /**
   * The Day 5 catalogue discovery query: published courses matching
   * `filters`, in `sort` order, for one page of `pageSize` starting at
   * `page` (1-indexed). Count and rows are read from the same `WHERE`
   * clause - not two separately-maintained conditions that could drift
   * apart and disagree on the total. Both queries run inside one
   * `prisma.$transaction([...])` (not `Promise.all`), so they read a
   * single consistent snapshot: a concurrent publish/unpublish landing
   * between the two statements can no longer produce a `totalCount` and
   * a page of `rows` that disagree with each other. Uses `$queryRaw`
   * specifically for the search condition (see `buildPublishedWhereSql`
   * / `escapeLikeTerm`) - everything else here could use the plain
   * Prisma query builder, but splitting the filter into "some
   * conditions via the builder, one via raw SQL" would mean two
   * different representations of "the current filter" to keep in sync,
   * so the whole discovery query is expressed the same way.
   */
  async searchPublished(
    filters: CourseDiscoveryFilters,
    sort: CourseSort,
    page: number,
    pageSize: number,
  ): Promise<{ rows: CourseDiscoveryRow[]; totalCount: number }> {
    const whereSql = buildPublishedWhereSql(filters);
    const orderSql = buildOrderBySql(sort);
    const skip = (page - 1) * pageSize;

    const [countRows, rawRows] = await prisma.$transaction([
      prisma.$queryRaw<{ count: bigint }[]>(
        Prisma.sql`SELECT COUNT(*) as "count" FROM "courses" WHERE ${whereSql}`,
      ),
      prisma.$queryRaw<RawCourseDiscoveryRow[]>(Prisma.sql`
        SELECT
          "courses"."id" as "id",
          "courses"."title" as "title",
          "courses"."slug" as "slug",
          "courses"."description" as "description",
          "courses"."category" as "category",
          "courses"."level" as "level",
          "courses"."priceCents" as "priceCents",
          "courses"."createdAt" as "createdAt",
          "courses"."coverKey" as "coverKey",
          "courses"."coverWidth" as "coverWidth",
          "courses"."coverHeight" as "coverHeight",
          "users"."name" as "instructorName",
          (SELECT COUNT(*) FROM "lessons" WHERE "lessons"."courseId" = "courses"."id") as "lessonCount"
        FROM "courses"
        JOIN "users" ON "users"."id" = "courses"."instructorId"
        WHERE ${whereSql}
        ORDER BY ${orderSql}
        LIMIT ${pageSize} OFFSET ${skip}
      `),
    ]);

    return {
      totalCount: Number(countRows[0]?.count ?? 0),
      rows: rawRows.map((row) => ({ ...row, lessonCount: Number(row.lessonCount) })),
    };
  },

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
        coverKey: true,
        coverWidth: true,
        coverHeight: true,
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
        updatedAt: true,
        coverKey: true,
        coverWidth: true,
        coverHeight: true,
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
        updatedAt: true,
        coverKey: true,
        coverWidth: true,
        coverHeight: true,
        statusChangedAt: true,
        statusChangedBy: { select: { name: true } },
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

  /**
   * Minimal lookup by slug for the cover-delivery route - just enough
   * to verify the requested key belongs to this exact course and to
   * apply the same visibility policy (`canViewCourse`) every other read
   * uses. Never selects anything beyond what that one decision needs.
   */
  async findBySlugForCover(slug: string) {
    return prisma.course.findUnique({
      where: { slug },
      select: {
        id: true,
        instructorId: true,
        status: true,
        coverKey: true,
      },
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
      coverKey: string | null;
      coverWidth: number | null;
      coverHeight: number | null;
      statusChangedAt: Date | null;
      statusChangedById: string | null;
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

  /**
   * The same ownership-scoped update as `updateOwnedByInstructor`, but
   * additionally guarded by the cover key the caller expects to still
   * be current. Two concurrent cover replacements both read the same
   * starting `coverKey` before either writes; an unconditional update
   * would let the second one silently overwrite the first's result
   * while both independently (and redundantly) delete the shared OLD
   * key - never the first request's own, now-orphaned new file, since
   * neither caller's closure ever held that value. Scoping the WHERE
   * clause by the expected current `coverKey` makes the second write
   * find 0 matching rows instead, so its caller can detect the conflict
   * and clean up its own just-written file immediately rather than
   * leaving it permanently orphaned.
   */
  async updateCoverIfCurrentKeyMatches(
    courseId: string,
    scopeInstructorId: string | null,
    expectedCurrentCoverKey: string | null,
    data: {
      coverKey: string | null;
      coverWidth: number | null;
      coverHeight: number | null;
    },
  ): Promise<{ count: number }> {
    return prisma.course.updateMany({
      where: {
        id: courseId,
        ...(scopeInstructorId ? { instructorId: scopeInstructorId } : {}),
        coverKey: expectedCurrentCoverKey,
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
