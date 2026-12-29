import { courseRepository } from "@/server/repositories/course-repository";
import { resolveCourseForWrite } from "@/server/services/course-service";
import {
  requireWriteActor,
  isAdmin,
  canViewCourse,
} from "@/server/auth/course-authorization";
import {
  processUploadedCoverImage,
  type ProcessedCoverImage,
} from "@/server/media/image-processing";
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
 *
 * The database write is conditioned on `coverKey` still matching the
 * value read moments earlier (`updateCoverIfCurrentKeyMatches`), not
 * just scoped by course id/ownership - two concurrent replacements of
 * the SAME course both read the same starting key before either writes,
 * and an unconditional update would let the second silently overwrite
 * the first's result while orphaning the first's own new file forever
 * (neither request's cleanup step ever targets it). The conditional
 * update makes the LOSING request's write affect 0 rows instead, so it
 * cleans up its own just-written file immediately and reports a
 * conflict, rather than leaving an orphan with no cleanup path. The
 * cleanup-on-failure below also runs for a THROWN exception during the
 * database write (not only a confirmed zero-row result) - a dropped
 * connection or any other unexpected error must not leave the new file
 * referenced by nothing.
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

  let result: { count: number };
  try {
    result = await courseRepository.updateCoverIfCurrentKeyMatches(
      course.id,
      scopeInstructorId,
      course.coverKey,
      {
        coverKey: newKey,
        coverWidth: processed.width,
        coverHeight: processed.height,
      },
    );
  } catch (error) {
    // A thrown exception (not just a confirmed 0-row result) must not
    // leave the just-written file referenced by nothing.
    await deleteCoverFile(newKey);
    throw error;
  }

  if (result.count === 0) {
    // Either the course was deleted/reassigned, or a concurrent
    // replacement already changed its cover, between the authorization
    // check and this write - this request's own new file was never
    // referenced by any row, so it is cleaned up here rather than left
    // orphaned.
    await deleteCoverFile(newKey);
    throw ServiceError.conflict(
      "This course's cover was changed by someone else. Please refresh and try again.",
    );
  }

  // Only now, after the new reference has actually been persisted, is
  // the previous file (if any) safe to remove - never before.
  await deleteCoverFile(course.coverKey);

  return { cover: { key: newKey, width: processed.width, height: processed.height } };
}

/**
 * Attaches an already-processed cover image to a course the caller just
 * created in the same request (`createCourseAction`). Deliberately
 * separate from `uploadCourseCover`: the image is validated and decoded
 * BEFORE the course row ever exists (the create-course form's own
 * server action calls `processUploadedCoverImage` first and only
 * proceeds to `createCourse` if that succeeds), so an invalid image
 * never creates a course at all - this function only ever receives an
 * already-valid `ProcessedCoverImage` and is purely about writing the
 * file and persisting the reference. Scoped by `instructorId` for the
 * same defence-in-depth every other ownership-scoped write in this
 * codebase uses, even though the caller just created this exact row.
 * Never throws on failure - the course itself already exists and must
 * not be reported as uncreated over an unrelated disk/DB problem;
 * returns `null` so the caller can tell the instructor their course was
 * created but the cover needs to be added again from the editor.
 */
export async function attachProcessedCoverToNewCourse(
  courseId: string,
  instructorId: string,
  processed: ProcessedCoverImage,
): Promise<CourseCoverDTO | null> {
  let newKey: string;
  try {
    newKey = await writeCoverFile(processed.buffer);
  } catch {
    return null;
  }

  try {
    const result = await courseRepository.updateCoverIfCurrentKeyMatches(
      courseId,
      instructorId,
      null, // a just-created course has no prior cover - defence-in-depth, not a race this specific path can hit.
      {
        coverKey: newKey,
        coverWidth: processed.width,
        coverHeight: processed.height,
      },
    );
    if (result.count === 0) {
      await deleteCoverFile(newKey);
      return null;
    }
  } catch {
    await deleteCoverFile(newKey);
    return null;
  }

  return { key: newKey, width: processed.width, height: processed.height };
}

/**
 * Removes a course's cover, restoring the branded placeholder. A no-op
 * (not an error) when the course already has no cover. Conditioned on
 * `coverKey` still matching the value just read, the same guard
 * `uploadCourseCover` uses - without it, a removal racing a concurrent
 * replacement could null out a cover a different request just finished
 * setting, permanently orphaning that brand-new file with no code path
 * left that would ever clean it up.
 */
export async function removeCourseCover(
  actor: SafeUser | null,
  slug: string,
): Promise<void> {
  const writer = requireWriteActor(actor);
  const course = await resolveCourseForWrite(slug, writer);
  const scopeInstructorId = isAdmin(writer) ? null : writer.id;

  if (!course.coverKey) return;

  const result = await courseRepository.updateCoverIfCurrentKeyMatches(
    course.id,
    scopeInstructorId,
    course.coverKey,
    {
      coverKey: null,
      coverWidth: null,
      coverHeight: null,
    },
  );
  if (result.count === 0) {
    throw ServiceError.conflict(
      "This course's cover was changed by someone else. Please refresh and try again.",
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
): Promise<{ key: string }> {
  if (!isValidCoverKey(key)) throw ServiceError.notFound("Image not found.");

  const course = await courseRepository.findBySlugForCover(slug);
  if (!course || !course.coverKey || course.coverKey !== key) {
    throw ServiceError.notFound("Image not found.");
  }
  if (!canViewCourse(actor, course)) {
    throw ServiceError.notFound("Image not found.");
  }

  return { key: course.coverKey };
}
