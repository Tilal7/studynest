import { randomUUID } from "node:crypto";
import { Prisma, PublicationStatus } from "@prisma/client";
import {
  courseRepository,
  type CourseRowWithOwner,
} from "@/server/repositories/course-repository";
import { slugify, candidateSlug } from "@/lib/courses/slug";
import type {
  CreateCourseInput,
  UpdateCourseInput,
  PublicationAction,
} from "@/lib/courses/schemas";
import {
  assertCanView,
  assertCanManageCourse,
  requireWriteActor,
  requireInstructorActor,
  isAdmin,
} from "@/server/auth/course-authorization";
import { ServiceError } from "@/lib/api/service-error";
import { deleteCoverFile } from "@/server/media/cover-storage";
import type { SafeUser } from "@/types/user";
import type {
  CourseFilters,
  CourseSummary,
  CourseDetailDTO,
  CourseCoverDTO,
} from "@/types/course";
import {
  PAGE_SIZE,
  buildPagination,
  type CourseDiscoveryQuery,
  type CoursePagination,
} from "@/lib/course-filters";

/** Builds the public cover DTO, or `null` for a course with no cover set - a single place every projection (here and in sibling services like enrollment-service.ts) shares, so "what a cover looks like to the outside world" can't drift between the catalogue, the instructor view, the student dashboard, and the admin view. */
export function toCoverDTO(row: {
  coverKey: string | null;
  coverWidth: number | null;
  coverHeight: number | null;
}): CourseCoverDTO | null {
  if (!row.coverKey || row.coverWidth === null || row.coverHeight === null) return null;
  return { key: row.coverKey, width: row.coverWidth, height: row.coverHeight };
}

/**
 * Business-facing course operations. Components and route handlers call
 * only this module — never the repository directly — so there is a single
 * place that decides what "a course" looks like to the outside world, and
 * a single place every write is authorized.
 */
export async function getPublishedCourses(
  filters: CourseFilters = {},
): Promise<CourseSummary[]> {
  const courses = await courseRepository.findPublished(filters);

  return courses.map((course) => ({
    id: course.id,
    title: course.title,
    slug: course.slug,
    description: course.description,
    category: course.category,
    level: course.level,
    priceCents: course.priceCents,
    instructorName: course.instructor.name,
    lessonCount: course._count.lessons,
    createdAt: course.createdAt.toISOString(),
    cover: toCoverDTO(course),
  }));
}

/**
 * The Day 5 catalogue discovery entry point - the ONLY function the
 * public homepage and `GET /api/courses` call to read the catalogue.
 * Reusing this one function (rather than each surface building its own
 * query) is what guarantees a filtered API URL and the equivalent
 * catalogue page view can never disagree about which courses match.
 *
 * `query.page` is trusted to already be a valid, bounded positive
 * integer (both the API's strict parser and the browser's lenient
 * normaliser guarantee this before calling here) - this function does
 * not re-validate it, only clamps an otherwise-valid page past the end
 * of the actual result set down to the last real page, so "page 50 of
 * a 3-page result" still returns real data instead of an empty page a
 * user has to notice and correct themselves.
 */
export async function searchPublishedCourses(
  query: CourseDiscoveryQuery,
): Promise<{ courses: CourseSummary[]; pagination: CoursePagination }> {
  const filters = { search: query.search, category: query.category, level: query.level };

  const first = await courseRepository.searchPublished(
    filters,
    query.sort,
    query.page,
    PAGE_SIZE,
  );
  const totalPages = first.totalCount === 0 ? 0 : Math.ceil(first.totalCount / PAGE_SIZE);

  const { rows, totalCount } =
    totalPages > 0 && query.page > totalPages
      ? await courseRepository.searchPublished(filters, query.sort, totalPages, PAGE_SIZE)
      : first;
  const effectivePage = totalPages > 0 ? Math.min(query.page, totalPages) : query.page;

  return {
    courses: rows.map((row) => ({
      id: row.id,
      title: row.title,
      slug: row.slug,
      description: row.description,
      category: row.category,
      level: row.level,
      priceCents: row.priceCents,
      instructorName: row.instructorName,
      lessonCount: row.lessonCount,
      createdAt: row.createdAt.toISOString(),
      cover: toCoverDTO(row),
    })),
    pagination: buildPagination(effectivePage, PAGE_SIZE, totalCount),
  };
}

