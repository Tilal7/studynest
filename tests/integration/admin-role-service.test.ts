import { afterAll, afterEach, beforeAll, describe, expect, it, vi } from "vitest";
import { PrismaBetterSqlite3 } from "@prisma/adapter-better-sqlite3";
import { Category, Level, PrismaClient, PublicationStatus, Role } from "@prisma/client";
import {
  applyMigrations,
  createTestDatabaseUrl,
  destroyTestDatabase,
} from "./helpers/test-db";
import type { SafeUser } from "@/types/user";

/**
 * Exercises `changeUserRole`'s full guard sequence against a real,
 * isolated database - self-demotion, the last-administrator invariant
 * (including under genuine concurrency), the instructor/student
 * relationship policy, no-op semantics, and session revocation. One
 * database per file (see course-discovery.test.ts's documented
 * convention).
 */
describe("changeUserRole", () => {
  let dbUrl: string;
  let setupClient: PrismaClient;
  let changeUserRole: (typeof import("@/server/services/admin-service"))["changeUserRole"];

  let adminA: SafeUser;
  let adminB: SafeUser;

  function asSafeUser(user: {
    id: string;
    name: string;
    email: string;
    role: Role;
  }): SafeUser {
    return { id: user.id, name: user.name, email: user.email, role: user.role };
  }

  beforeAll(async () => {
    dbUrl = createTestDatabaseUrl();
    applyMigrations(dbUrl);
    process.env.DATABASE_URL = dbUrl;
    setupClient = new PrismaClient({ adapter: new PrismaBetterSqlite3({ url: dbUrl }) });

    const a = await setupClient.user.create({
      data: {
        name: "Admin A",
        email: "role-admin-a@example.com",
        passwordHash: "x",
        role: Role.ADMIN,
      },
    });
    const b = await setupClient.user.create({
      data: {
        name: "Admin B",
        email: "role-admin-b@example.com",
        passwordHash: "x",
        role: Role.ADMIN,
      },
    });
    adminA = asSafeUser(a);
    adminB = asSafeUser(b);

    ({ changeUserRole } = await import("@/server/services/admin-service"));
  });

  afterAll(async () => {
    await setupClient.$disconnect();
    destroyTestDatabase(dbUrl);
  });

  it("an administrator cannot change their own role", async () => {
    await expect(changeUserRole(adminA, adminA.id, Role.STUDENT)).rejects.toMatchObject({
      status: 403,
    });
    const row = await setupClient.user.findUnique({ where: { id: adminA.id } });
    expect(row?.role).toBe(Role.ADMIN);
  });

  it("rejects a nonexistent target user", async () => {
    await expect(
      changeUserRole(adminA, "nonexistent-user-id", Role.INSTRUCTOR),
    ).rejects.toMatchObject({ status: 404 });
  });

  it("a no-op role change (same role) succeeds without writing or revoking sessions", async () => {
    const target = await setupClient.user.create({
      data: {
        name: "Noop Student",
        email: "role-noop-student@example.com",
        passwordHash: "x",
        role: Role.STUDENT,
      },
    });
    const session = await setupClient.session.create({
      data: {
        tokenHash: "fake-hash-noop",
        userId: target.id,
        expiresAt: new Date(Date.now() + 1000 * 60 * 60),
      },
    });

    const result = await changeUserRole(adminA, target.id, Role.STUDENT);
    expect(result.role).toBe(Role.STUDENT);

    const stillThere = await setupClient.session.findUnique({
      where: { id: session.id },
    });
    expect(stillThere).not.toBeNull();
  });

  it("a genuine role change revokes the target's existing sessions", async () => {
    const target = await setupClient.user.create({
      data: {
        name: "Promotable Student",
        email: "role-promotable-student@example.com",
        passwordHash: "x",
        role: Role.STUDENT,
      },
    });
    const session = await setupClient.session.create({
      data: {
        tokenHash: "fake-hash-promote",
        userId: target.id,
        expiresAt: new Date(Date.now() + 1000 * 60 * 60),
      },
    });

    const result = await changeUserRole(adminA, target.id, Role.INSTRUCTOR);
    expect(result.role).toBe(Role.INSTRUCTOR);

    const revoked = await setupClient.session.findUnique({ where: { id: session.id } });
    expect(revoked).toBeNull();
  });

  it("cannot move an instructor who still owns a course away from INSTRUCTOR", async () => {
    const instructor = await setupClient.user.create({
      data: {
        name: "Owning Instructor",
        email: "role-owning-instructor@example.com",
        passwordHash: "x",
        role: Role.INSTRUCTOR,
      },
    });
    await setupClient.course.create({
      data: {
        title: "Still Owned Course",
        slug: "role-test-still-owned-course",
        description: "A fixture course that blocks a role change.",
        category: Category.DEVELOPMENT,
        level: Level.BEGINNER,
        priceCents: 0,
        instructorId: instructor.id,
        status: PublicationStatus.DRAFT,
      },
    });

    await expect(
      changeUserRole(adminA, instructor.id, Role.STUDENT),
    ).rejects.toMatchObject({ status: 409 });

    const row = await setupClient.user.findUnique({ where: { id: instructor.id } });
    expect(row?.role).toBe(Role.INSTRUCTOR);
  });

  it("cannot move a student with an active enrolment away from STUDENT", async () => {
    const instructor = await setupClient.user.create({
      data: {
        name: "Enrolment Course Instructor",
        email: "role-enrolment-instructor@example.com",
        passwordHash: "x",
        role: Role.INSTRUCTOR,
      },
    });
    const course = await setupClient.course.create({
      data: {
        title: "Enrolment Fixture Course",
        slug: "role-test-enrolment-course",
        description: "A fixture course used only for its enrolment.",
        category: Category.DEVELOPMENT,
        level: Level.BEGINNER,
        priceCents: 0,
        instructorId: instructor.id,
        status: PublicationStatus.PUBLISHED,
        publishedAt: new Date(),
      },
    });
    const student = await setupClient.user.create({
      data: {
        name: "Enrolled Student",
        email: "role-enrolled-student@example.com",
        passwordHash: "x",
        role: Role.STUDENT,
      },
    });
    await setupClient.enrollment.create({
      data: { studentId: student.id, courseId: course.id },
    });

    await expect(
      changeUserRole(adminA, student.id, Role.INSTRUCTOR),
    ).rejects.toMatchObject({ status: 409 });
  });

  it("an eligible student with no enrolments can be promoted to instructor", async () => {
    const student = await setupClient.user.create({
      data: {
        name: "Eligible Student",
        email: "role-eligible-student@example.com",
        passwordHash: "x",
        role: Role.STUDENT,
      },
    });
    const result = await changeUserRole(adminA, student.id, Role.INSTRUCTOR);
    expect(result.role).toBe(Role.INSTRUCTOR);
  });

  it("rejects demoting the platform's last administrator (repository-level invariant)", async () => {
    // Self-demotion is already blocked at the service layer (tested
    // above), which means a single sequential `changeUserRole` call can
    // never actually be the one that drops the platform to zero admins
    // - the acting admin is, by construction, never the target, so they
    // always remain an admin afterward. The invariant this guards
    // against is therefore tested directly at the repository method
    // responsible for it: reduce the platform to exactly one
    // administrator, then call `demoteAdminIfNotLast` on that sole
    // admin and confirm it refuses (0 affected rows, role untouched) -
    // the same atomic SQL statement `changeUserRole` relies on.
    const { adminRepository } = await import("@/server/repositories/admin-repository");

    const allAdmins = await setupClient.user.findMany({ where: { role: Role.ADMIN } });
    const [keep, ...rest] = allAdmins;
    for (const extra of rest) {
      await setupClient.user.update({
        where: { id: extra.id },
        data: { role: Role.STUDENT },
      });
    }
    expect(await setupClient.user.count({ where: { role: Role.ADMIN } })).toBe(1);

    const affected = await adminRepository.demoteAdminIfNotLast(keep.id, Role.STUDENT);
    expect(affected).toBe(0);

    const row = await setupClient.user.findUnique({ where: { id: keep.id } });
    expect(row?.role).toBe(Role.ADMIN);

    // Restore adminA/adminB as administrators for any tests that run
    // after this one and still expect them.
    await setupClient.user.update({
      where: { id: adminA.id },
      data: { role: Role.ADMIN },
    });
    await setupClient.user.update({
      where: { id: adminB.id },
      data: { role: Role.ADMIN },
    });
  });

  it("preserves at least one administrator under concurrent demotion attempts on the last two admins", async () => {
    const soleA = await setupClient.user.create({
      data: {
        name: "Concurrent Admin A",
        email: "role-concurrent-admin-a@example.com",
        passwordHash: "x",
        role: Role.ADMIN,
      },
    });
    const soleB = await setupClient.user.create({
      data: {
        name: "Concurrent Admin B",
        email: "role-concurrent-admin-b@example.com",
        passwordHash: "x",
        role: Role.ADMIN,
      },
    });

    // Demote every OTHER admin on the platform first, so soleA/soleB
    // really are the only two remaining administrators.
    const others = await setupClient.user.findMany({
      where: { role: Role.ADMIN, id: { notIn: [soleA.id, soleB.id] } },
    });
    for (const extra of others) {
      await setupClient.user.update({
        where: { id: extra.id },
        data: { role: Role.STUDENT },
      });
    }

    const actorA = asSafeUser(soleA);
    const actorB = asSafeUser(soleB);

    const results = await Promise.allSettled([
      changeUserRole(actorA, soleB.id, Role.STUDENT),
      changeUserRole(actorB, soleA.id, Role.STUDENT),
    ]);

    const remainingAdmins = await setupClient.user.count({ where: { role: Role.ADMIN } });
    expect(remainingAdmins).toBeGreaterThanOrEqual(1);
    // At least one of the two reciprocal demotions must have been
    // rejected - both cannot have succeeded, or there would be zero
    // administrators left.
    const rejected = results.filter((r) => r.status === "rejected");
    expect(rejected.length).toBeGreaterThanOrEqual(1);

    // `others` above demoted adminA/adminB (the outer-scope fixtures
    // every later test uses as the acting administrator) to STUDENT as
    // a side effect of isolating soleA/soleB - restore them so tests
    // that run after this one still have a genuine acting admin, the
    // same cleanup the preceding "last administrator" test already does
    // for itself.
    await setupClient.user.update({
      where: { id: adminA.id },
      data: { role: Role.ADMIN },
    });
    await setupClient.user.update({
      where: { id: adminB.id },
      data: { role: Role.ADMIN },
    });
  });

  describe("transactional atomicity (independent review follow-up)", () => {
    afterEach(() => {
      vi.restoreAllMocks();
    });

    it("a thrown error during session revocation rolls back the role update too - they succeed or fail together", async () => {
      const { adminRepository } = await import("@/server/repositories/admin-repository");
      const target = await setupClient.user.create({
        data: {
          name: "Atomicity Student",
          email: "role-atomicity-student@example.com",
          passwordHash: "x",
          role: Role.STUDENT,
        },
      });

      const revokeSpy = vi
        .spyOn(adminRepository, "revokeSessionsFor")
        .mockRejectedValueOnce(new Error("simulated session-store failure"));

      await expect(changeUserRole(adminA, target.id, Role.INSTRUCTOR)).rejects.toThrow(
        "simulated session-store failure",
      );

      // The role update ran inside the same transaction as the (failed)
      // session revocation - the thrown error must have rolled back
      // BOTH, not left the role changed with revocation silently lost.
      const row = await setupClient.user.findUnique({ where: { id: target.id } });
      expect(row?.role).toBe(Role.STUDENT);

      revokeSpy.mockRestore();
      // A genuine retry (no mock this time) must succeed normally,
      // proving the rollback left the row in a clean, retryable state.
      const result = await changeUserRole(adminA, target.id, Role.INSTRUCTOR);
      expect(result.role).toBe(Role.INSTRUCTOR);
    });

    it("concurrent double role-change requests on the same target never corrupt the final state, regardless of which one SQLite serializes first", async () => {
      // Each `changeUserRole` call is one fully atomic transaction, and
      // SQLite's single-writer model runs the two calls below
      // completely sequentially - whichever starts second always reads
      // the FIRST one's already-committed result (there is no window
      // where both read the original `STUDENT` role before either
      // writes). That makes both of these transitions genuinely valid
      // in sequence (STUDENT->INSTRUCTOR, then INSTRUCTOR->ADMIN) - the
      // invariant this test actually protects is that the final
      // database state always matches whichever change actually ran
      // last, never a corrupted mix of the two, and every settled
      // result (fulfilled or conflicted) agrees with it.
      const target = await setupClient.user.create({
        data: {
          name: "Doubly Targeted Student",
          email: "role-doubly-targeted@example.com",
          passwordHash: "x",
          role: Role.STUDENT,
        },
      });

      const results = await Promise.allSettled([
        changeUserRole(adminA, target.id, Role.INSTRUCTOR),
        changeUserRole(adminB, target.id, Role.ADMIN),
      ]);

      // Both transitions are individually valid whichever order SQLite
      // actually serializes them in (there are enough other
      // administrators for either ordering's intermediate "is this
      // still ADMIN" check to pass), so both are expected to fulfil -
      // the property under test is that the final row always agrees
      // with whichever one actually ran last, never a value neither
      // call ever returned.
      const fulfilledRoles = results
        .filter((r) => r.status === "fulfilled")
        .map((r) => r.value.role);
      expect(fulfilledRoles.length).toBeGreaterThanOrEqual(1);

      const row = await setupClient.user.findUnique({ where: { id: target.id } });
      expect(fulfilledRoles).toContain(row?.role);
    });

    it("a duplicate concurrent submission of the identical role change resolves both requests safely, with no over-grant and no error", async () => {
      // A double-click or a retried request sending the SAME target
      // role twice must never surface as an unexplained failure, and
      // must never apply the change twice in a way that could, e.g.,
      // revoke sessions established by the first request's own
      // follow-up actions. Because the second call's own fresh read
      // (inside its own transaction) sees the role the first call
      // already committed, it resolves through the existing no-op path
      // (`target.role === newRole`) rather than erroring.
      const target = await setupClient.user.create({
        data: {
          name: "Idempotent Promotion Student",
          email: "role-idempotent-student@example.com",
          passwordHash: "x",
          role: Role.STUDENT,
        },
      });

      const results = await Promise.allSettled([
        changeUserRole(adminA, target.id, Role.INSTRUCTOR),
        changeUserRole(adminB, target.id, Role.INSTRUCTOR),
      ]);

      for (const result of results) {
        expect(result.status).toBe("fulfilled");
        if (result.status === "fulfilled") {
          expect(result.value.role).toBe(Role.INSTRUCTOR);
        }
      }

      const row = await setupClient.user.findUnique({ where: { id: target.id } });
      expect(row?.role).toBe(Role.INSTRUCTOR);
    });

    it("a course created for an instructor while their demotion is in flight never leaves them demoted while still owning it", async () => {
      // Regresses the staleness this review flagged: the relationship
      // check (0 owned courses) and the role write must not straddle a
      // window where a concurrent course creation can land in between.
      // Both the role-change transaction and the raw course insert
      // below contend for the same SQLite connection, so one is
      // serialized strictly before the other - the assertion checks the
      // resulting invariant holds regardless of which one that was,
      // rather than asserting a specific winner.
      const instructor = await setupClient.user.create({
        data: {
          name: "Race Instructor",
          email: "role-race-instructor@example.com",
          passwordHash: "x",
          role: Role.INSTRUCTOR,
        },
      });

      const createRaceCourse = () =>
        setupClient.course.create({
          data: {
            title: "Race Condition Course",
            slug: `role-race-course-${Date.now()}`,
            description: "A course created concurrently with a role-change attempt.",
            category: Category.DEVELOPMENT,
            level: Level.BEGINNER,
            priceCents: 0,
            instructorId: instructor.id,
            status: PublicationStatus.DRAFT,
          },
        });

      await Promise.allSettled([
        changeUserRole(adminA, instructor.id, Role.STUDENT),
        createRaceCourse(),
      ]);

      const row = await setupClient.user.findUnique({ where: { id: instructor.id } });
      const ownedCourses = await setupClient.course.count({
        where: { instructorId: instructor.id },
      });
      // The invariant this test protects: never role=STUDENT (or
      // anything other than INSTRUCTOR) while still owning a course.
      if (row?.role !== Role.INSTRUCTOR) {
        expect(ownedCourses).toBe(0);
      }
    });
  });
});
