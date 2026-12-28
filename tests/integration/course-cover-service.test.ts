import { afterAll, beforeAll, beforeEach, describe, expect, it } from "vitest";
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
});
