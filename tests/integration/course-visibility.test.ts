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
 * Publication visibility as a security rule, not a UI filter: asserts
 * what each actor can actually retrieve from the service layer that
 * every read path (homepage, public API, course-detail page, lesson
 * list) ultimately calls - not just what a page happens to render.
 */
describe("publication visibility", () => {
  let dbUrl: string;
  let setupClient: PrismaClient;
  let courseService: typeof import("@/server/services/course-service");
  let lessonService: typeof import("@/server/services/lesson-service");
  let enrollmentService: typeof import("@/server/services/enrollment-service");

  let owner: SafeUser;
  let otherInstructor: SafeUser;
  let student: SafeUser;
  let admin: SafeUser;

  beforeAll(async () => {
    dbUrl = createTestDatabaseUrl();
    applyMigrations(dbUrl);
    process.env.DATABASE_URL = dbUrl;

    setupClient = new PrismaClient({ adapter: new PrismaBetterSqlite3({ url: dbUrl }) });

    const [userOwner, userOther, userStudent, userAdmin] = await Promise.all([
      setupClient.user.create({
        data: {
          name: "Owner",
          email: "visibility-owner@example.com",
          passwordHash: "x",
          role: Role.INSTRUCTOR,
        },
      }),
      setupClient.user.create({
        data: {
          name: "Other Instructor",
          email: "visibility-other@example.com",
          passwordHash: "x",
          role: Role.INSTRUCTOR,
        },
      }),
      setupClient.user.create({
        data: {
          name: "A Student",
          email: "visibility-student@example.com",
          passwordHash: "x",
          role: Role.STUDENT,
        },
      }),
      setupClient.user.create({
        data: {
          name: "An Admin",
          email: "visibility-admin@example.com",
          passwordHash: "x",
          role: Role.ADMIN,
        },
      }),
    ]);
    owner = {
      id: userOwner.id,
      name: userOwner.name,
      email: userOwner.email,
      role: userOwner.role,
    };
    otherInstructor = {
      id: userOther.id,
      name: userOther.name,
      email: userOther.email,
      role: userOther.role,
    };
    student = {
      id: userStudent.id,
      name: userStudent.name,
      email: userStudent.email,
      role: userStudent.role,
    };
    admin = {
      id: userAdmin.id,
      name: userAdmin.name,
      email: userAdmin.email,
      role: userAdmin.role,
    };

    courseService = await import("@/server/services/course-service");
    lessonService = await import("@/server/services/lesson-service");
    enrollmentService = await import("@/server/services/enrollment-service");
  });

  afterAll(async () => {
    await setupClient.$disconnect();
    destroyTestDatabase(dbUrl);
  });

  const baseInput = {
    description: "A course used only to verify publication visibility rules.",
    category: Category.DATA_SCIENCE,
    level: Level.ADVANCED,
    priceCents: 3000,
  };

  it("a newly created course starts as a draft and is absent from the public catalogue", async () => {
    const course = await courseService.createCourse(owner, {
      ...baseInput,
      title: "Freshly Created Draft Course",
    });
    expect(course.status).toBe("DRAFT");

    const catalogue = await courseService.getPublishedCourses();
    expect(catalogue.find((c) => c.slug === course.slug)).toBeUndefined();
  });

  it("guests and students get a concealing not-found for a draft, never a hint it exists", async () => {
    const course = await courseService.createCourse(owner, {
      ...baseInput,
      title: "Draft Concealed From The Public",
    });

    await expect(
      courseService.getCourseForActor(course.slug, null),
    ).rejects.toMatchObject({
      code: "COURSE_NOT_FOUND",
    });
    await expect(
      courseService.getCourseForActor(course.slug, student),
    ).rejects.toMatchObject({
      code: "COURSE_NOT_FOUND",
    });
    await expect(
      courseService.getCourseForActor(course.slug, otherInstructor),
    ).rejects.toMatchObject({ code: "COURSE_NOT_FOUND" });
  });

  it("the owning instructor and an administrator can both view the same draft", async () => {
    const course = await courseService.createCourse(owner, {
      ...baseInput,
      title: "Draft Visible To Owner And Admin",
    });

    const ownerView = await courseService.getCourseForActor(course.slug, owner);
    expect(ownerView.slug).toBe(course.slug);

    const adminView = await courseService.getCourseForActor(course.slug, admin);
    expect(adminView.slug).toBe(course.slug);
  });

  it("publishing makes a course visible in the catalogue and to every actor", async () => {
    const course = await courseService.createCourse(owner, {
      ...baseInput,
      title: "Course That Gets Published",
    });
    await courseService.setCoursePublication(owner, course.slug, "PUBLISH");

    const catalogue = await courseService.getPublishedCourses();
    expect(catalogue.some((c) => c.slug === course.slug)).toBe(true);

    for (const actor of [null, student, otherInstructor, admin]) {
      const view = await courseService.getCourseForActor(course.slug, actor);
      expect(view.slug).toBe(course.slug);
    }
  });

  it("unpublishing removes a course from the catalogue and detail access promptly", async () => {
    const course = await courseService.createCourse(owner, {
      ...baseInput,
      title: "Course That Gets Unpublished",
    });
    await courseService.setCoursePublication(owner, course.slug, "PUBLISH");
    expect(
      (await courseService.getPublishedCourses()).some((c) => c.slug === course.slug),
    ).toBe(true);

    await courseService.setCoursePublication(owner, course.slug, "UNPUBLISH");

    const catalogueAfter = await courseService.getPublishedCourses();
    expect(catalogueAfter.some((c) => c.slug === course.slug)).toBe(false);
    await expect(
      courseService.getCourseForActor(course.slug, student),
    ).rejects.toMatchObject({
      code: "COURSE_NOT_FOUND",
    });
    await expect(
      courseService.getCourseForActor(course.slug, null),
    ).rejects.toMatchObject({
      code: "COURSE_NOT_FOUND",
    });
  });

  it("republishing restores full public visibility", async () => {
    const course = await courseService.createCourse(owner, {
      ...baseInput,
      title: "Course That Gets Republished",
    });
    await courseService.setCoursePublication(owner, course.slug, "PUBLISH");
    await courseService.setCoursePublication(owner, course.slug, "UNPUBLISH");
    await courseService.setCoursePublication(owner, course.slug, "PUBLISH");

    const catalogue = await courseService.getPublishedCourses();
    expect(catalogue.some((c) => c.slug === course.slug)).toBe(true);
    const view = await courseService.getCourseForActor(course.slug, null);
    expect(view.status).toBe("PUBLISHED");
  });

  it("lesson content is outline-only (no content, no videoUrl) for guests, students, and non-owning instructors - even on a published course", async () => {
    const course = await courseService.createCourse(owner, {
      ...baseInput,
      title: "Published Course With Lessons",
    });
    await courseService.setCoursePublication(owner, course.slug, "PUBLISH");
    await lessonService.createLesson(owner, course.slug, {
      title: "Lesson With Private Content",
      content: "This exact sentence must never reach a non-owner's response.",
      videoUrl: "https://example.com/private-video.mp4",
    });

    for (const actor of [null, student, otherInstructor]) {
      const { lessons, full } = await lessonService.getLessonsForActor(
        course.slug,
        actor,
      );
      expect(full).toBe(false);
      const serialised = JSON.stringify(lessons);
      expect(serialised).not.toContain("private");
      expect(serialised).not.toContain("video.mp4");
      expect(lessons[0]).not.toHaveProperty("content");
      expect(lessons[0]).not.toHaveProperty("videoUrl");
      expect(lessons[0]).toHaveProperty("title");
      expect(lessons[0]).toHaveProperty("position");
    }
  });

  it("lesson content is fully visible to the owning instructor and to an administrator", async () => {
    const course = await courseService.createCourse(owner, {
      ...baseInput,
      title: "Published Course With Lessons For Owner",
    });
    await courseService.setCoursePublication(owner, course.slug, "PUBLISH");
    await lessonService.createLesson(owner, course.slug, {
      title: "Full-Access Lesson",
      content: "Only the owner and an admin should see this content.",
      videoUrl: undefined,
    });

    for (const actor of [owner, admin]) {
      const { lessons, full } = await lessonService.getLessonsForActor(
        course.slug,
        actor,
      );
      expect(full).toBe(true);
      expect(lessons[0]).toHaveProperty(
        "content",
        "Only the owner and an admin should see this content.",
      );
    }
  });

  it("lessons of an unpublished course are equally concealed through the lesson-list path, not just the course-detail path", async () => {
    const course = await courseService.createCourse(owner, {
      ...baseInput,
      title: "Draft Course With Lessons",
    });
    await lessonService.createLesson(owner, course.slug, {
      title: "A Lesson In A Draft Course",
      content: "This course is never published in this test.",
      videoUrl: undefined,
    });

    await expect(
      lessonService.getLessonsForActor(course.slug, student),
    ).rejects.toMatchObject({ code: "COURSE_NOT_FOUND" });
    await expect(
      lessonService.getLessonsForActor(course.slug, null),
    ).rejects.toMatchObject({ code: "COURSE_NOT_FOUND" });
  });

  it("an enrolled student loses sight of a course on their own dashboard once it's unpublished, and it reappears if republished", async () => {
    const course = await courseService.createCourse(owner, {
      ...baseInput,
      title: "Course A Student Is Enrolled In",
    });
    await courseService.setCoursePublication(owner, course.slug, "PUBLISH");

    await setupClient.enrollment.create({
      data: { studentId: student.id, courseId: course.id, progress: 50 },
    });

    const beforeUnpublish = await enrollmentService.getEnrollmentsForStudent(student.id);
    expect(beforeUnpublish.some((e) => e.course.slug === course.slug)).toBe(true);

    await courseService.setCoursePublication(owner, course.slug, "UNPUBLISH");

    const afterUnpublish = await enrollmentService.getEnrollmentsForStudent(student.id);
    expect(afterUnpublish.some((e) => e.course.slug === course.slug)).toBe(false);

    // The enrolment row itself (and the student's progress) is preserved,
    // not deleted - it's excluded from this read, not destroyed.
    const rawRow = await setupClient.enrollment.findFirst({
      where: { studentId: student.id, courseId: course.id },
    });
    expect(rawRow).not.toBeNull();
    expect(rawRow?.progress).toBe(50);

    await courseService.setCoursePublication(owner, course.slug, "PUBLISH");
    const afterRepublish = await enrollmentService.getEnrollmentsForStudent(student.id);
    expect(afterRepublish.some((e) => e.course.slug === course.slug)).toBe(true);
  });
});
