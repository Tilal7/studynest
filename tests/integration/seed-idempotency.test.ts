import { execSync } from "node:child_process";
import path from "node:path";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { PrismaBetterSqlite3 } from "@prisma/adapter-better-sqlite3";
import { PrismaClient } from "@prisma/client";
import {
  applyMigrations,
  createTestDatabaseUrl,
  destroyTestDatabase,
} from "./helpers/test-db";

const projectRoot = path.resolve(__dirname, "../..");

function runSeed(databaseUrl: string): void {
  // AUTH_SECRET is always already set by tests/setup.ts (a freshly
  // generated random value, never a hardcoded literal) before any test
  // file runs - the subprocess just needs to inherit that same value,
  // not have its own fallback.
  execSync("npx tsx prisma/seed.ts", {
    cwd: projectRoot,
    env: { ...process.env, DATABASE_URL: databaseUrl },
    stdio: "pipe",
  });
}

/**
 * Runs the real `prisma/seed.ts` script twice against an isolated
 * database (via `execSync`, the same pattern `applyMigrations` already
 * uses for real `prisma migrate deploy`), simulating an instructor
 * deleting a seeded lesson and a student's progress changing in
 * between - the exact "reseeding must not undo real, instructor/
 * student-driven state" scenario flagged in review.
 */
describe("seed idempotency preserves instructor/student-driven changes", () => {
  let dbUrl: string;
  let client: PrismaClient;

  beforeAll(() => {
    dbUrl = createTestDatabaseUrl();
    applyMigrations(dbUrl);
    runSeed(dbUrl);
    client = new PrismaClient({ adapter: new PrismaBetterSqlite3({ url: dbUrl }) });
  }, 60_000);

  afterAll(async () => {
    await client.$disconnect();
    destroyTestDatabase(dbUrl);
  });

  it("a lesson deleted by an instructor is not resurrected by a later reseed", async () => {
    const course = await client.course.findUniqueOrThrow({
      where: { slug: "modern-javascript-foundations" },
    });
    const firstLesson = await client.lesson.findUniqueOrThrow({
      where: { courseId_position: { courseId: course.id, position: 1 } },
    });

    await client.lesson.delete({ where: { id: firstLesson.id } });

    runSeed(dbUrl);

    const stillDeleted = await client.lesson.findUnique({
      where: { courseId_position: { courseId: course.id, position: 1 } },
    });
    expect(stillDeleted).toBeNull();
  }, 60_000);

  it("a student's changed enrolment progress is not reset by a later reseed", async () => {
    const student = await client.user.findUniqueOrThrow({
      where: { email: "olivia.bennett@example.com" },
    });
    const course = await client.course.findUniqueOrThrow({
      where: { slug: "python-for-data-analysis" },
    });
    const enrollment = await client.enrollment.findUniqueOrThrow({
      where: { studentId_courseId: { studentId: student.id, courseId: course.id } },
    });
    expect(enrollment.progress).not.toBe(99);

    await client.enrollment.update({
      where: { id: enrollment.id },
      data: { progress: 99 },
    });

    runSeed(dbUrl);

    const unchanged = await client.enrollment.findUniqueOrThrow({
      where: { id: enrollment.id },
    });
    expect(unchanged.progress).toBe(99);
  }, 60_000);

  it("a genuinely new enrolment for an existing seeded student/course pair that didn't exist yet is still created normally", async () => {
    // Sanity check that create-if-missing doesn't accidentally mean
    // "never create anything" - delete one enrolment entirely, reseed,
    // and confirm the script re-creates exactly that one (since,
    // unlike the lesson case, there is no "was this course brand new"
    // signal for enrolments - each one is independently idempotent).
    const student = await client.user.findUniqueOrThrow({
      where: { email: "daniel.okafor@example.com" },
    });
    const course = await client.course.findUniqueOrThrow({
      where: { slug: "modern-javascript-foundations" },
    });
    const existing = await client.enrollment.findUniqueOrThrow({
      where: { studentId_courseId: { studentId: student.id, courseId: course.id } },
    });
    await client.enrollment.delete({ where: { id: existing.id } });

    runSeed(dbUrl);

    const recreated = await client.enrollment.findUnique({
      where: { studentId_courseId: { studentId: student.id, courseId: course.id } },
    });
    expect(recreated).not.toBeNull();
    expect(recreated?.progress).toBe(existing.progress);
  }, 60_000);
});
