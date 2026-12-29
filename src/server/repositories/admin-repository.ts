import { prisma } from "@/lib/prisma";
import { Role, type Prisma } from "@prisma/client";

/**
 * Every read/write below defaults to the top-level `prisma` client but
 * also accepts a `Prisma.TransactionClient`, so `changeUserRole`
 * (`admin-service.ts`) can run the entire decisive guard-and-write
 * sequence - actor re-check, relationship checks, role update, session
 * revocation - inside one `prisma.$transaction`. Without this, each
 * step was its own round trip: a relationship check could read "0
 * courses" and then lose a race to a course created in the gap before
 * the role actually changed, and a thrown error between the role update
 * and the session-revocation call would leave the two out of sync.
 */
type Executor = typeof prisma | Prisma.TransactionClient;

export const adminRepository = {
  async getPlatformCounts() {
    const [
      totalStudents,
      totalInstructors,
      totalAdmins,
      totalCourses,
      publishedCourses,
      totalLessons,
      totalEnrollments,
      coursesByCategory,
    ] = await Promise.all([
      prisma.user.count({ where: { role: Role.STUDENT } }),
      prisma.user.count({ where: { role: Role.INSTRUCTOR } }),
      prisma.user.count({ where: { role: Role.ADMIN } }),
      prisma.course.count(),
      prisma.course.count({ where: { status: "PUBLISHED" } }),
      prisma.lesson.count(),
      prisma.enrollment.count(),
      prisma.course.groupBy({ by: ["category"], _count: { _all: true } }),
    ]);

    return {
      totalStudents,
      totalInstructors,
      totalAdmins,
      totalCourses,
      publishedCourses,
      draftCourses: totalCourses - publishedCourses,
      totalLessons,
      totalEnrollments,
      coursesByCategory,
    };
  },

  /** Every user on the platform, for the admin users table - name/email/role/createdAt only, never passwordHash. */
  async findAllUsers() {
    return prisma.user.findMany({
      orderBy: { createdAt: "asc" },
      select: { id: true, name: true, email: true, role: true, createdAt: true },
    });
  },

  async findUserById(userId: string, client: Executor = prisma) {
    return client.user.findUnique({
      where: { id: userId },
      select: { id: true, name: true, email: true, role: true, createdAt: true },
    });
  },

  /** Current role, re-read fresh at the mutation boundary - never trusted from an earlier request snapshot. */
  async getCurrentRole(userId: string, client: Executor = prisma): Promise<Role | null> {
    const row = await client.user.findUnique({
      where: { id: userId },
      select: { role: true },
    });
    return row?.role ?? null;
  },

  async countAdmins(): Promise<number> {
    return prisma.user.count({ where: { role: Role.ADMIN } });
  },

  async countCoursesOwnedBy(
    instructorId: string,
    client: Executor = prisma,
  ): Promise<number> {
    return client.course.count({ where: { instructorId } });
  },

  async countEnrollmentsFor(
    studentId: string,
    client: Executor = prisma,
  ): Promise<number> {
    return client.enrollment.count({ where: { studentId } });
  },

  /**
   * Atomically demotes an administrator away from ADMIN, but only if at
   * least one OTHER administrator will remain - the count check and the
   * write are the same single SQL statement, closing the race where two
   * concurrent demotions could each see "2 admins, safe to proceed" and
   * jointly leave zero. Returns the number of affected rows: 0 means
   * either the target was no longer ADMIN (someone else already changed
   * it) or this would have removed the last administrator - the caller
   * re-reads the current role to tell those two cases apart.
   */
  async demoteAdminIfNotLast(
    userId: string,
    newRole: Role,
    client: Executor = prisma,
  ): Promise<number> {
    const result = await client.$executeRaw`
      UPDATE "users"
      SET "role" = ${newRole}, "updatedAt" = CURRENT_TIMESTAMP
      WHERE "id" = ${userId}
        AND "role" = 'ADMIN'
        AND (SELECT COUNT(*) FROM "users" WHERE "role" = 'ADMIN') > 1
    `;
    return Number(result);
  },

  /** Scoped role update guarded by the expected current role, so a role that changed concurrently since it was last read is a no-op (0 rows), not a silent overwrite. */
  async setRoleIfCurrently(
    userId: string,
    expectedCurrentRole: Role,
    newRole: Role,
    client: Executor = prisma,
  ): Promise<{ count: number }> {
    return client.user.updateMany({
      where: { id: userId, role: expectedCurrentRole },
      data: { role: newRole },
    });
  },

  /** Revokes every existing session for a user - used immediately after a genuine role change, in the SAME transaction as the role update, so a role change and its session revocation always commit or roll back together. */
  async revokeSessionsFor(userId: string, client: Executor = prisma): Promise<void> {
    await client.session.deleteMany({ where: { userId } });
  },
};
