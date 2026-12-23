import { Role, PublicationStatus } from "@prisma/client";
import type { SafeUser } from "@/types/user";
import { ServiceError } from "@/lib/api/service-error";

type CourseOwnershipShape = { instructorId: string; status: PublicationStatus };

/**
 * Central, server-only course authorization policy. Every course and
 * lesson service funnels through this module - never a page guard, never
 * `proxy.ts`, never client state (docs/AUTH.md "Protected-route policy"
 * extended to Day 3 resources). See docs/API.md "Role and ownership
 * policy" for the authoritative table this implements.
 */

export function canViewCourse(
  actor: SafeUser | null,
  course: CourseOwnershipShape,
): boolean {
  if (course.status === PublicationStatus.PUBLISHED) return true;
  if (!actor) return false;
  if (actor.role === Role.ADMIN) return true;
  return actor.role === Role.INSTRUCTOR && course.instructorId === actor.id;
}

/** Throws a concealing 404 (never 403) when a draft isn't visible to this actor - draft existence must never be distinguishable from nonexistence. */
export function assertCanView(
  actor: SafeUser | null,
  course: CourseOwnershipShape,
): void {
  if (!canViewCourse(actor, course)) {
    throw ServiceError.courseNotFound();
  }
}

/**
 * Throws 401/403 before any resource is even looked up - a student or
 * guest attempting a write never causes a database read, let alone one
 * that could leak timing or existence information about the target.
 */
export function requireWriteActor(actor: SafeUser | null): SafeUser {
  if (!actor) throw ServiceError.unauthenticated();
  if (actor.role === Role.STUDENT) {
    throw ServiceError.forbidden("Students cannot manage courses or lessons.");
  }
  return actor;
}

/**
 * Authorizes a write against an already-resolved course.
 *
 * - Admin: always allowed.
 * - Owning instructor: always allowed.
 * - Non-owning instructor + the course is a DRAFT: 404, not 403 - this
 *   is the refined rule from the Day 3 advisor review. A plain 403 here
 *   would let one instructor fingerprint which slugs are *other*
 *   instructors' unpublished drafts, by distinguishing "403 (exists,
 *   not mine)" from "404 (doesn't exist)". Treating it identically to
 *   nonexistence closes that.
 * - Non-owning instructor + the course is PUBLISHED: 403 - its existence
 *   is already public knowledge (it's on the public catalogue), so there
 *   is nothing left to conceal; this is a plain ownership denial.
 */
export function assertCanManageCourse(
  actor: SafeUser,
  course: CourseOwnershipShape,
): void {
  if (actor.role === Role.ADMIN) return;
  if (course.instructorId === actor.id) return;
  if (course.status === PublicationStatus.DRAFT) {
    throw ServiceError.courseNotFound();
  }
  throw ServiceError.forbidden("You can only manage your own courses.");
}

/** True when the actor's role bypasses per-resource ownership scoping entirely. */
export function isAdmin(actor: SafeUser): boolean {
  return actor.role === Role.ADMIN;
}

/**
 * Course *creation* requires the INSTRUCTOR role specifically - not
 * ADMIN. Admin-authored courses would need an explicit, validated
 * instructor-assignment flow; that's a separate feature this project
 * doesn't build (see docs/API.md "Administrator course creation" for
 * the documented, intentional scope boundary). Administrators manage
 * existing instructor-authored courses instead.
 */
export function requireInstructorActor(actor: SafeUser | null): SafeUser {
  if (!actor) throw ServiceError.unauthenticated();
  if (actor.role !== Role.INSTRUCTOR) {
    throw ServiceError.forbidden("Only instructors can create courses.");
  }
  return actor;
}
