/**
 * Deterministic, ASCII-only slug derived from a course title: lower-case,
 * diacritics stripped, anything outside [a-z0-9] collapsed to a single
 * "-", leading/trailing separators trimmed. Titles that are entirely
 * non-Latin script (or otherwise produce nothing usable) fall back to a
 * caller-supplied random suffix rather than an empty slug.
 *
 * Slugs are deliberately stable once assigned (see docs/DATABASE.md
 * "Slug policy") - this function is only ever called at creation time,
 * never re-derived on every title edit, so bookmarks and enrolment links
 * never silently break.
 */
const COMBINING_DIACRITICS = /[̀-ͯ]/g;

export function slugify(title: string): string {
  return title
    .normalize("NFKD")
    .replace(COMBINING_DIACRITICS, "")
    .toLowerCase()
    .trim()
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-+|-+$/g, "");
}

/**
 * The Nth candidate slug for a base string: the base itself, then
 * `base-2`, `base-3`, ... Used to resolve collisions - including
 * concurrent creation races - against the database's unique constraint,
 * which remains the final authority (see `course-service.ts`).
 */
export function candidateSlug(base: string, attempt: number): string {
  return attempt === 0 ? base : `${base}-${attempt + 1}`;
}
