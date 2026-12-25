import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { PrismaBetterSqlite3 } from "@prisma/adapter-better-sqlite3";
import { Category, Level, PrismaClient, Role } from "@prisma/client";
import {
  applyMigrations,
  createTestDatabaseUrl,
  destroyTestDatabase,
} from "./helpers/test-db";

/**
 * Database-level integrity for LessonCompletion, exercised directly
 * through Prisma Client - deliberately bypassing
 * `completion-service.ts` entirely, since the point of the composite
 * foreign-key design (docs/DATABASE.md "LessonCompletion cross-course
 * integrity") is that these guarantees hold even if a future code path
 * forgets to call the service layer. If any of these assertions ever
 * required the service's own validation to pass, the database design
 * would not actually be doing the job it's documented as doing.
 */
describe("LessonCompletion database-level integrity (bypassing the service layer)", () => {
  let dbUrl: string;
  let prisma: PrismaClient;

  let studentId: string;
  let instructorId: string;
  let courseAId: string;
  let courseBId: string;
  let lessonA1Id: string;
  let lessonB1Id: string;
  let enrollmentAId: string;

  beforeAll(async () => {
    dbUrl = createTestDatabaseUrl();
    applyMigrations(dbUrl);
    prisma = new PrismaClient({ adapter: new PrismaBetterSqlite3({ url: dbUrl }) });

    const instructor = await prisma.user.create({
      data: {
        name: "Instructor",
        email: "integrity-instructor@example.com",
        passwordHash: "x",
        role: Role.INSTRUCTOR,
      },
    });
    instructorId = instructor.id;
    const student = await prisma.user.create({
      data: {
        name: "Student",
        email: "integrity-student@example.com",
        passwordHash: "x",
        role: Role.STUDENT,
      },
    });
    studentId = student.id;

    const courseA = await prisma.course.create({
      data: {
        title: "Course A",
        slug: "integrity-course-a",
        description: "d",
        category: Category.DEVELOPMENT,
        level: Level.BEGINNER,
        priceCents: 0,
        instructorId,
        status: "PUBLISHED",
        publishedAt: new Date(),
      },
    });
    courseAId = courseA.id;
    const courseB = await prisma.course.create({
      data: {
        title: "Course B",
        slug: "integrity-course-b",
        description: "d",
        category: Category.DEVELOPMENT,
        level: Level.BEGINNER,
        priceCents: 0,
        instructorId,
        status: "PUBLISHED",
        publishedAt: new Date(),
      },
    });
    courseBId = courseB.id;

    const lessonA1 = await prisma.lesson.create({
      data: { title: "A1", content: "c", position: 1, courseId: courseAId },
    });
    lessonA1Id = lessonA1.id;
    const lessonB1 = await prisma.lesson.create({
      data: { title: "B1", content: "c", position: 1, courseId: courseBId },
    });
    lessonB1Id = lessonB1.id;

    const enrollment = await prisma.enrollment.create({
      data: { studentId, courseId: courseAId, progress: 0 },
    });
    enrollmentAId = enrollment.id;
  });

  afterAll(async () => {
    await prisma.$disconnect();
    destroyTestDatabase(dbUrl);
  });

  it("a valid completion (lesson and enrolment share the same course) succeeds", async () => {
    const completion = await prisma.lessonCompletion.create({
      data: { enrollmentId: enrollmentAId, lessonId: lessonA1Id, courseId: courseAId },
    });
    expect(completion.id).toBeTruthy();
  });

  it("a duplicate completion for the same enrolment+lesson is rejected", async () => {
    await expect(
      prisma.lessonCompletion.create({
        data: { enrollmentId: enrollmentAId, lessonId: lessonA1Id, courseId: courseAId },
      }),
    ).rejects.toThrow();
  });

  it("a cross-course completion - enrolment in A paired with a lesson from B - is rejected by the composite foreign key, even with courseId set to A", async () => {
    await expect(
      prisma.lessonCompletion.create({
        data: { enrollmentId: enrollmentAId, lessonId: lessonB1Id, courseId: courseAId },
      }),
    ).rejects.toThrow();
  });

  it("a cross-course completion lying about courseId (set to B, matching the lesson but not the enrolment) is also rejected", async () => {
    await expect(
      prisma.lessonCompletion.create({
        data: { enrollmentId: enrollmentAId, lessonId: lessonB1Id, courseId: courseBId },
      }),
    ).rejects.toThrow();
  });

  it("deleting a lesson cascades to remove its completions", async () => {
    const lesson = await prisma.lesson.create({
      data: { title: "Temp Lesson", content: "c", position: 2, courseId: courseAId },
    });
    await prisma.lessonCompletion.create({
      data: { enrollmentId: enrollmentAId, lessonId: lesson.id, courseId: courseAId },
    });
    await prisma.lesson.delete({ where: { id: lesson.id } });

    const remaining = await prisma.lessonCompletion.findMany({
      where: { lessonId: lesson.id },
    });
    expect(remaining).toHaveLength(0);
  });

  it("deleting an enrolment cascades to remove its completions", async () => {
    const tempStudent = await prisma.user.create({
      data: {
        name: "Temp Student",
        email: "integrity-temp-student@example.com",
        passwordHash: "x",
        role: Role.STUDENT,
      },
    });
    const tempEnrollment = await prisma.enrollment.create({
      data: { studentId: tempStudent.id, courseId: courseAId, progress: 0 },
    });
    await prisma.lessonCompletion.create({
      data: {
        enrollmentId: tempEnrollment.id,
        lessonId: lessonA1Id,
        courseId: courseAId,
      },
    });
    await prisma.enrollment.delete({ where: { id: tempEnrollment.id } });

    const remaining = await prisma.lessonCompletion.findMany({
      where: { enrollmentId: tempEnrollment.id },
    });
    expect(remaining).toHaveLength(0);
  });

  it("deleting a course leaves no orphaned completion records (cascades through both its lessons and its enrolments)", async () => {
    const tempCourse = await prisma.course.create({
      data: {
        title: "Disposable Course",
        slug: "integrity-disposable-course",
        description: "d",
        category: Category.DEVELOPMENT,
        level: Level.BEGINNER,
        priceCents: 0,
        instructorId,
        status: "PUBLISHED",
        publishedAt: new Date(),
      },
    });
    const tempLesson = await prisma.lesson.create({
      data: {
        title: "Disposable Lesson",
        content: "c",
        position: 1,
        courseId: tempCourse.id,
      },
    });
    const tempStudent = await prisma.user.create({
      data: {
        name: "Disposable Student",
        email: "integrity-disposable-student@example.com",
        passwordHash: "x",
        role: Role.STUDENT,
      },
    });
    const tempEnrollment = await prisma.enrollment.create({
      data: { studentId: tempStudent.id, courseId: tempCourse.id, progress: 0 },
    });
    await prisma.lessonCompletion.create({
      data: {
        enrollmentId: tempEnrollment.id,
        lessonId: tempLesson.id,
        courseId: tempCourse.id,
      },
    });

    await prisma.course.delete({ where: { id: tempCourse.id } });

    const remaining = await prisma.lessonCompletion.findMany({
      where: { courseId: tempCourse.id },
    });
    expect(remaining).toHaveLength(0);
  });
});
