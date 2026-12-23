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
    CONSTRAINT "courses_category_check" CHECK ("category" IN ('DEVELOPMENT', 'DESIGN', 'DATA_SCIENCE')),
    CONSTRAINT "courses_level_check" CHECK ("level" IN ('BEGINNER', 'INTERMEDIATE', 'ADVANCED')),
    CONSTRAINT "courses_status_check" CHECK ("status" IN ('DRAFT', 'PUBLISHED'))
);
INSERT INTO "new_courses" ("category", "createdAt", "description", "id", "instructorId", "level", "priceCents", "slug", "title", "updatedAt") SELECT "category", "createdAt", "description", "id", "instructorId", "level", "priceCents", "slug", "title", "updatedAt" FROM "courses";
DROP TABLE "courses";
ALTER TABLE "new_courses" RENAME TO "courses";

-- Historical backfill, not an ongoing default: every row that existed
-- before this migration ran was created under the pre-Day-3 schema,
-- where "a course row exists" meant "it's publicly visible" - so those
-- rows become PUBLISHED here, once. The column's own DEFAULT above
-- ('DRAFT') governs every row inserted after this point. See
-- docs/DATABASE.md "Publication state migration".
UPDATE "courses" SET "status" = 'PUBLISHED', "publishedAt" = "createdAt";

CREATE UNIQUE INDEX "courses_slug_key" ON "courses"("slug");
CREATE INDEX "courses_instructorId_idx" ON "courses"("instructorId");
CREATE INDEX "courses_category_idx" ON "courses"("category");
CREATE INDEX "courses_level_idx" ON "courses"("level");
CREATE INDEX "courses_status_idx" ON "courses"("status");
PRAGMA foreign_keys=ON;
PRAGMA defer_foreign_keys=OFF;
