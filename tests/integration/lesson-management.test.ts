import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { PrismaBetterSqlite3 } from "@prisma/adapter-better-sqlite3";
import { Category, Level, PrismaClient, Role } from "@prisma/client";
import {
  applyMigrations,
  createTestDatabaseUrl,
  destroyTestDatabase,
} from "./helpers/test-db";
import type { SafeUser } from "@/types/user";

describe("lesson management and atomic reordering", () => {
  let dbUrl: string;
  let setupClient: PrismaClient;
  let courseService: typeof import("@/server/services/course-service");
  let lessonService: typeof import("@/server/services/lesson-service");

  let instructorA: SafeUser;
  let instructorB: SafeUser;

  beforeAll(async () => {
    dbUrl = createTestDatabaseUrl();
    applyMigrations(dbUrl);
    process.env.DATABASE_URL = dbUrl;

    setupClient = new PrismaClient({ adapter: new PrismaBetterSqlite3({ url: dbUrl }) });

    const [userA, userB] = await Promise.all([
      setupClient.user.create({
        data: {
          name: "Instructor A",
          email: "lesson-owner-a@example.com",
          passwordHash: "x",
          role: Role.INSTRUCTOR,
        },
      }),
      setupClient.user.create({
        data: {
          name: "Instructor B",
          email: "lesson-owner-b@example.com",
          passwordHash: "x",
          role: Role.INSTRUCTOR,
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

    courseService = await import("@/server/services/course-service");
    lessonService = await import("@/server/services/lesson-service");
  });

  afterAll(async () => {
    await setupClient.$disconnect();
    destroyTestDatabase(dbUrl);
  });

  async function createCourseWithLessons(
    owner: SafeUser,
    title: string,
    lessonCount: number,
  ) {
    const course = await courseService.createCourse(owner, {
      title,
      description: "A course created only to exercise lesson management.",
      category: Category.DEVELOPMENT,
      level: Level.BEGINNER,
      priceCents: 1000,
    });
    const lessons = [];
    for (let i = 0; i < lessonCount; i++) {
      lessons.push(
        await lessonService.createLesson(owner, course.slug, {
          title: `Lesson ${i + 1}`,
          content: `Content for lesson number ${i + 1} in this test course.`,
          videoUrl: undefined,
        }),
      );
    }
    return { course, lessons };
  }

  it("adds lessons with server-derived, sequential positions", async () => {
    const { lessons } = await createCourseWithLessons(
      instructorA,
      "Sequential Position Course",
      3,
    );
    expect(lessons.map((l) => l.position)).toEqual([1, 2, 3]);
  });

  it("edits a lesson's title and content, leaving its position untouched", async () => {
    const { course, lessons } = await createCourseWithLessons(
      instructorA,
      "Edit Target Course",
      2,
    );
    const updated = await lessonService.updateLesson(
      instructorA,
      course.slug,
      lessons[0].id,
      {
        title: "Updated Lesson Title",
      },
    );
    expect(updated.title).toBe("Updated Lesson Title");
    expect(updated.content).toBe(lessons[0].content);
    expect(updated.position).toBe(1);
  });

  it("deletes a lesson", async () => {
    const { course, lessons } = await createCourseWithLessons(
      instructorA,
      "Delete Target Course",
      2,
    );
    await lessonService.deleteLesson(instructorA, course.slug, lessons[0].id);
    const { lessons: remaining } = await lessonService.getLessonsForActor(
      course.slug,
      instructorA,
    );
    expect(remaining).toHaveLength(1);
  });

  it("instructor B cannot edit, delete, or add lessons in instructor A's course", async () => {
    const { course, lessons } = await createCourseWithLessons(
      instructorA,
      "B Cannot Touch This Course",
      1,
    );

    await expect(
      lessonService.updateLesson(instructorB, course.slug, lessons[0].id, {
        title: "Hijack",
      }),
    ).rejects.toMatchObject({ code: "COURSE_NOT_FOUND" });
    await expect(
      lessonService.deleteLesson(instructorB, course.slug, lessons[0].id),
    ).rejects.toMatchObject({ code: "COURSE_NOT_FOUND" });
    await expect(
      lessonService.createLesson(instructorB, course.slug, {
        title: "Injected Lesson",
        content: "Should never be created by a non-owner.",
        videoUrl: undefined,
      }),
    ).rejects.toMatchObject({ code: "COURSE_NOT_FOUND" });
  });

  it("an owned course slug combined with another course's lesson id cannot bypass ownership - the lesson simply isn't found", async () => {
    const { course: courseA } = await createCourseWithLessons(
      instructorA,
      "A's Own Course For Bypass Test",
      1,
    );
    const { course: courseB, lessons: lessonsB } = await createCourseWithLessons(
      instructorB,
      "B's Course Whose Lesson Gets Targeted",
      1,
    );

    // Instructor A owns courseA and can manage it - but tries to edit a
    // lesson id that actually belongs to instructor B's course, hoping
    // the courseId scoping is only checked on the course, not the lesson.
    await expect(
      lessonService.updateLesson(instructorA, courseA.slug, lessonsB[0].id, {
        title: "Cross-Course Hijack",
      }),
    ).rejects.toMatchObject({ code: "LESSON_NOT_FOUND" });

    await expect(
      lessonService.deleteLesson(instructorA, courseA.slug, lessonsB[0].id),
    ).rejects.toMatchObject({ code: "LESSON_NOT_FOUND" });

    // And B's lesson is still exactly as it was.
    const { lessons: stillThere } = await lessonService.getLessonsForActor(
      courseB.slug,
      instructorB,
    );
    expect(stillThere).toHaveLength(1);
  });

  it("concurrent lesson creation on the same course never assigns a duplicate position, and every request still succeeds", async () => {
    const course = await courseService.createCourse(instructorA, {
      title: "Concurrent Lesson Creation Course",
      description:
        "A course used only to verify concurrent lesson appends are serialised.",
      category: Category.DEVELOPMENT,
      level: Level.BEGINNER,
      priceCents: 1000,
    });

    const COUNT = 8;
    const created = await Promise.all(
      Array.from({ length: COUNT }, (_, i) =>
        lessonService.createLesson(instructorA, course.slug, {
          title: `Concurrent Lesson ${i + 1}`,
          content: `Content for concurrently-created lesson number ${i + 1}.`,
          videoUrl: undefined,
        }),
      ),
    );

    // All 8 requests succeeded (none crashed on a unique-constraint
    // collision) and ended up with 8 distinct, sequential positions.
    const positions = created.map((lesson) => lesson.position).sort((a, b) => a - b);
    expect(positions).toEqual(Array.from({ length: COUNT }, (_, i) => i + 1));

    // And a fresh read confirms the database agrees - not just the
    // individually-returned values.
    const { lessons } = await lessonService.getLessonsForActor(course.slug, instructorA);
    const freshPositions = (lessons as { position: number }[])
      .map((l) => l.position)
      .sort((a, b) => a - b);
    expect(freshPositions).toEqual(Array.from({ length: COUNT }, (_, i) => i + 1));
  });

  describe("atomic reorder", () => {
    it("swaps two lessons' positions", async () => {
      const { course, lessons } = await createCourseWithLessons(
        instructorA,
        "Swap Reorder Course",
        2,
      );
      const reordered = await lessonService.reorderLessons(instructorA, course.slug, [
        lessons[1].id,
        lessons[0].id,
      ]);
      expect(reordered.find((l) => l.id === lessons[1].id)?.position).toBe(1);
      expect(reordered.find((l) => l.id === lessons[0].id)?.position).toBe(2);
    });

    it("reverses a longer list of lessons", async () => {
      const { course, lessons } = await createCourseWithLessons(
        instructorA,
        "Reverse Reorder Course",
        4,
      );
      const reversedIds = [...lessons].reverse().map((l) => l.id);
      const reordered = await lessonService.reorderLessons(
        instructorA,
        course.slug,
        reversedIds,
      );

      const byId = new Map(reordered.map((l) => [l.id, l.position]));
      expect(byId.get(lessons[0].id)).toBe(4);
      expect(byId.get(lessons[1].id)).toBe(3);
      expect(byId.get(lessons[2].id)).toBe(2);
      expect(byId.get(lessons[3].id)).toBe(1);
    });

    it("rejects a duplicate id in the submitted order and leaves positions unchanged", async () => {
      const { course, lessons } = await createCourseWithLessons(
        instructorA,
        "Duplicate Reorder Course",
        2,
      );
      await expect(
        lessonService.reorderLessons(instructorA, course.slug, [
          lessons[0].id,
          lessons[0].id,
        ]),
      ).rejects.toBeTruthy();

      const { lessons: unchanged } = await lessonService.getLessonsForActor(
        course.slug,
        instructorA,
      );
      expect((unchanged as { position: number }[]).map((l) => l.position).sort()).toEqual(
        [1, 2],
      );
    });

    it("rejects a submission that omits one of the course's lessons", async () => {
      const { course, lessons } = await createCourseWithLessons(
        instructorA,
        "Missing Lesson Reorder Course",
        3,
      );
      await expect(
        lessonService.reorderLessons(instructorA, course.slug, [
          lessons[0].id,
          lessons[1].id,
        ]),
      ).rejects.toMatchObject({ code: "INVALID_REQUEST" });
    });

    it("rejects a submission containing a lesson id from a different course, and leaves both courses' ordering untouched (full rollback)", async () => {
      const { course: courseA, lessons: lessonsA } = await createCourseWithLessons(
        instructorA,
        "Rollback Course A",
        2,
      );
      const { course: courseB, lessons: lessonsB } = await createCourseWithLessons(
        instructorA,
        "Rollback Course B",
        1,
      );

      await expect(
        lessonService.reorderLessons(instructorA, courseA.slug, [
          lessonsA[1].id,
          lessonsB[0].id,
        ]),
      ).rejects.toMatchObject({ code: "INVALID_REQUEST" });

      const { lessons: aAfter } = await lessonService.getLessonsForActor(
        courseA.slug,
        instructorA,
      );
      expect((aAfter as { position: number }[]).map((l) => l.position).sort()).toEqual([
        1, 2,
      ]);

      const { lessons: bAfter } = await lessonService.getLessonsForActor(
        courseB.slug,
        instructorA,
      );
      expect((bAfter as { position: number }[]).map((l) => l.position)).toEqual([1]);
    });

    it("a non-owning instructor cannot reorder another instructor's lessons", async () => {
      const { course, lessons } = await createCourseWithLessons(
        instructorA,
        "Reorder Denied Course",
        2,
      );
      await expect(
        lessonService.reorderLessons(instructorB, course.slug, [
          lessons[1].id,
          lessons[0].id,
        ]),
      ).rejects.toMatchObject({ code: "COURSE_NOT_FOUND" });
    });

    it("positions persist after reordering (read back fresh, not just the returned value)", async () => {
      const { course, lessons } = await createCourseWithLessons(
        instructorA,
        "Persistence Reorder Course",
        3,
      );
      await lessonService.reorderLessons(instructorA, course.slug, [
        lessons[2].id,
        lessons[0].id,
        lessons[1].id,
      ]);

      const { lessons: freshRead } = await lessonService.getLessonsForActor(
        course.slug,
        instructorA,
      );
      const byId = new Map(
        (freshRead as { id: string; position: number }[]).map((l) => [l.id, l.position]),
      );
      expect(byId.get(lessons[2].id)).toBe(1);
      expect(byId.get(lessons[0].id)).toBe(2);
      expect(byId.get(lessons[1].id)).toBe(3);
    });
  });
});