export type InstructorCourseSummary = {
  id: string;
  title: string;
  slug: string;
  category: CourseSummary["category"];
  level: CourseSummary["level"];
  priceCents: number;
  status: PublicationStatus;
  publishedAt: string | null;
  lessonCount: number;
  enrollmentCount: number;
  createdAt: string;
  updatedAt: string;
  cover: CourseCoverDTO | null;
};

/** Only ever returns courses owned by `instructorId` - must be sourced from the verified session, never a route param or form field. */
export async function getCoursesForInstructor(
  instructorId: string,
): Promise<InstructorCourseSummary[]> {
  const courses = await courseRepository.findByInstructor(instructorId);
  return courses.map(toInstructorSummary);
}

export type AdminCourseSummary = InstructorCourseSummary & {
  instructorId: string;
  instructorName: string;
  statusChangedAt: string | null;
  statusChangedByName: string | null;
};

/** Every course on the platform, including drafts - administrative listing only. */
export async function getCoursesForAdmin(): Promise<AdminCourseSummary[]> {
  const courses = await courseRepository.findAll();
  return courses.map((course) => ({
    ...toInstructorSummary(course),
    instructorId: course.instructor.id,
    instructorName: course.instructor.name,
    statusChangedAt: course.statusChangedAt ? course.statusChangedAt.toISOString() : null,
    statusChangedByName: course.statusChangedBy?.name ?? null,
  }));
}

function toInstructorSummary(course: {
  id: string;
  title: string;
  slug: string;
  category: CourseSummary["category"];
  level: CourseSummary["level"];
  priceCents: number;
  status: PublicationStatus;
  publishedAt: Date | null;
  createdAt: Date;
  updatedAt: Date;
  coverKey: string | null;
  coverWidth: number | null;
  coverHeight: number | null;
  _count: { lessons: number; enrollments: number };
}): InstructorCourseSummary {
  return {
    id: course.id,
    title: course.title,
    slug: course.slug,
    category: course.category,
    level: course.level,
    priceCents: course.priceCents,
    status: course.status,
    publishedAt: course.publishedAt ? course.publishedAt.toISOString() : null,
    lessonCount: course._count.lessons,
    enrollmentCount: course._count.enrollments,
    createdAt: course.createdAt.toISOString(),
    updatedAt: course.updatedAt.toISOString(),
    cover: toCoverDTO(course),
  };
}

function toCourseDetailDTO(row: CourseRowWithOwner): CourseDetailDTO {
  return {
    id: row.id,
    title: row.title,
    slug: row.slug,
    description: row.description,
    category: row.category,
    level: row.level,
    priceCents: row.priceCents,
    instructorId: row.instructorId,
    instructorName: row.instructor.name,
    lessonCount: row._count.lessons,
    status: row.status,
    publishedAt: row.publishedAt ? row.publishedAt.toISOString() : null,
    createdAt: row.createdAt.toISOString(),
    updatedAt: row.updatedAt.toISOString(),
    cover: toCoverDTO(row),
    statusChangedAt: row.statusChangedAt ? row.statusChangedAt.toISOString() : null,
    statusChangedByName: row.statusChangedBy?.name ?? null,
  };
}

/**
 * The better-sqlite3 driver adapter reports which field collided at
 * `error.meta.driverAdapterError.cause.constraint.fields`, not the
 * `error.meta.target` array the Postgres/library engines use - checked
 * empirically, since relying on an assumed shape silently disabled the
 * slug-retry loop below and turned a normal collision into a raw 500.
 * Falls back to the `target`-array shape too, and finally to "any P2002
 * on Course" as a last resort, since `slug` is Course's only unique
 * constraint.
 */
