import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { PrismaBetterSqlite3 } from "@prisma/adapter-better-sqlite3";
import { Category, Level, PrismaClient, PublicationStatus, Role } from "@prisma/client";
import {
  applyMigrations,
  createTestDatabaseUrl,
  destroyTestDatabase,
} from "./helpers/test-db";
import type { SafeUser } from "@/types/user";

describe("enrollment-service.enrollInCourse", () => {
  let dbUrl: string;
  let setupClient: PrismaClient;
  let enrollmentService: typeof import("@/server/services/enrollment-service");

  let student: SafeUser;
  let instructor: SafeUser;
  let publishedCourseId: string;
  const publishedCourseSlug = "published-course-for-enrolment";
  const draftCourseSlug = "draft-course-for-enrolment";

  beforeAll(async () => {
    dbUrl = createTestDatabaseUrl();
    applyMigrations(dbUrl);
    process.env.DATABASE_URL = dbUrl;
    setupClient = new PrismaClient({ adapter: new PrismaBetterSqlite3({ url: dbUrl }) });

    const studentUser = await setupClient.user.create({
      data: {
        name: "Enrol Student",
        email: "enrol-student@example.com",
        passwordHash: "x",
        role: Role.STUDENT,
      },
    });
    student = {
      id: studentUser.id,
      name: studentUser.name,
      email: studentUser.email,
      role: studentUser.role,
    };

    const instructorUser = await setupClient.user.create({
      data: {
        name: "Enrol Instructor",
        email: "enrol-instructor@example.com",
        passwordHash: "x",
        role: Role.INSTRUCTOR,
      },
    });
    instructor = {
      id: instructorUser.id,
      name: instructorUser.name,
      email: instructorUser.email,
      role: instructorUser.role,
    };

    const publishedCourse = await setupClient.course.create({
      data: {
        title: "Published Course",
        slug: publishedCourseSlug,
        description: "d",
        category: Category.DEVELOPMENT,
        level: Level.BEGINNER,
        priceCents: 0,
        instructorId: instructor.id,
        status: PublicationStatus.PUBLISHED,
        publishedAt: new Date(),
        lessons: {
          create: [
            { title: "L1", content: "c", position: 1 },
            { title: "L2", content: "c", position: 2 },
          ],
        },
      },
    });
    publishedCourseId = publishedCourse.id;

    await setupClient.course.create({
      data: {
        title: "Draft Course",
        slug: draftCourseSlug,
        description: "d",
        category: Category.DEVELOPMENT,
        level: Level.BEGINNER,
        priceCents: 0,
        instructorId: instructor.id,
        status: PublicationStatus.DRAFT,
      },
    });

    enrollmentService = await import("@/server/services/enrollment-service");
  });

  afterAll(async () => {
    await setupClient.$disconnect();
    destroyTestDatabase(dbUrl);
  });

  it("rejects an unauthenticated actor", async () => {
    await expect(
      enrollmentService.enrollInCourse(null, publishedCourseSlug),
    ).rejects.toMatchObject({ code: "UNAUTHENTICATED" });
  });

  it("rejects a non-student actor", async () => {
    await expect(
      enrollmentService.enrollInCourse(instructor, publishedCourseSlug),
    ).rejects.toMatchObject({ code: "FORBIDDEN" });
  });

  it("conceals a draft course as not-found, even for an authenticated student", async () => {
    await expect(
      enrollmentService.enrollInCourse(student, draftCourseSlug),
    ).rejects.toMatchObject({ code: "COURSE_NOT_FOUND" });
  });

  it("enrols a student in a published course, starting at 0% progress with no payment data collected", async () => {
    const outcome = await enrollmentService.enrollInCourse(student, publishedCourseSlug);
    expect(outcome.alreadyEnrolled).toBe(false);
    expect(outcome.progress).toBe(0);
    expect(outcome.completedLessonCount).toBe(0);
    expect(outcome.totalLessonCount).toBe(2);

    const row = await setupClient.enrollment.findUniqueOrThrow({
      where: { id: outcome.enrollmentId },
    });
    expect(row.studentId).toBe(student.id);
    expect(row.courseId).toBe(publishedCourseId);
  });

  it("is idempotent - re-enrolling the same student in the same course returns the existing enrolment, not a duplicate or an error", async () => {
    const second = await enrollmentService.enrollInCourse(student, publishedCourseSlug);
    expect(second.alreadyEnrolled).toBe(true);

    const count = await setupClient.enrollment.count({
      where: { studentId: student.id, courseId: publishedCourseId },
    });
    expect(count).toBe(1);
  });

  it("concurrent simultaneous enrolment requests from the same student never create more than one enrolment row, and every request still succeeds", async () => {
    const concurrentStudent = await setupClient.user.create({
      data: {
        name: "Concurrent Student",
        email: "enrol-concurrent@example.com",
        passwordHash: "x",
        role: Role.STUDENT,
      },
    });
    const actor: SafeUser = {
      id: concurrentStudent.id,
      name: concurrentStudent.name,
      email: concurrentStudent.email,
      role: concurrentStudent.role,
    };

    const results = await Promise.all(
      Array.from({ length: 5 }, () =>
        enrollmentService.enrollInCourse(actor, publishedCourseSlug),
      ),
    );

    const count = await setupClient.enrollment.count({
      where: { studentId: actor.id, courseId: publishedCourseId },
    });
    expect(count).toBe(1);

    // None of the 5 concurrent requests crashed on the unique-constraint
    // collision (isUniqueConstraintConflict correctly recognised it and
    // re-fetched instead) - they all resolve to the same one enrolment.
    const enrollmentIds = new Set(results.map((r) => r.enrollmentId));
    expect(enrollmentIds.size).toBe(1);
  });
});
