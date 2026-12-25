import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { PrismaBetterSqlite3 } from "@prisma/adapter-better-sqlite3";
import { Category, Level, PrismaClient, Role } from "@prisma/client";
import {
  applyMigrations,
  createTestDatabaseUrl,
  destroyTestDatabase,
} from "./helpers/test-db";
import type { SafeUser } from "@/types/user";

/**
 * The 3-tier full-content entitlement (owner/admin, enrolled student,
 * everyone else) and the mandatory composition rule from the Day 4
 * refinements: course visibility (`assertCanView`) is always the OUTER
 * gate, and enrolment only ever adds access on top of it - it can never
 * override an unpublished course.
 */
describe("lesson-service entitlement (getLessonsForActor / getLessonForLearner)", () => {
  let dbUrl: string;
  let setupClient: PrismaClient;
  let courseService: typeof import("@/server/services/course-service");
  let lessonService: typeof import("@/server/services/lesson-service");
  let enrollmentService: typeof import("@/server/services/enrollment-service");
  let completionService: typeof import("@/server/services/completion-service");

  let owner: SafeUser;
  let admin: SafeUser;
  let enrolledStudent: SafeUser;
  let outsiderStudent: SafeUser;
  let courseSlug: string;
  let firstLessonId: string;

  beforeAll(async () => {
    dbUrl = createTestDatabaseUrl();
    applyMigrations(dbUrl);
    process.env.DATABASE_URL = dbUrl;
    setupClient = new PrismaClient({ adapter: new PrismaBetterSqlite3({ url: dbUrl }) });

    const ownerUser = await setupClient.user.create({
      data: {
        name: "Entitlement Owner",
        email: "entitlement-owner@example.com",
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

    const adminUser = await setupClient.user.create({
      data: {
        name: "Entitlement Admin",
        email: "entitlement-admin@example.com",
        passwordHash: "x",
        role: Role.ADMIN,
      },
    });
    admin = {
      id: adminUser.id,
      name: adminUser.name,
      email: adminUser.email,
      role: adminUser.role,
    };

    const enrolledUser = await setupClient.user.create({
      data: {
        name: "Entitlement Enrolled",
        email: "entitlement-enrolled@example.com",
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
        name: "Entitlement Outsider",
        email: "entitlement-outsider@example.com",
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
    enrollmentService = await import("@/server/services/enrollment-service");
    completionService = await import("@/server/services/completion-service");

    const course = await courseService.createCourse(owner, {
      title: "Entitlement Test Course",
      description: "A course used only to exercise the 3-tier entitlement policy.",
      category: Category.DEVELOPMENT,
      level: Level.BEGINNER,
      priceCents: 0,
    });
    courseSlug = course.slug;
    const lesson = await lessonService.createLesson(owner, courseSlug, {
      title: "Entitlement Lesson",
      content: "Secret full content that must never leak to an unentitled actor.",
      videoUrl: undefined,
    });
    firstLessonId = lesson.id;
    await courseService.setCoursePublication(owner, courseSlug, "PUBLISH");

    await enrollmentService.enrollInCourse(enrolledStudent, courseSlug);
  });

  afterAll(async () => {
    await setupClient.$disconnect();
    destroyTestDatabase(dbUrl);
  });

  it("a guest gets the outline only - never lesson content", async () => {
    const { lessons, full } = await lessonService.getLessonsForActor(courseSlug, null);
    expect(full).toBe(false);
    expect(JSON.stringify(lessons)).not.toContain("Secret full content");
  });

  it("a non-enrolled student gets the outline only", async () => {
    const { full } = await lessonService.getLessonsForActor(courseSlug, outsiderStudent);
    expect(full).toBe(false);
    await expect(
      lessonService.getLessonForLearner(outsiderStudent, courseSlug, firstLessonId),
    ).rejects.toMatchObject({ code: "NOT_ENROLLED" });
  });

  it("the owning instructor always gets full content, without needing an enrolment", async () => {
    const { full } = await lessonService.getLessonsForActor(courseSlug, owner);
    expect(full).toBe(true);
    const view = await lessonService.getLessonForLearner(
      owner,
      courseSlug,
      firstLessonId,
    );
    expect(view.isPreview).toBe(true);
    expect(view.enrollmentId).toBeNull();
  });

  it("an admin always gets full content, without needing an enrolment", async () => {
    const { full } = await lessonService.getLessonsForActor(courseSlug, admin);
    expect(full).toBe(true);
    const view = await lessonService.getLessonForLearner(
      admin,
      courseSlug,
      firstLessonId,
    );
    expect(view.isPreview).toBe(true);
  });

  it("an enrolled student gets full content and is not in preview mode", async () => {
    const { full } = await lessonService.getLessonsForActor(courseSlug, enrolledStudent);
    expect(full).toBe(true);
    const view = await lessonService.getLessonForLearner(
      enrolledStudent,
      courseSlug,
      firstLessonId,
    );
    expect(view.isPreview).toBe(false);
    expect(view.enrollmentId).not.toBeNull();
  });

  it("unpublishing the course revokes the enrolled student's access immediately - visibility is the outer gate and enrolment never overrides it - while completion history survives and reappears on republication", async () => {
    await completionService.setLessonCompletion(
      enrolledStudent,
      courseSlug,
      firstLessonId,
      true,
    );

    await courseService.setCoursePublication(owner, courseSlug, "UNPUBLISH");

    await expect(
      lessonService.getLessonForLearner(enrolledStudent, courseSlug, firstLessonId),
    ).rejects.toMatchObject({ code: "COURSE_NOT_FOUND" });

    // The owner can still manage/preview their own unpublished course -
    // draft visibility for the owner is unaffected by this check.
    const ownerView = await lessonService.getLessonForLearner(
      owner,
      courseSlug,
      firstLessonId,
    );
    expect(ownerView.isPreview).toBe(true);

    await courseService.setCoursePublication(owner, courseSlug, "PUBLISH");

    const restoredView = await lessonService.getLessonForLearner(
      enrolledStudent,
      courseSlug,
      firstLessonId,
    );
    expect(restoredView.isPreview).toBe(false);
    // The completion recorded before unpublishing reappears - it was
    // never deleted, only inaccessible while the course was concealed.
    expect(
      restoredView.curriculum.find((item) => item.id === firstLessonId)?.completed,
    ).toBe(true);
  });
});