function isUniqueSlugConflict(error: unknown): boolean {
  if (
    !(error instanceof Prisma.PrismaClientKnownRequestError) ||
    error.code !== "P2002"
  ) {
    return false;
  }

  const meta = error.meta as
    | {
        target?: unknown;
        driverAdapterError?: { cause?: { constraint?: { fields?: unknown } } };
      }
    | undefined;

  const target = meta?.target;
  if (Array.isArray(target) && target.includes("slug")) return true;

  const adapterFields = meta?.driverAdapterError?.cause?.constraint?.fields;
  if (Array.isArray(adapterFields) && adapterFields.includes("slug")) return true;

  // Course has exactly one unique constraint (`slug`), so any P2002 on
  // a Course create whose shape we don't recognise is still, in
  // practice, a slug collision.
  return meta !== undefined;
}

const MAX_SLUG_ATTEMPTS = 25;

/**
 * Looks up a course by slug and applies the view-visibility policy
 * (`assertCanView`). Used by both the public detail page/API and
 * owner/admin preview - the only difference is what `actor` is.
 */
export async function getCourseForActor(
  slug: string,
  actor: SafeUser | null,
): Promise<CourseDetailDTO> {
  const course = await courseRepository.findBySlugWithOwner(slug);
  if (!course) throw ServiceError.courseNotFound();
  assertCanView(actor, course);
  return toCourseDetailDTO(course);
}

/** Resolves a course for a write and applies the ownership policy. Exported for lesson-service, which authorizes the parent course the same way before touching a lesson. */
export async function resolveCourseForWrite(
  slug: string,
  actor: SafeUser,
): Promise<CourseRowWithOwner> {
  const course = await courseRepository.findBySlugWithOwner(slug);
  if (!course) throw ServiceError.courseNotFound();
  assertCanManageCourse(actor, course);
  return course;
}

/**
 * For the course-editor page itself (not just its mutations): applies
 * the same write/manage policy a PATCH or DELETE would, so a non-owning
 * instructor can never even load the edit screen for someone else's
 * course - the page's own "can I see this at all" check is the ownership
 * policy, not the (looser) public-view one.
 */
export async function getCourseForManagement(
  actor: SafeUser | null,
  slug: string,
): Promise<CourseDetailDTO> {
  const writer = requireWriteActor(actor);
  const course = await resolveCourseForWrite(slug, writer);
  return toCourseDetailDTO(course);
}

/** Creates a new DRAFT course owned by `actor`. Only INSTRUCTOR may create - see `requireInstructorActor`. */
export async function createCourse(
  actor: SafeUser | null,
  input: CreateCourseInput,
): Promise<CourseDetailDTO> {
  const instructor = requireInstructorActor(actor);
  const base = slugify(input.title) || `course-${randomUUID().slice(0, 8)}`;

  for (let attempt = 0; attempt < MAX_SLUG_ATTEMPTS; attempt++) {
    const slug = candidateSlug(base, attempt);
    try {
      const created = await courseRepository.create({
        title: input.title,
        slug,
        description: input.description,
        category: input.category,
        level: input.level,
        priceCents: input.priceCents,
        instructorId: instructor.id,
      });
      return toCourseDetailDTO(created);
    } catch (error) {
      if (isUniqueSlugConflict(error) && attempt < MAX_SLUG_ATTEMPTS - 1) continue;
      if (isUniqueSlugConflict(error)) {
        throw ServiceError.conflict(
          "Could not generate a unique course URL from this title. Please try a different title.",
        );
      }
      throw error;
    }
  }
  throw ServiceError.conflict(
    "Could not generate a unique course URL from this title. Please try a different title.",
  );
}

