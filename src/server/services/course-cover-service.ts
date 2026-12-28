import { courseRepository } from "@/server/repositories/course-repository";
import { resolveCourseForWrite } from "@/server/services/course-service";
import {
  requireWriteActor,
  isAdmin,
  canViewCourse,
} from "@/server/auth/course-authorization";
import { processUploadedCoverImage } from "@/server/media/image-processing";
import {
  writeCoverFile,
  deleteCoverFile,
  isValidCoverKey,
} from "@/server/media/cover-storage";
import { ServiceError } from "@/lib/api/service-error";
import type { SafeUser } from "@/types/user";
import type { CourseCoverDTO } from "@/types/course";

/**
 * Upload/replace a course's cover image. Ownership is checked (via the
 * same `resolveCourseForWrite` every other course write uses) BEFORE any
 * image decoding happens, so a student or a non-owning instructor's
 * upload attempt never triggers expensive processing or touches disk at
 * all. The actual sequence - process, write the NEW file, persist the
 * database reference, then clean up the OLD file only after that
 * persistence succeeds - is deliberate: a failure at any earlier step
 * leaves the previous valid cover completely untouched, and the new
 * file is only ever orphaned (then cleaned up), never referenced by the
 * database without actually existing on disk. See docs/UPLOADS.md "File
 * replacement, removal and database consistency."
 */
export async function uploadCourseCover(
  actor: SafeUser | null,
  slug: string,
  fileBuffer: Buffer,
): Promise<{ cover: CourseCoverDTO }> {
  const writer = requireWriteActor(actor);
  const course = await resolveCourseForWrite(slug, writer);
  const scopeInstructorId = isAdmin(writer) ? null : writer.id;

  const processed = await processUploadedCoverImage(fileBuffer);
  const newKey = await writeCoverFile(processed.buffer);

  const result = await courseRepository.updateOwnedByInstructor(
    course.id,
    scopeInstructorId,
    {
      coverKey: newKey,
      coverWidth: processed.width,
      coverHeight: processed.height,
    },
  );

  if (result.count === 0) {
    // The course was deleted or reassigned between the authorization
    // check and this write - the new file was never referenced by any
    // row, so it must be cleaned up here rather than left orphaned.
    await deleteCoverFile(newKey);
    throw ServiceError.conflict(
      "This course was modified or removed by someone else. Please refresh and try again.",
    );
  }

  // Only now, after the new reference has actually been persisted, is
  // the previous file (if any) safe to remove - never before.
  await deleteCoverFile(course.coverKey);

  return { cover: { key: newKey, width: processed.width, height: processed.height } };
}

/** Removes a course's cover, restoring the branded placeholder. A no-op (not an error) when the course already has no cover. */
export async function removeCourseCover(
  actor: SafeUser | null,
  slug: string,
): Promise<void> {
  const writer = requireWriteActor(actor);
  const course = await resolveCourseForWrite(slug, writer);
  const scopeInstructorId = isAdmin(writer) ? null : writer.id;

  if (!course.coverKey) return;

  const result = await courseRepository.updateOwnedByInstructor(
    course.id,
    scopeInstructorId,
    {
      coverKey: null,
      coverWidth: null,
      coverHeight: null,
    },
  );
  if (result.count === 0) {
    throw ServiceError.conflict(
      "This course was modified or removed by someone else. Please refresh and try again.",
    );
  }

  await deleteCoverFile(course.coverKey);
}

/**
 * Authorizes a cover-image read for the delivery route. Returns the
 * matched storage key on success; throws a concealing 404 (never a
 * distinguishing 403) for every failure case - wrong key, no cover set,
 * nonexistent course, or a draft the actor isn't allowed to see - so a
 * guessed or stale storage key can never be used to probe for the
 * existence of a draft course's cover. See docs/UPLOADS.md "Controlled
 * image delivery and draft confidentiality."
 */
export async function resolveCoverForDelivery(
  actor: SafeUser | null,
  slug: string,
  key: string,
): Promise<{ key: string; isPublic: boolean }> {
  if (!isValidCoverKey(key)) throw ServiceError.notFound("Image not found.");

  const course = await courseRepository.findBySlugForCover(slug);
  if (!course || !course.coverKey || course.coverKey !== key) {
    throw ServiceError.notFound("Image not found.");
  }
  if (!canViewCourse(actor, course)) {
    throw ServiceError.notFound("Image not found.");
  }

  return { key: course.coverKey, isPublic: course.status === "PUBLISHED" };
}
