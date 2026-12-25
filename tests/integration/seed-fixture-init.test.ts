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
  // file runs - the subprocess just needs to inherit that same value.
  execSync("npx tsx prisma/seed.ts", {
    cwd: projectRoot,
    env: { ...process.env, DATABASE_URL: databaseUrl },
    stdio: "pipe",
  });
}

/**
 * The exact regression required by the Day 4 advisor-review
 * refinements: a fictional seed enrolment's one-time completion
 * backfill must never be re-applied, even after every completion is
 * deliberately removed - "zero completions right now" is not a safe
 * signal that initialisation never happened (a student, or a reviewer
 * testing the unmark flow, can legitimately clear everything and
 * return to 0%). The real seed script is run as a subprocess (not
 * re-implemented here) so this test proves the actual shipped
 * behaviour, not a model of it.
 */
describe("seed fixture-completion initialisation is a true one-time event", () => {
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

  it("initialises a fictional enrolment, deliberately removes ALL completion records, reruns the actual seed script, and confirms progress remains at zero", async () => {
    const student = await client.user.findUniqueOrThrow({
      where: { email: "olivia.bennett@example.com" },
    });
    const course = await client.course.findUniqueOrThrow({
      where: { slug: "modern-javascript-foundations" },
    });
    const enrollment = await client.enrollment.findUniqueOrThrow({
      where: { studentId_courseId: { studentId: student.id, courseId: course.id } },
    });

    // Sanity check: the first seed run actually backfilled something
    // (this fixture's legacy progress is 80% of a 5-lesson course).
    const initialCount = await client.lessonCompletion.count({
      where: { enrollmentId: enrollment.id },
    });
    expect(initialCount).toBeGreaterThan(0);

    const init = await client.seedFixtureInit.findUnique({
      where: { enrollmentId: enrollment.id },
    });
    expect(init).not.toBeNull();

    // Deliberately clear every completion - simulating a student (or a
    // reviewer testing the unmark flow) unmarking everything.
    await client.lessonCompletion.deleteMany({ where: { enrollmentId: enrollment.id } });
    const clearedCount = await client.lessonCompletion.count({
      where: { enrollmentId: enrollment.id },
    });
    expect(clearedCount).toBe(0);

    runSeed(dbUrl);

    const afterReseed = await client.lessonCompletion.count({
      where: { enrollmentId: enrollment.id },
    });
    expect(afterReseed).toBe(0);

    // The marker itself must also be left exactly as it was - not
    // deleted, not recreated with a new id/timestamp.
    const initAfterReseed = await client.seedFixtureInit.findUniqueOrThrow({
      where: { enrollmentId: enrollment.id },
    });
    expect(initAfterReseed.id).toBe(init?.id);
  }, 60_000);

  it("a genuinely new fixture enrolment (never initialised before) still gets its intended initial completions", async () => {
    const student = await client.user.findUniqueOrThrow({
      where: { email: "daniel.okafor@example.com" },
    });
    const course = await client.course.findUniqueOrThrow({
      where: { slug: "modern-javascript-foundations" },
    });
    const existing = await client.enrollment.findUniqueOrThrow({
      where: { studentId_courseId: { studentId: student.id, courseId: course.id } },
    });
    // Deleting the enrolment has no FK/cascade onto seed_fixture_inits
    // (it's bookkeeping, not a domain relation) - the old marker row
    // becomes a harmless orphan, and the recreated enrolment gets a
    // brand-new id with no marker of its own yet.
    await client.enrollment.delete({ where: { id: existing.id } });

    runSeed(dbUrl);

    const recreated = await client.enrollment.findUniqueOrThrow({
      where: { studentId_courseId: { studentId: student.id, courseId: course.id } },
    });
    expect(recreated.id).not.toBe(existing.id);

    const completions = await client.lessonCompletion.count({
      where: { enrollmentId: recreated.id },
    });
    // This fixture's legacy progress is 100% of a 5-lesson course.
    expect(completions).toBe(5);
  }, 60_000);
});