/** Updates permitted fields on an owned (or, for admins, any) course. Omitted fields are left unchanged; the slug and publication state are never touched here. */
export async function updateCourse(
  actor: SafeUser | null,
  slug: string,
  input: UpdateCourseInput,
): Promise<CourseDetailDTO> {
  const writer = requireWriteActor(actor);
  const course = await resolveCourseForWrite(slug, writer);
  const scopeInstructorId = isAdmin(writer) ? null : writer.id;

  const result = await courseRepository.updateOwnedByInstructor(
    course.id,
    scopeInstructorId,
    {
      ...input,
    },
  );
  if (result.count === 0) {
    throw ServiceError.conflict(
      "This course was modified or removed by someone else. Please refresh and try again.",
    );
  }

  const updated = await courseRepository.findBySlugWithOwner(slug);
  if (!updated) throw ServiceError.courseNotFound();
  return toCourseDetailDTO(updated);
}

/**
 * Publishes or unpublishes an owned (or, for admins, any) course.
 * Publishing sets `publishedAt` to now (re-publishing refreshes it);
 * unpublishing clears it, since `publishedAt` documents the most recent
 * publish time, not a full history. Both transitions are idempotent in
 * effect (repeating one is a no-op on `status` but still a fresh
 * `publishedAt` for PUBLISH) and predictable regardless of starting state.
 *
 * Also records `statusChangedAt`/`statusChangedById` from the verified
 * `writer` - never from client input - so both the instructor dashboard
 * and the admin course table attribute a publication change to the
 * actual authenticated actor who made it. This is a single
 * last-change marker, not a full audit trail (docs/DATABASE.md).
 */
export async function setCoursePublication(
  actor: SafeUser | null,
  slug: string,
  action: PublicationAction,
): Promise<CourseDetailDTO> {
  const writer = requireWriteActor(actor);
  const course = await resolveCourseForWrite(slug, writer);
  const scopeInstructorId = isAdmin(writer) ? null : writer.id;

  const nextStatus =
    action === "PUBLISH" ? PublicationStatus.PUBLISHED : PublicationStatus.DRAFT;
  const publishedAt = action === "PUBLISH" ? new Date() : null;

  const result = await courseRepository.updateOwnedByInstructor(
    course.id,
    scopeInstructorId,
    {
      status: nextStatus,
      publishedAt,
      statusChangedAt: new Date(),
      statusChangedById: writer.id,
    },
  );
  if (result.count === 0) {
    throw ServiceError.conflict(
      "This course was modified or removed by someone else. Please refresh and try again.",
    );
  }

  const updated = await courseRepository.findBySlugWithOwner(slug);
  if (!updated) throw ServiceError.courseNotFound();
  return toCourseDetailDTO(updated);
}

/**
 * Deletes an owned (or, for admins, any) course. Cascades to its
 * lessons and student enrolments at the database level (existing Day 1
 * relational rule, unchanged) - callers must disclose this to the user
 * before confirming (see `docs/API.md` "Course deletion").
 *
 * The cover file (if any) is only ever removed AFTER the database
 * deletion has actually succeeded, and on a best-effort basis
 * (`deleteCoverFile` never throws) - a cleanup failure here must never
 * make a course deletion that already committed look like it failed or
 * rolled back. See docs/UPLOADS.md "File replacement, removal and
 * database consistency."
 */
export async function deleteCourse(actor: SafeUser | null, slug: string): Promise<void> {
  const writer = requireWriteActor(actor);
  const course = await resolveCourseForWrite(slug, writer);
  const scopeInstructorId = isAdmin(writer) ? null : writer.id;

  const result = await courseRepository.deleteOwnedByInstructor(
    course.id,
    scopeInstructorId,
  );
  if (result.count === 0) {
    throw ServiceError.conflict(
      "This course was already modified or removed by someone else.",
    );
  }

  await deleteCoverFile(course.coverKey);
}
