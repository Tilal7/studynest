import { Role } from "@prisma/client";
import { prisma } from "@/lib/prisma";
import { adminRepository } from "@/server/repositories/admin-repository";
import { ServiceError } from "@/lib/api/service-error";
import type { Category } from "@prisma/client";
import type { SafeUser } from "@/types/user";

export type PlatformSummary = {
  totalStudents: number;
  totalInstructors: number;
  totalAdmins: number;
  totalCourses: number;
  publishedCourses: number;
  draftCourses: number;
  totalLessons: number;
  totalEnrollments: number;
  coursesByCategory: { category: Category; count: number }[];
};

/** A read-only platform summary for the admin dashboard. No user PII, no password hashes, no session tokens - aggregate counts only. */
export async function getPlatformSummary(): Promise<PlatformSummary> {
  const counts = await adminRepository.getPlatformCounts();

  return {
    totalStudents: counts.totalStudents,
    totalInstructors: counts.totalInstructors,
    totalAdmins: counts.totalAdmins,
    totalCourses: counts.totalCourses,
    publishedCourses: counts.publishedCourses,
    draftCourses: counts.draftCourses,
    totalLessons: counts.totalLessons,
    totalEnrollments: counts.totalEnrollments,
    coursesByCategory: counts.coursesByCategory.map((c) => ({
      category: c.category,
      count: c._count._all,
    })),
  };
}

export type AdminUserSummary = {
  id: string;
  name: string;
  email: string;
  role: Role;
  createdAt: string;
};

function toUserSummary(row: {
  id: string;
  name: string;
  email: string;
  role: Role;
  createdAt: Date;
}): AdminUserSummary {
  return {
    id: row.id,
    name: row.name,
    email: row.email,
    role: row.role,
    createdAt: row.createdAt.toISOString(),
  };
}

/** Every user on the platform - administrative listing only. Never includes passwordHash, session tokens, or login-attempt internals. */
export async function getUsersForAdmin(): Promise<AdminUserSummary[]> {
  const users = await adminRepository.findAllUsers();
  return users.map(toUserSummary);
}

/**
 * Changes `targetUserId`'s role. The full guard sequence runs inside a
 * single `prisma.$transaction`, not as separate round trips - every
 * step below reads and writes through the same transaction client
 * (`tx`), so the whole sequence commits or rolls back as one unit:
 *
 *   1. `actor` must actually be an administrator, re-checked against
 *      the CURRENT database value (not the `SafeUser` snapshot the
 *      caller already validated) - closes the window where an admin's
 *      own privileges were revoked moments earlier by someone else.
 *      Reading this INSIDE the transaction means the check is decisive
 *      at the exact moment of the write, not just "recent."
 *   2. The target user must exist.
 *   3. An administrator cannot change their own role (self-demotion is
 *      never allowed through this path, regardless of the requested
 *      role).
 *   4. A no-op (requested role === current role) succeeds immediately
 *      without writing anything or revoking any session - see
 *      docs/ADMIN.md "No-op changes."
 *   5. Relationship policy: an INSTRUCTOR who still owns at least one
 *      course, or a STUDENT with at least one enrolment, cannot be
 *      moved to a different role - this project does not cascade-
 *      delete course or learner history just to permit a role change.
 *      Checked in the SAME transaction as the write below, so a course
 *      created or an enrolment made in the gap between this check and
 *      the role update cannot slip through - SQLite's effectively
 *      single-writer model (already relied on elsewhere in this
 *      project - lesson-position append, brute-force lockout) means a
 *      concurrent write attempting to touch the same rows blocks until
 *      this transaction commits or rolls back, not the other way
 *      around. The complementary protection - a user whose role is
 *      changed mid-request can't then USE the old role - is the
 *      pre-existing per-request session role re-validation every
 *      write path already depends on (`docs/AUTH.md`), not new here.
 *   6. Demoting the platform's last administrator is rejected via an
 *      atomic, race-proof conditional update (`demoteAdminIfNotLast`) -
 *      see that repository method's own documentation for why a plain
 *      "count then write" would not be safe under concurrent requests.
 *   7. Every other transition is a scoped update guarded by the
 *      expected current role, so a role that changed concurrently since
 *      step 1 is a conflict, not a silent overwrite.
 *   8. Every existing session belonging to the target user is revoked
 *      in the SAME transaction as the role update - they succeed or
 *      fail together, so a role change can never be persisted with its
 *      session revocation silently lost (or vice versa). See
 *      docs/ADMIN.md "Session handling after role changes."
 */
export async function changeUserRole(
  actor: SafeUser,
  targetUserId: string,
  newRole: Role,
): Promise<AdminUserSummary> {
  return prisma.$transaction(async (tx) => {
    const actorCurrentRole = await adminRepository.getCurrentRole(actor.id, tx);
    if (actorCurrentRole !== Role.ADMIN) {
      throw ServiceError.forbidden("You do not have permission to do that.");
    }

    const target = await adminRepository.findUserById(targetUserId, tx);
    if (!target) {
      throw ServiceError.notFound("User not found.");
    }

    if (target.id === actor.id) {
      throw ServiceError.forbidden("You cannot change your own role.");
    }

    if (target.role === newRole) {
      return toUserSummary(target);
    }

    if (target.role === Role.INSTRUCTOR) {
      const ownedCourses = await adminRepository.countCoursesOwnedBy(target.id, tx);
      if (ownedCourses > 0) {
        throw ServiceError.conflict(
          `This instructor still owns ${ownedCourses} course${ownedCourses === 1 ? "" : "s"}. Reassign or remove their courses before changing their role.`,
        );
      }
    }

    if (target.role === Role.STUDENT) {
      const enrollments = await adminRepository.countEnrollmentsFor(target.id, tx);
      if (enrollments > 0) {
        throw ServiceError.conflict(
          `This student still has ${enrollments} enrolment${enrollments === 1 ? "" : "s"}. Their learning history cannot be changed away from the student role.`,
        );
      }
    }

    if (target.role === Role.ADMIN) {
      const affected = await adminRepository.demoteAdminIfNotLast(target.id, newRole, tx);
      if (affected === 0) {
        const stillAdmin = await adminRepository.getCurrentRole(target.id, tx);
        if (stillAdmin === Role.ADMIN) {
          throw ServiceError.conflict(
            "This is the platform's last administrator - promote another account to administrator first.",
          );
        }
        throw ServiceError.conflict(
          "This user's role was changed by someone else. Please refresh and try again.",
        );
      }
    } else {
      const result = await adminRepository.setRoleIfCurrently(
        target.id,
        target.role,
        newRole,
        tx,
      );
      if (result.count === 0) {
        throw ServiceError.conflict(
          "This user's role was changed by someone else. Please refresh and try again.",
        );
      }
    }

    await adminRepository.revokeSessionsFor(target.id, tx);

    const updated = await adminRepository.findUserById(target.id, tx);
    if (!updated) throw ServiceError.notFound("User not found.");
    return toUserSummary(updated);
  });
}
