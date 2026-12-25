-- CreateTable
CREATE TABLE "lesson_completions" (
    "id" TEXT NOT NULL PRIMARY KEY,
    "enrollmentId" TEXT NOT NULL,
    "lessonId" TEXT NOT NULL,
    "courseId" TEXT NOT NULL,
    "completedAt" DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
    CONSTRAINT "lesson_completions_enrollmentId_courseId_fkey" FOREIGN KEY ("enrollmentId", "courseId") REFERENCES "enrollments" ("id", "courseId") ON DELETE CASCADE ON UPDATE CASCADE,
    CONSTRAINT "lesson_completions_lessonId_courseId_fkey" FOREIGN KEY ("lessonId", "courseId") REFERENCES "lessons" ("id", "courseId") ON DELETE CASCADE ON UPDATE CASCADE
);

-- CreateTable
CREATE TABLE "seed_fixture_inits" (
    "id" TEXT NOT NULL PRIMARY KEY,
    "enrollmentId" TEXT NOT NULL,
    "initializedAt" DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP
);

-- CreateIndex
CREATE INDEX "lesson_completions_lessonId_idx" ON "lesson_completions"("lessonId");

-- CreateIndex
CREATE UNIQUE INDEX "lesson_completions_enrollmentId_lessonId_key" ON "lesson_completions"("enrollmentId", "lessonId");

-- CreateIndex
CREATE UNIQUE INDEX "seed_fixture_inits_enrollmentId_key" ON "seed_fixture_inits"("enrollmentId");

-- CreateIndex
CREATE UNIQUE INDEX "enrollments_id_courseId_key" ON "enrollments"("id", "courseId");

-- CreateIndex
CREATE UNIQUE INDEX "lessons_id_courseId_key" ON "lessons"("id", "courseId");

