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
 * The core Day 3 security surface: two independent instructor accounts,
 * a student, and an administrator, exercised against the real
 * `course-service` functions (not just the repository) - every ownership
 * and role rule documented in docs/API.md "Role and ownership policy"
 * is asserted here against actual service calls.
 */
describe("course ownership and role enforcement", () => {
  let dbUrl: string;
  let setupClient: PrismaClient;
  let courseService: typeof import("@/server/services/course-service");
  let ServiceErrorClass: typeof import("@/lib/api/service-error").ServiceError;

  let instructorA: SafeUser;
  let instructorB: SafeUser;
  let student: SafeUser;
  let admin: SafeUser;

  beforeAll(async () => {
    dbUrl = createTestDatabaseUrl();
    applyMigrations(dbUrl);
    process.env.DATABASE_URL = dbUrl;

    setupClient = new PrismaClient({ adapter: new PrismaBetterSqlite3({ url: dbUrl }) });

    const [userA, userB, userStudent, userAdmin] = await Promise.all([
      setupClient.user.create({
        data: {
          name: "Instructor A",
          email: "course-owner-a@example.com",
          passwordHash: "x",
          role: Role.INSTRUCTOR,
        },
      }),
      setupClient.user.create({
        data: {
          name: "Instructor B",
          email: "course-owner-b@example.com",
          passwordHash: "x",
          role: Role.INSTRUCTOR,
        },
      }),
      setupClient.user.create({
        data: {
          name: "A Student",
          email: "course-student@example.com",
          passwordHash: "x",
          role: Role.STUDENT,
        },
      }),
      setupClient.user.create({
        data: {
          name: "An Admin",
          email: "course-admin@example.com",
          passwordHash: "x",
          role: Role.ADMIN,
        },
      }),
    ]);
    instructorA = {
      id: userA.id,
      name: userA.name,
      email: userA.email,
      role: userA.role,
    };
    instructorB = {
      id: userB.id,
      name: userB.name,
      email: userB.email,
      role: userB.role,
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
    ({ ServiceError: ServiceErrorClass } = await import("@/lib/api/service-error"));
  });

  afterAll(async () => {
    await setupClient.$disconnect();
    destroyTestDatabase(dbUrl);
  });

  const validInput = {
    title: "Instructor A's Original Course",
    description: "A course created by instructor A for ownership testing purposes only.",
    category: Category.DEVELOPMENT,
    level: Level.BEGINNER,
    priceCents: 5000,
  };

  it("two courses with the same title get distinct, numbered slugs via the database's own uniqueness check - not a silent 500", async () => {
    const first = await courseService.createCourse(instructorA, {
      ...validInput,
      title: "Duplicate Title Course",
    });
    const second = await courseService.createCourse(instructorB, {
      ...validInput,
      title: "Duplicate Title Course",
    });
    const third = await courseService.createCourse(instructorA, {
      ...validInput,
      title: "Duplicate Title Course",
    });

    expect(first.slug).toBe("duplicate-title-course");
    expect(second.slug).toBe("duplicate-title-course-2");
    expect(third.slug).toBe("duplicate-title-course-3");
  });

  it("an instructor can create a course, which starts as a DRAFT owned by them", async () => {
    const course = await courseService.createCourse(instructorA, validInput);
    expect(course.instructorId).toBe(instructorA.id);
    expect(course.status).toBe("DRAFT");
    expect(course.publishedAt).toBeNull();
  });

  it("a guest (no session) cannot create a course - 401", async () => {
    await expect(courseService.createCourse(null, validInput)).rejects.toMatchObject({
      code: "UNAUTHENTICATED",
      status: 401,
    });
  });

  it("a student cannot create a course - 403", async () => {
    await expect(courseService.createCourse(student, validInput)).rejects.toMatchObject({
      code: "FORBIDDEN",
      status: 403,
    });
  });

  it("an admin cannot create a course under their own session (instructor-only creation policy)", async () => {
    await expect(courseService.createCourse(admin, validInput)).rejects.toMatchObject({
      code: "FORBIDDEN",
      status: 403,
    });
  });

  describe("cross-instructor write denial", () => {
    let ownedSlug: string;

    beforeAll(async () => {
      const course = await courseService.createCourse(instructorA, {
        ...validInput,
        title: "Instructor A's Draft For Denial Tests",
      });
      ownedSlug = course.slug;
    });

    it("instructor A can edit their own course", async () => {
      const updated = await courseService.updateCourse(instructorA, ownedSlug, {
        title: "Instructor A's Updated Title",
      });
      expect(updated.title).toBe("Instructor A's Updated Title");
    });

    it("instructor B cannot edit instructor A's DRAFT course - concealed as 404, not 403", async () => {
      await expect(
        courseService.updateCourse(instructorB, ownedSlug, { title: "Hijacked Title" }),
      ).rejects.toMatchObject({ code: "COURSE_NOT_FOUND", status: 404 });
    });

    it("instructor B cannot delete instructor A's DRAFT course - also concealed as 404", async () => {
      await expect(
        courseService.deleteCourse(instructorB, ownedSlug),
      ).rejects.toMatchObject({
        code: "COURSE_NOT_FOUND",
        status: 404,
      });
    });

    it("instructor B cannot publish or unpublish instructor A's DRAFT course - 404", async () => {
      await expect(
        courseService.setCoursePublication(instructorB, ownedSlug, "PUBLISH"),
      ).rejects.toMatchObject({ code: "COURSE_NOT_FOUND", status: 404 });
    });

    it("once published, instructor B's denial becomes 403 (existence is now public) rather than 404", async () => {
      await courseService.setCoursePublication(instructorA, ownedSlug, "PUBLISH");

      await expect(
        courseService.updateCourse(instructorB, ownedSlug, { title: "Still Hijacked" }),
      ).rejects.toMatchObject({ code: "FORBIDDEN", status: 403 });

      await expect(
        courseService.deleteCourse(instructorB, ownedSlug),
      ).rejects.toMatchObject({
        code: "FORBIDDEN",
        status: 403,
      });

      await expect(
        courseService.setCoursePublication(instructorB, ownedSlug, "UNPUBLISH"),
      ).rejects.toMatchObject({ code: "FORBIDDEN", status: 403 });
    });

    it("a student gets 403 attempting to write to the same course, regardless of its publication state", async () => {
      await expect(
        courseService.updateCourse(student, ownedSlug, { title: "Student Edit" }),
      ).rejects.toMatchObject({ code: "FORBIDDEN", status: 403 });
    });

    it("a guest gets 401, not 403 or 404, attempting any write", async () => {
      await expect(
        courseService.updateCourse(null, ownedSlug, { title: "Guest Edit" }),
      ).rejects.toMatchObject({ code: "UNAUTHENTICATED", status: 401 });
    });

    it("an administrator can edit, publish, and delete any instructor's course", async () => {
      const updated = await courseService.updateCourse(admin, ownedSlug, {
        title: "Admin-Edited Title",
      });
      expect(updated.title).toBe("Admin-Edited Title");

      const unpublished = await courseService.setCoursePublication(
        admin,
        ownedSlug,
        "UNPUBLISH",
      );
      expect(unpublished.status).toBe("DRAFT");

      await courseService.deleteCourse(admin, ownedSlug);
      await expect(
        courseService.getCourseForActor(ownedSlug, admin),
      ).rejects.toMatchObject({
        code: "COURSE_NOT_FOUND",
      });
    });
  });

  it("manipulating only the slug cannot bypass ownership - the real owner check runs against whatever course that slug actually resolves to", async () => {
    const course = await courseService.createCourse(instructorA, {
      ...validInput,
      title: "A Slug Bypass Target",
    });
    // Instructor B supplies the *correct* slug of A's real course - there
    // is no alternate identifier to forge around; the only lever is the
    // slug itself, and it still resolves to A's course, still denied.
    await expect(
      courseService.updateCourse(instructorB, course.slug, { title: "Bypass Attempt" }),
    ).rejects.toBeInstanceOf(ServiceErrorClass);
  });

  it("a course deleted out from under an in-flight edit is reported as not-found, end to end", async () => {
    const course = await courseService.createCourse(instructorA, {
      ...validInput,
      title: "Deleted Before Edit Target",
    });
    await setupClient.course.delete({ where: { slug: course.slug } });

    await expect(
      courseService.updateCourse(instructorA, course.slug, { title: "Too Late" }),
    ).rejects.toMatchObject({ code: "COURSE_NOT_FOUND" });
  });

  it("the ownership-scoped update itself (not just the prior authorization read) reports zero rows affected when the id/owner no longer matches - the mechanism behind the TOCTOU-closing design", async () => {
    const { courseRepository } = await import("@/server/repositories/course-repository");
    const course = await courseService.createCourse(instructorA, {
      ...validInput,
      title: "Repository-Level Scoping Target",
    });

    // Scoping the write by the WRONG owner id (as if the course had been
    // reassigned or deleted between an earlier authorization check and
    // this call) must affect zero rows, never fall back to an unscoped
    // match - this is what lets the service distinguish "still mine,
    // applied" from "no longer mine or gone, conflict" without a second
    // read after the write.
    const wrongOwnerResult = await courseRepository.updateOwnedByInstructor(
      course.id,
      instructorB.id,
      { title: "Should Not Apply" },
    );
    expect(wrongOwnerResult.count).toBe(0);

    const correctOwnerResult = await courseRepository.updateOwnedByInstructor(
      course.id,
      instructorA.id,
      { title: "Should Apply" },
    );
    expect(correctOwnerResult.count).toBe(1);
  });
});
