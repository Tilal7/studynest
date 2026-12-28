-- Day 6: add course cover-image metadata (coverKey/coverWidth/coverHeight)
-- and publication status-change attribution (statusChangedAt/
-- statusChangedById). Introducing the statusChangedBy relation forces
-- Prisma to rebuild the table (SQLite cannot add a FOREIGN KEY-
-- constrained column via a plain ALTER TABLE ADD COLUMN the way it can
-- add other nullable columns) - this migration follows the same
-- RedefineTables pattern as 20261223132414_add_course_publication_state
-- and 20261227101008_add_business_category.
--
-- CRITICAL: Prisma's auto-generated version of this migration (from
-- `prisma migrate dev --create-only`) silently DROPPED all four existing
-- hand-written CHECK constraints below, because schema.prisma has no
-- representation for them and Prisma's diff engine only reproduces what
-- it knows about. This hand-edited version restores every one of them
-- verbatim (same names, same definitions) and adds two new, analogous
-- constraints for the new coverWidth/coverHeight columns. Every existing
-- column, the slug unique index, every other index, and the
-- instructorId foreign key (RESTRICT/CASCADE) are preserved unchanged.
-- `id` is copied verbatim via INSERT...SELECT, and
-- PRAGMA foreign_keys=OFF for the duration of the rebuild means the
-- transient DROP TABLE "courses" does not cascade-delete anything that
-- references it (Lesson, Enrollment, and LessonCompletion via its Day 4
-- composite foreign keys) - none of those tables are touched here.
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
    "coverKey" TEXT,
    "coverWidth" INTEGER,
    "coverHeight" INTEGER,
    "statusChangedAt" DATETIME,
    "statusChangedById" TEXT,
    CONSTRAINT "courses_statusChangedById_fkey" FOREIGN KEY ("statusChangedById") REFERENCES "users" ("id") ON DELETE SET NULL ON UPDATE CASCADE,
    CONSTRAINT "courses_instructorId_fkey" FOREIGN KEY ("instructorId") REFERENCES "users" ("id") ON DELETE RESTRICT ON UPDATE CASCADE,
    CONSTRAINT "courses_priceCents_check" CHECK ("priceCents" >= 0),
    CONSTRAINT "courses_category_check" CHECK ("category" IN ('DEVELOPMENT', 'DESIGN', 'DATA_SCIENCE', 'BUSINESS')),
    CONSTRAINT "courses_level_check" CHECK ("level" IN ('BEGINNER', 'INTERMEDIATE', 'ADVANCED')),
    CONSTRAINT "courses_status_check" CHECK ("status" IN ('DRAFT', 'PUBLISHED')),
    CONSTRAINT "courses_coverWidth_check" CHECK ("coverWidth" IS NULL OR "coverWidth" > 0),
    CONSTRAINT "courses_coverHeight_check" CHECK ("coverHeight" IS NULL OR "coverHeight" > 0)
);
INSERT INTO "new_courses" ("id", "title", "slug", "description", "category", "level", "priceCents", "instructorId", "status", "publishedAt", "createdAt", "updatedAt") SELECT "id", "title", "slug", "description", "category", "level", "priceCents", "instructorId", "status", "publishedAt", "createdAt", "updatedAt" FROM "courses";
DROP TABLE "courses";
ALTER TABLE "new_courses" RENAME TO "courses";
CREATE UNIQUE INDEX "courses_slug_key" ON "courses"("slug");
CREATE UNIQUE INDEX "courses_coverKey_key" ON "courses"("coverKey");
CREATE INDEX "courses_instructorId_idx" ON "courses"("instructorId");
CREATE INDEX "courses_category_idx" ON "courses"("category");
CREATE INDEX "courses_level_idx" ON "courses"("level");
CREATE INDEX "courses_status_idx" ON "courses"("status");
CREATE INDEX "courses_statusChangedById_idx" ON "courses"("statusChangedById");
PRAGMA foreign_keys=ON;
PRAGMA defer_foreign_keys=OFF;
