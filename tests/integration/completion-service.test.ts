import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { PrismaBetterSqlite3 } from "@prisma/adapter-better-sqlite3";
import { Category, Level, PrismaClient, Role } from "@prisma/client";
import {
  applyMigrations,
  createTestDatabaseUrl,
  destroyTestDatabase,
} from "./helpers/test-db";
import type { SafeUser } from "@/types/user";

describe("completion-service.setLessonCompletion", () => {
  let dbUrl: string;
  let setupClient: PrismaClient;
  let completionService: typeof import("@/server/services/completion-service");
  let courseService: typeof import("@/server/services/course-service");
  let lessonService: typeof import("@/server/services/lesson-service");

  let owner: SafeUser;
  let enrolledStudent: SafeUser;
  let outsiderStudent: SafeUser;
  let courseSlug: string;
  let enrollmentId: string;
  let lessonIds: string[];
  let otherCourseLessonId: string;

  beforeAll(async () => {
    dbUrl = createTestDatabaseUrl();
    applyMigrations(dbUrl);
    process.env.DATABASE_URL = dbUrl;
    setupClient = new PrismaClient({ adapter: new PrismaBetterSqlite3({ url: dbUrl }) });

    const ownerUser = await setupClient.user.create({
      data: {
        name: "Completion Owner",
        email: "completion-owner@example.com",
        passwordHash: "x",
        role: Role.INSTRUCTOR,
      },
    });
    owner = {
      id: ownerUser.id,
      name: ownerUser.name,
      email: ownerUser.email,
      role: ownerUser.role,
    };

    const enrolledUser = await setupClient.user.create({
      data: {
        name: "Enrolled Student",
        email: "completion-enrolled@example.com",
        passwordHash: "x",
        role: Role.STUDENT,
      },
    });
    enrolledStudent = {
      id: enrolledUser.id,
      name: enrolledUser.name,
      email: enrolledUser.email,
      role: enrolledUser.role,
    };

    const outsiderUser = await setupClient.user.create({
      data: {
        name: "Outsider Student",
        email: "completion-outsider@example.com",
        passwordHash: "x",
        role: Role.STUDENT,
      },
    });
    outsiderStudent = {
      id: outsiderUser.id,
      name: outsiderUser.name,
      email: outsiderUser.email,
      role: outsiderUser.role,
    };

    courseService = await import("@/server/services/course-service");
    lessonService = await import("@/server/services/lesson-service");
    completionService = await import("@/server/services/completion-service");
    const enrollmentService = await import("@/server/services/enrollment-service");

    const course = await courseService.createCourse(owner, {
      title: "Completion Test Course",
      description: "A course used only to exercise completion tracking.",
      category: Category.DEVELOPMENT,
      level: Level.BEGINNER,
      priceCents: 0,
    });
    courseSlug = course.slug;
    const l1 = await lessonService.createLesson(owner, courseSlug, {
      title: "Lesson 1",
      content: "Content for lesson 1.",
      videoUrl: undefined,
    });
    const l2 = await lessonService.createLesson(owner, courseSlug, {
      title: "Lesson 2",
      content: "Content for lesson 2.",
      videoUrl: undefined,
    });
    const l3 = await lessonService.createLesson(owner, courseSlug, {
      title: "Lesson 3",
      content: "Content for lesson 3.",
      videoUrl: undefined,
    });
    lessonIds = [l1.id, l2.id, l3.id];
    await courseService.setCoursePublication(owner, courseSlug, "PUBLISH");

    const otherCourse = await courseService.createCourse(owner, {
      title: "A Different Course",
      description: "Exists only to provide a foreign lesson id for the bypass test.",
      category: Category.DEVELOPMENT,
      level: Level.BEGINNER,
      priceCents: 0,
    });
    const otherLesson = await lessonService.createLesson(owner, otherCourse.slug, {
      title: "Foreign Lesson",
      content: "Belongs to a different course entirely.",
      videoUrl: undefined,
    });
    otherCourseLessonId = otherLesson.id;
    await courseService.setCoursePublication(owner, otherCourse.slug, "PUBLISH");

    const enrolment = await enrollmentService.enrollInCourse(enrolledStudent, courseSlug);
    enrollmentId = enrolment.enrollmentId;
  });

  afterAll(async () => {
    await setupClient.$disconnect();
    destroyTestDatabase(dbUrl);
  });

  it("rejects a student with no enrolment in the course", async () => {
    await expect(
      completionService.setLessonCompletion(
        outsiderStudent,
        courseSlug,
        lessonIds[0],
        true,
      ),
    ).rejects.toMatchObject({ code: "NOT_ENROLLED" });
  });

  it("rejects the owning instructor attempting to mark a lesson complete - preview never creates a completion record", async () => {
    await expect(
      completionService.setLessonCompletion(owner, courseSlug, lessonIds[0], true),
    ).rejects.toMatchObject({ code: "FORBIDDEN" });

    // The rejected attempt must not have slipped a completion record
    // through regardless.
    const forThisEnrolment = await setupClient.lessonCompletion.count({
      where: { enrollmentId },
    });
    expect(forThisEnrolment).toBe(0);
  });

  it("marks a lesson complete and returns freshly recalculated progress", async () => {
    const result = await completionService.setLessonCompletion(
      enrolledStudent,
      courseSlug,
      lessonIds[0],
      true,
    );
    expect(result.completed).toBe(true);
    expect(result.completedLessonCount).toBe(1);
    expect(result.totalLessonCount).toBe(3);
    expect(result.progress).toBe(33); // 1/3 rounded
  });

  it("repeated mark-complete requests are idempotent - no duplicate row, same progress", async () => {
    await completionService.setLessonCompletion(
      enrolledStudent,
      courseSlug,
      lessonIds[0],
      true,
    );
    await completionService.setLessonCompletion(
      enrolledStudent,
      courseSlug,
      lessonIds[0],
      true,
    );

    const rows = await setupClient.lessonCompletion.findMany({
      where: { enrollmentId, lessonId: lessonIds[0] },
    });
    expect(rows).toHaveLength(1);
  });

  it("marking a lesson incomplete removes the record and decreases progress, idempotently", async () => {
    const unmarked = await completionService.setLessonCompletion(
      enrolledStudent,
      courseSlug,
      lessonIds[0],
      false,
    );
    expect(unmarked.completed).toBe(false);
    expect(unmarked.completedLessonCount).toBe(0);
    expect(unmarked.progress).toBe(0);

    // Unmarking an already-incomplete lesson is a safe no-op, not an error.
    const unmarkedAgain = await completionService.setLessonCompletion(
      enrolledStudent,
      courseSlug,
      lessonIds[0],
      false,
    );
    expect(unmarkedAgain.completedLessonCount).toBe(0);
  });

  it("an authorised, enrolled course slug combined with a foreign lesson id is rejected as lesson-not-found, not applied against the wrong course", async () => {
    await expect(
      completionService.setLessonCompletion(
        enrolledStudent,
        courseSlug,
        otherCourseLessonId,
        true,
      ),
    ).rejects.toMatchObject({ code: "LESSON_NOT_FOUND" });

    const leaked = await setupClient.lessonCompletion.findMany({
      where: { lessonId: otherCourseLessonId },
    });
    expect(leaked).toHaveLength(0);
  });

  it("unpublishing the course blocks further completion mutations for a previously enrolled student, while preserving already-recorded completion history", async () => {
    await completionService.setLessonCompletion(
      enrolledStudent,
      courseSlug,
      lessonIds[1],
      true,
    );
    const beforeUnpublish = await setupClient.lessonCompletion.count({
      where: { enrollmentId, lessonId: lessonIds[1] },
    });
    expect(beforeUnpublish).toBe(1);

    await courseService.setCoursePublication(owner, courseSlug, "UNPUBLISH");

    await expect(
      completionService.setLessonCompletion(
        enrolledStudent,
        courseSlug,
        lessonIds[2],
        true,
      ),
    ).rejects.toMatchObject({ code: "COURSE_NOT_FOUND" });

    // The lesson 2 completion recorded while the course was still
    // published is untouched - access is withdrawn, history is not
    // retroactively revoked.
    const stillThere = await setupClient.lessonCompletion.count({
      where: { enrollmentId, lessonId: lessonIds[1] },
    });
    expect(stillThere).toBe(1);

    await courseService.setCoursePublication(owner, courseSlug, "PUBLISH");
  });

  it("adding a new lesson increases the progress denominator on the very next read", async () => {
    // Republished by the previous test; lesson 2 is still complete (1/3 = 33%).
    const before = await completionService.setLessonCompletion(
      enrolledStudent,
      courseSlug,
      lessonIds[1],
      true,
    );
    expect(before.totalLessonCount).toBe(3);
    expect(before.progress).toBe(33);

    await lessonService.createLesson(owner, courseSlug, {
      title: "Lesson 4",
      content: "Added after the fact to verify the denominator updates.",
      videoUrl: undefined,
    });

    const after = await completionService.setLessonCompletion(
      enrolledStudent,
      courseSlug,
      lessonIds[1],
      true,
    );
    expect(after.totalLessonCount).toBe(4);
    expect(after.progress).toBe(25); // still 1 completed, now out of 4
  });
});
