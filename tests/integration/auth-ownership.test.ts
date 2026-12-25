import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { PrismaBetterSqlite3 } from "@prisma/adapter-better-sqlite3";
import { Category, Level, PrismaClient, PublicationStatus, Role } from "@prisma/client";
import {
  applyMigrations,
  createTestDatabaseUrl,
  destroyTestDatabase,
} from "./helpers/test-db";

describe("data-layer ownership scoping", () => {
  let dbUrl: string;
  let setupClient: PrismaClient;
  let getEnrollmentsForStudent: (typeof import("@/server/services/enrollment-service"))["getEnrollmentsForStudent"];
  let getCoursesForInstructor: (typeof import("@/server/services/course-service"))["getCoursesForInstructor"];

  let studentAId: string;
  let studentBId: string;
  let instructorAId: string;
  let instructorBId: string;

  beforeAll(async () => {
    dbUrl = createTestDatabaseUrl();
    applyMigrations(dbUrl);
    process.env.DATABASE_URL = dbUrl;

    setupClient = new PrismaClient({ adapter: new PrismaBetterSqlite3({ url: dbUrl }) });

    const [studentA, studentB, instructorA, instructorB] = await Promise.all([
      setupClient.user.create({
        data: {
          name: "Student A",
          email: "ownership-student-a@example.com",
          passwordHash: "x",
          role: Role.STUDENT,
        },
      }),
      setupClient.user.create({
        data: {
          name: "Student B",
          email: "ownership-student-b@example.com",
          passwordHash: "x",
          role: Role.STUDENT,
        },
      }),
      setupClient.user.create({
        data: {
          name: "Instructor A",
          email: "ownership-instructor-a@example.com",
          passwordHash: "x",
          role: Role.INSTRUCTOR,
        },
      }),
      setupClient.user.create({
        data: {
          name: "Instructor B",
          email: "ownership-instructor-b@example.com",
          passwordHash: "x",
          role: Role.INSTRUCTOR,
        },
      }),
    ]);
    studentAId = studentA.id;
    studentBId = studentB.id;
    instructorAId = instructorA.id;
    instructorBId = instructorB.id;

    const [courseA, courseB] = await Promise.all([
      setupClient.course.create({
        data: {
          title: "Course Owned By A",
          slug: "course-owned-by-a",
          description: "d",
          category: Category.DEVELOPMENT,
          level: Level.BEGINNER,
          priceCents: 1000,
          instructorId: instructorAId,
          // getEnrollmentsForStudent() is PUBLISHED-only as of Day 3 - a
          // fixture created without this would default to DRAFT and
          // silently vanish from the enrolment-visibility assertion below.
          status: PublicationStatus.PUBLISHED,
          publishedAt: new Date(),
        },
      }),
      setupClient.course.create({
        data: {
          title: "Course Owned By B",
          slug: "course-owned-by-b",
          description: "d",
          category: Category.DESIGN,
          level: Level.BEGINNER,
          priceCents: 2000,
          instructorId: instructorBId,
          status: PublicationStatus.PUBLISHED,
          publishedAt: new Date(),
        },
      }),
    ]);

    await setupClient.enrollment.create({
      data: { studentId: studentAId, courseId: courseA.id },
    });
    await setupClient.enrollment.create({
      data: { studentId: studentBId, courseId: courseB.id },
    });

    ({ getEnrollmentsForStudent } = await import("@/server/services/enrollment-service"));
    ({ getCoursesForInstructor } = await import("@/server/services/course-service"));
  });

  afterAll(async () => {
    await setupClient.$disconnect();
    destroyTestDatabase(dbUrl);
  });

  it("a student only ever sees their own enrolments", async () => {
    const enrollmentsA = await getEnrollmentsForStudent(studentAId);
    expect(enrollmentsA).toHaveLength(1);
    expect(enrollmentsA[0].course.title).toBe("Course Owned By A");
    // Progress is derived at read time from LessonCompletion rows (see
    // docs/DATABASE.md "Progress derivation") - this fixture creates no
    // completions, so 0% is the correct, current value, not a leftover
    // legacy `Enrollment.progress` number.
    expect(enrollmentsA[0].progress).toBe(0);

    const enrollmentsB = await getEnrollmentsForStudent(studentBId);
    expect(enrollmentsB).toHaveLength(1);
    expect(enrollmentsB[0].course.title).toBe("Course Owned By B");
  });

  it("an instructor only ever sees their own courses, never another instructor's", async () => {
    const coursesA = await getCoursesForInstructor(instructorAId);
    expect(coursesA).toHaveLength(1);
    expect(coursesA[0].title).toBe("Course Owned By A");

    const coursesB = await getCoursesForInstructor(instructorBId);
    expect(coursesB).toHaveLength(1);
    expect(coursesB[0].title).toBe("Course Owned By B");
  });

  it("a student with no enrolments gets an empty array, not an error", async () => {
    const freshStudent = await setupClient.user.create({
      data: {
        name: "Fresh Student",
        email: "fresh-student@example.com",
        passwordHash: "x",
        role: Role.STUDENT,
      },
    });
    const enrollments = await getEnrollmentsForStudent(freshStudent.id);
    expect(enrollments).toEqual([]);
  });

  it("an instructor with no courses gets an empty array, not an error", async () => {
    const freshInstructor = await setupClient.user.create({
      data: {
        name: "Fresh Instructor",
        email: "fresh-instructor@example.com",
        passwordHash: "x",
        role: Role.INSTRUCTOR,
      },
    });
    const courses = await getCoursesForInstructor(freshInstructor.id);
    expect(courses).toEqual([]);
  });
});
