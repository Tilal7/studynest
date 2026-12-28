import { Role } from "@prisma/client";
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
 * Changes `targetUserId`'s role. The full guard sequence, in order:
 *
 *   1. `actor` must actually be an administrator, re-checked against
 *      the CURRENT database value (not the `SafeUser` snapshot the
 *      caller already validated) - closes the window where an admin's
 *      own privileges were revoked moments earlier by someone else.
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
 *   6. Demoting the platform's last administrator is rejected via an
 *      atomic, race-proof conditional update (`demoteAdminIfNotLast`) -
 *      see that repository method's own documentation for why a plain
 *      "count then write" would not be safe under concurrent requests.
 *   7. Every other transition is a scoped update guarded by the
 *      expected current role, so a role that changed concurrently since
 *      step 1 is a conflict, not a silent overwrite.
 *
 * On any actual change, every existing session belonging to the target
 * user is revoked in the same step - they must re-authenticate to
 * obtain a session reflecting the new role. See docs/ADMIN.md
 * "Session handling after role changes."
 */
export async function changeUserRole(
  actor: SafeUser,
  targetUserId: string,
  newRole: Role,
): Promise<AdminUserSummary> {
  const actorCurrentRole = await adminRepository.getCurrentRole(actor.id);
  if (actorCurrentRole !== Role.ADMIN) {
    throw ServiceError.forbidden("You do not have permission to do that.");
  }

  const target = await adminRepository.findUserById(targetUserId);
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
    const ownedCourses = await adminRepository.countCoursesOwnedBy(target.id);
    if (ownedCourses > 0) {
      throw ServiceError.conflict(
        `This instructor still owns ${ownedCourses} course${ownedCourses === 1 ? "" : "s"}. Reassign or remove their courses before changing their role.`,
      );
    }
  }

  if (target.role === Role.STUDENT) {
    const enrollments = await adminRepository.countEnrollmentsFor(target.id);
    if (enrollments > 0) {
      throw ServiceError.conflict(
        `This student still has ${enrollments} enrolment${enrollments === 1 ? "" : "s"}. Their learning history cannot be changed away from the student role.`,
      );
    }
  }

  if (target.role === Role.ADMIN) {
    const affected = await adminRepository.demoteAdminIfNotLast(target.id, newRole);
    if (affected === 0) {
      const stillAdmin = await adminRepository.getCurrentRole(target.id);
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
    );
    if (result.count === 0) {
      throw ServiceError.conflict(
        "This user's role was changed by someone else. Please refresh and try again.",
      );
    }
  }

  await adminRepository.revokeSessionsFor(target.id);

  const updated = await adminRepository.findUserById(target.id);
  if (!updated) throw ServiceError.notFound("User not found.");
  return toUserSummary(updated);
}
