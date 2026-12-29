import {
  afterAll,
  afterEach,
  beforeAll,
  beforeEach,
  describe,
  expect,
  it,
  vi,
} from "vitest";
import { mkdtemp, rm, readdir } from "node:fs/promises";
import os from "node:os";
import path from "node:path";
import sharp from "sharp";
import { PrismaBetterSqlite3 } from "@prisma/adapter-better-sqlite3";
import { Category, Level, PrismaClient, PublicationStatus, Role } from "@prisma/client";
import {
  applyMigrations,
  createTestDatabaseUrl,
  destroyTestDatabase,
} from "./helpers/test-db";
import type { SafeUser } from "@/types/user";

/**
 * Full upload/replace/remove lifecycle against a real, isolated
 * database AND a real, isolated temporary storage directory - this is
 * the one place database-reference and filesystem-file consistency is
 * actually proven together, not just asserted separately. One database
 * per file (see course-discovery.test.ts's documented convention) since
 * the `@/lib/prisma` singleton is constructed from `DATABASE_URL` at
 * first dynamic import within a file and does not re-read it afterward.
 */
describe("course-cover-service", () => {
  let dbUrl: string;
  let storageDir: string;
  let setupClient: PrismaClient;
  let uploadCourseCover: (typeof import("@/server/services/course-cover-service"))["uploadCourseCover"];
  let removeCourseCover: (typeof import("@/server/services/course-cover-service"))["removeCourseCover"];
  let deleteCourse: (typeof import("@/server/services/course-service"))["deleteCourse"];

  let ownerActor: SafeUser;
  let otherInstructorActor: SafeUser;
  let adminActor: SafeUser;
  let courseSlug: string;

  async function makeJpeg(width = 400, height = 300): Promise<Buffer> {
    return sharp({
      create: { width, height, channels: 3, background: { r: 10, g: 20, b: 30 } },
    })
      .jpeg()
      .toBuffer();
  }

  beforeAll(async () => {
    dbUrl = createTestDatabaseUrl();
    applyMigrations(dbUrl);
    process.env.DATABASE_URL = dbUrl;

    storageDir = await mkdtemp(path.join(os.tmpdir(), "studynest-cover-service-"));
    process.env.COURSE_COVERS_DIR = storageDir;

    setupClient = new PrismaClient({ adapter: new PrismaBetterSqlite3({ url: dbUrl }) });

    const owner = await setupClient.user.create({
      data: {
        name: "Owning Instructor",
        email: "cover-owner@example.com",
        passwordHash: "x",
        role: Role.INSTRUCTOR,
      },
    });
    const other = await setupClient.user.create({
      data: {
        name: "Other Instructor",
        email: "cover-other@example.com",
        passwordHash: "x",
        role: Role.INSTRUCTOR,
      },
    });
    const admin = await setupClient.user.create({
      data: {
        name: "Platform Admin",
        email: "cover-admin@example.com",
        passwordHash: "x",
        role: Role.ADMIN,
      },
    });
    ownerActor = { id: owner.id, name: owner.name, email: owner.email, role: owner.role };
    otherInstructorActor = {
      id: other.id,
      name: other.name,
      email: other.email,
      role: other.role,
    };
    adminActor = { id: admin.id, name: admin.name, email: admin.email, role: admin.role };

    ({ uploadCourseCover, removeCourseCover } =
      await import("@/server/services/course-cover-service"));
    ({ deleteCourse } = await import("@/server/services/course-service"));
  });

  afterAll(async () => {
    await setupClient.$disconnect();
    destroyTestDatabase(dbUrl);
    await rm(storageDir, { recursive: true, force: true });
  });

  beforeEach(async () => {
    const course = await setupClient.course.create({
      data: {
        title: "Cover Lifecycle Course",
        slug: `cover-lifecycle-${Date.now()}-${Math.random().toString(36).slice(2)}`,
        description: "A fixture course for cover lifecycle tests.",
        category: Category.DEVELOPMENT,
        level: Level.BEGINNER,
        priceCents: 0,
        instructorId: ownerActor.id,
        status: PublicationStatus.PUBLISHED,
        publishedAt: new Date(),
      },
    });
    courseSlug = course.slug;
  });

  it("uploads a cover: database reference and real file both exist", async () => {
    const { cover } = await uploadCourseCover(ownerActor, courseSlug, await makeJpeg());

    const row = await setupClient.course.findUnique({ where: { slug: courseSlug } });
    expect(row?.coverKey).toBe(cover.key);
    expect(row?.coverWidth).toBe(cover.width);
    expect(row?.coverHeight).toBe(cover.height);

    const files = await readdir(storageDir);
    expect(files).toContain(cover.key);
  });

  it("replacing a cover removes the old file and keeps only the new one referenced", async () => {
    const first = await uploadCourseCover(
      ownerActor,
      courseSlug,
      await makeJpeg(400, 300),
    );
    const second = await uploadCourseCover(
      ownerActor,
      courseSlug,
      await makeJpeg(500, 350),
    );

    expect(second.cover.key).not.toBe(first.cover.key);

    const row = await setupClient.course.findUnique({ where: { slug: courseSlug } });
    expect(row?.coverKey).toBe(second.cover.key);

    const files = await readdir(storageDir);
    expect(files).toContain(second.cover.key);
    expect(files).not.toContain(first.cover.key);
  });

  it("removing a cover clears the database reference and deletes the file", async () => {
    const { cover } = await uploadCourseCover(ownerActor, courseSlug, await makeJpeg());
    await removeCourseCover(ownerActor, courseSlug);

    const row = await setupClient.course.findUnique({ where: { slug: courseSlug } });
    expect(row?.coverKey).toBeNull();
    expect(row?.coverWidth).toBeNull();
    expect(row?.coverHeight).toBeNull();

    const files = await readdir(storageDir);
    expect(files).not.toContain(cover.key);
  });

  it("removing a cover when none is set is a safe no-op", async () => {
    await expect(removeCourseCover(ownerActor, courseSlug)).resolves.toBeUndefined();
  });

  it("a failed (invalid-image) upload does not modify the course or write any file", async () => {
    const before = await setupClient.course.findUnique({ where: { slug: courseSlug } });
    const filesBefore = await readdir(storageDir);

    await expect(
      uploadCourseCover(ownerActor, courseSlug, Buffer.from("not an image")),
    ).rejects.toThrow();

    const after = await setupClient.course.findUnique({ where: { slug: courseSlug } });
    expect(after?.coverKey).toBe(before?.coverKey);
    const filesAfter = await readdir(storageDir);
    expect(filesAfter).toEqual(filesBefore);
  });

  it("a non-owning instructor cannot upload a cover to someone else's course", async () => {
    await expect(
      uploadCourseCover(otherInstructorActor, courseSlug, await makeJpeg()),
    ).rejects.toMatchObject({ status: 403 });

    const row = await setupClient.course.findUnique({ where: { slug: courseSlug } });
    expect(row?.coverKey).toBeNull();
  });

  it("an administrator can upload a cover to another instructor's course", async () => {
    const { cover } = await uploadCourseCover(adminActor, courseSlug, await makeJpeg());
    const row = await setupClient.course.findUnique({ where: { slug: courseSlug } });
    expect(row?.coverKey).toBe(cover.key);
  });

  it("uploading to a nonexistent course slug fails cleanly, without writing an orphan file", async () => {
    const filesBefore = await readdir(storageDir);
    await expect(
      uploadCourseCover(ownerActor, "does-not-exist-slug", await makeJpeg()),
    ).rejects.toMatchObject({ status: 404 });
    const filesAfter = await readdir(storageDir);
    expect(filesAfter).toEqual(filesBefore);
  });

  it("deleting a course removes its cover file", async () => {
    const { cover } = await uploadCourseCover(ownerActor, courseSlug, await makeJpeg());
    await deleteCourse(ownerActor, courseSlug);

    const files = await readdir(storageDir);
    expect(files).not.toContain(cover.key);
    const row = await setupClient.course.findUnique({ where: { slug: courseSlug } });
    expect(row).toBeNull();
  });

  describe("concurrent-replacement and failed-write cleanup (independent review follow-up)", () => {
    afterEach(() => {
      vi.restoreAllMocks();
    });

    it("two concurrent replacements of the same course leave no orphan - the loser's own new file is cleaned up, not the shared old one twice", async () => {
      const { cover: initial } = await uploadCourseCover(
        ownerActor,
        courseSlug,
        await makeJpeg(300, 200),
      );
      // `storageDir` is shared across every test in this file, and
      // earlier tests deliberately leave their own uploaded file present
      // (they're testing "the file exists", not cleaning up afterward) -
      // scope this test's orphan check to the delta it itself creates,
      // not the whole directory's accumulated history.
      const filesBeforeRace = new Set(await readdir(storageDir));

      const results = await Promise.allSettled([
        uploadCourseCover(ownerActor, courseSlug, await makeJpeg(400, 300)),
        uploadCourseCover(ownerActor, courseSlug, await makeJpeg(500, 400)),
      ]);

      const fulfilledKeys = results
        .filter((r) => r.status === "fulfilled")
        .map((r) => r.value.cover.key);
      // Both may succeed sequentially (SQLite's single-writer model means
      // the second one's own fresh read sees the first's already-
      // committed key and replaces that validly) - the property under
      // test is that every NEW file this race created is referenced by
      // the final row, and the row's key is one of the keys an upload
      // call actually returned, never a stale winner nobody has.
      const row = await setupClient.course.findUnique({ where: { slug: courseSlug } });
      const newFilesFromRace = (await readdir(storageDir)).filter(
        (file) => !filesBeforeRace.has(file),
      );

      expect(fulfilledKeys).toContain(row?.coverKey);
      expect(newFilesFromRace).toContain(row?.coverKey);
      expect(newFilesFromRace).not.toContain(initial.key);
      // No file this race created is left unreferenced - every one of
      // them is either the current row's key or one an upload call
      // actually returned, never the losing attempt's orphaned write.
      for (const file of newFilesFromRace) {
        expect([row?.coverKey, ...fulfilledKeys]).toContain(file);
      }
    });

    it("a thrown exception during the database write cleans up the just-written file instead of orphaning it", async () => {
      const { courseRepository } =
        await import("@/server/repositories/course-repository");
      const filesBefore = await readdir(storageDir);

      vi.spyOn(courseRepository, "updateCoverIfCurrentKeyMatches").mockRejectedValueOnce(
        new Error("simulated database failure"),
      );

      await expect(
        uploadCourseCover(ownerActor, courseSlug, await makeJpeg()),
      ).rejects.toThrow("simulated database failure");

      const filesAfter = await readdir(storageDir);
      expect(filesAfter).toEqual(filesBefore);
      const row = await setupClient.course.findUnique({ where: { slug: courseSlug } });
      expect(row?.coverKey).toBeNull();
    });

    it("removing a cover that a concurrent replacement already changed is rejected, and the replacement's new file survives", async () => {
      await uploadCourseCover(ownerActor, courseSlug, await makeJpeg(300, 200));
      const course = await setupClient.course.findUnique({ where: { slug: courseSlug } });
      const staleKey = course!.coverKey!;

      // Simulate "removeCourseCover read the course, then a concurrent
      // replacement committed" by replacing it for real before the
      // removal's own conditional update runs.
      const { cover: replaced } = await uploadCourseCover(
        ownerActor,
        courseSlug,
        await makeJpeg(500, 400),
      );
      expect(replaced.key).not.toBe(staleKey);

      const { courseRepository } =
        await import("@/server/repositories/course-repository");
      const realUpdate =
        courseRepository.updateCoverIfCurrentKeyMatches.bind(courseRepository);
      const spy = vi
        .spyOn(courseRepository, "updateCoverIfCurrentKeyMatches")
        .mockImplementationOnce(async (courseId, scopeInstructorId) =>
          // Force the exact race: condition the call on the STALE key,
          // as if `removeCourseCover` had read the course before the
          // replacement above ever happened.
          realUpdate(courseId, scopeInstructorId, staleKey, {
            coverKey: null,
            coverWidth: null,
            coverHeight: null,
          }),
        );

      await expect(removeCourseCover(ownerActor, courseSlug)).rejects.toMatchObject({
        status: 409,
      });
      spy.mockRestore();

      const row = await setupClient.course.findUnique({ where: { slug: courseSlug } });
      expect(row?.coverKey).toBe(replaced.key);
      const files = await readdir(storageDir);
      expect(files).toContain(replaced.key);
    });
  });

  describe("attachProcessedCoverToNewCourse (course-creation upload)", () => {
    let attachProcessedCoverToNewCourse: (typeof import("@/server/services/course-cover-service"))["attachProcessedCoverToNewCourse"];
    let processUploadedCoverImage: (typeof import("@/server/media/image-processing"))["processUploadedCoverImage"];

    beforeAll(async () => {
      ({ attachProcessedCoverToNewCourse } =
        await import("@/server/services/course-cover-service"));
      ({ processUploadedCoverImage } = await import("@/server/media/image-processing"));
    });

    afterEach(() => {
      vi.restoreAllMocks();
    });

    it("attaches an already-processed image to a freshly created course", async () => {
      const course = await setupClient.course.findUniqueOrThrow({
        where: { slug: courseSlug },
      });
      const processed = await processUploadedCoverImage(await makeJpeg());
      const result = await attachProcessedCoverToNewCourse(
        course.id,
        ownerActor.id,
        processed,
      );

      expect(result).not.toBeNull();
      const row = await setupClient.course.findUnique({ where: { slug: courseSlug } });
      expect(row?.coverKey).toBe(result?.key);
      const files = await readdir(storageDir);
      expect(files).toContain(result?.key);
    });

    it("returns null and writes no orphan file when the target course no longer exists", async () => {
      const processed = await processUploadedCoverImage(await makeJpeg());
      const filesBefore = await readdir(storageDir);

      const result = await attachProcessedCoverToNewCourse(
        "nonexistent-course-id",
        ownerActor.id,
        processed,
      );

      expect(result).toBeNull();
      const filesAfter = await readdir(storageDir);
      expect(filesAfter).toEqual(filesBefore);
    });

    it("returns null (without throwing) when the database write itself throws", async () => {
      const { courseRepository } =
        await import("@/server/repositories/course-repository");
      const course = await setupClient.course.findUniqueOrThrow({
        where: { slug: courseSlug },
      });
      const processed = await processUploadedCoverImage(await makeJpeg());
      const filesBefore = await readdir(storageDir);

      vi.spyOn(courseRepository, "updateCoverIfCurrentKeyMatches").mockRejectedValueOnce(
        new Error("simulated database failure"),
      );

      const result = await attachProcessedCoverToNewCourse(
        course.id,
        ownerActor.id,
        processed,
      );

      expect(result).toBeNull();
      const filesAfter = await readdir(storageDir);
      expect(filesAfter).toEqual(filesBefore);
    });
  });
});
