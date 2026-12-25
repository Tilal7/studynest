import { Prisma } from "@prisma/client";

/**
 * True when `error` is a Prisma P2002 unique-constraint violation on
 * (at least one of) the given field names.
 *
 * The better-sqlite3 driver adapter reports the colliding field(s) at
 * `error.meta.driverAdapterError.cause.constraint.fields`, not the
 * `error.meta.target` array the Postgres/library engines use - this was
 * the root cause of the Day 3 slug-retry bug (checking only the
 * `target`-array shape silently disabled the retry loop and surfaced a
 * raw 500 instead). Checks both shapes. See
 * `isUniqueSlugConflict` in `course-service.ts` for the original,
 * single-constraint-model version of this check; this is the shared
 * version for models with more than one unique constraint, where
 * "any P2002 on this model" is not a safe fallback.
 */
export function isUniqueConstraintConflict(error: unknown, fields: string[]): boolean {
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
  if (Array.isArray(target) && fields.some((field) => target.includes(field))) {
    return true;
  }

  const adapterFields = meta?.driverAdapterError?.cause?.constraint?.fields;
  if (
    Array.isArray(adapterFields) &&
    fields.some((field) => adapterFields.includes(field))
  ) {
    return true;
  }

  return false;
}
