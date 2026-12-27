-- Day 5: expand the courses.category CHECK constraint to accept the new
-- BUSINESS category. Prisma's schema language has no representation for
-- a hand-written CHECK constraint, so adding BUSINESS to the `Category`
-- enum in schema.prisma alone produces no schema drift for `prisma
-- migrate diff` to detect - this migration is hand-authored, following
-- the exact RedefineTables pattern Prisma itself generated for this same
-- table in 20261223132414_add_course_publication_state (the only way
-- SQLite can change a CHECK constraint is to rebuild the table).
--
-- This preserves, unchanged: every existing column, the priceCents/level/
-- status CHECK constraints, the slug unique index, every other index, the
-- instructorId foreign key (and its RESTRICT/CASCADE behaviour), and -
-- critically - every existing row's `id` (INSERT...SELECT copies ids
-- verbatim). Lesson, Enrollment and LessonCompletion all reference
-- courses.id (directly or, for LessonCompletion, via the Day 4 composite
-- foreign keys through Lesson/Enrollment) - none of those tables are
-- touched by this migration, and PRAGMA foreign_keys=OFF for the
-- duration of the rebuild means the transient DROP TABLE "courses" does
-- not cascade-delete anything that references it, exactly as it did not
-- in the Day 3 migration that established this pattern.
-- RedefineTables
PRAGMA defer_foreign_keys=ON;
PRAGMA foreign_keys=OFF;
CREATE TABLE "new_courses" (
    "id" TEXT NOT NULL PRIMARY KEY,
    "title" TEXT NOT NULL,
    "slug" TEXT NOT NULL,
    "description" TEXT NOT NULL,
    "category" TEXT NOT NULL,
    "level" TEXT NOT NULL,
    "priceCents" INTEGER NOT NULL DEFAULT 0,
    "instructorId" TEXT NOT NULL,
    "status" TEXT NOT NULL DEFAULT 'DRAFT',
    "publishedAt" DATETIME,
    "createdAt" DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" DATETIME NOT NULL,
    CONSTRAINT "courses_instructorId_fkey" FOREIGN KEY ("instructorId") REFERENCES "users" ("id") ON DELETE RESTRICT ON UPDATE CASCADE,
    CONSTRAINT "courses_priceCents_check" CHECK ("priceCents" >= 0),
    CONSTRAINT "courses_category_check" CHECK ("category" IN ('DEVELOPMENT', 'DESIGN', 'DATA_SCIENCE', 'BUSINESS')),
    CONSTRAINT "courses_level_check" CHECK ("level" IN ('BEGINNER', 'INTERMEDIATE', 'ADVANCED')),
    CONSTRAINT "courses_status_check" CHECK ("status" IN ('DRAFT', 'PUBLISHED'))
);
INSERT INTO "new_courses" ("id", "title", "slug", "description", "category", "level", "priceCents", "instructorId", "status", "publishedAt", "createdAt", "updatedAt") SELECT "id", "title", "slug", "description", "category", "level", "priceCents", "instructorId", "status", "publishedAt", "createdAt", "updatedAt" FROM "courses";
DROP TABLE "courses";
ALTER TABLE "new_courses" RENAME TO "courses";
CREATE UNIQUE INDEX "courses_slug_key" ON "courses"("slug");
CREATE INDEX "courses_instructorId_idx" ON "courses"("instructorId");
CREATE INDEX "courses_category_idx" ON "courses"("category");
CREATE INDEX "courses_level_idx" ON "courses"("level");
CREATE INDEX "courses_status_idx" ON "courses"("status");
PRAGMA foreign_keys=ON;
PRAGMA defer_foreign_keys=OFF;
