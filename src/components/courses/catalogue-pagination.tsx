import Link from "next/link";
import {
  buildCourseDiscoverySearchParams,
  type CourseDiscoveryQuery,
} from "@/lib/course-filters";
import type { CoursePagination } from "@/lib/course-filters";
import { cn } from "@/lib/cn";

/**
 * Plain server-rendered links, not a client component - every page
 * link already carries the full current discovery state (search,
 * category, level, sort) via `buildCourseDiscoverySearchParams`, so
 * pagination works identically with JavaScript disabled, preserves
 * every active filter, and needs no debounce/race-condition handling
 * `CatalogueControls` requires for free-text input.
 *
 * Shows a bounded window of page numbers (current ± 2) plus the first
 * and last page with an ellipsis, rather than one control per page -
 * proportionate for this catalogue's realistic size, and avoids ever
 * rendering an unbounded number of page links.
 */
export function CataloguePagination({
  pagination,
  query,
}: {
  pagination: CoursePagination;
  query: CourseDiscoveryQuery;
}) {
  if (pagination.totalPages <= 1) return null;

  function hrefForPage(page: number): string {
    const params = buildCourseDiscoverySearchParams({ ...query, page });
    const qs = params.toString();
    return qs ? `/?${qs}` : "/";
  }

  const pages = visiblePageNumbers(pagination.page, pagination.totalPages);

  return (
    <nav
      aria-label="Catalogue pages"
      className="mt-10 flex items-center justify-center gap-2"
    >
      <PageLink
        href={hrefForPage(pagination.page - 1)}
        disabled={!pagination.hasPreviousPage}
        label="Previous page"
      >
        ← Previous
      </PageLink>

      <ol className="flex items-center gap-1">
        {pages.map((page, index) =>
          page === "ellipsis" ? (
            <li
              key={`ellipsis-${index}`}
              className="px-2 text-ink-muted"
              aria-hidden="true"
            >
              …
            </li>
          ) : (
            <li key={page}>
              <Link
                href={hrefForPage(page)}
                aria-current={page === pagination.page ? "page" : undefined}
                scroll={false}
                className={cn(
                  "flex h-9 w-9 items-center justify-center rounded-lg text-sm font-medium transition-colors focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-forest",
                  page === pagination.page
                    ? "bg-forest text-canvas-raised"
                    : "text-ink hover:bg-canvas-raised",
                )}
              >
                {page}
              </Link>
            </li>
          ),
        )}
      </ol>

      <PageLink
        href={hrefForPage(pagination.page + 1)}
        disabled={!pagination.hasNextPage}
        label="Next page"
      >
        Next →
      </PageLink>
    </nav>
  );
}

function PageLink({
  href,
  disabled,
  label,
  children,
}: {
  href: string;
  disabled: boolean;
  label: string;
  children: React.ReactNode;
}) {
  if (disabled) {
    return (
      <span
        aria-disabled="true"
        aria-label={label}
        className="cursor-not-allowed rounded-lg px-3 py-2 text-sm font-medium text-ink-muted/50"
      >
        {children}
      </span>
    );
  }
  return (
    <Link
      href={href}
      scroll={false}
      aria-label={label}
      className="rounded-lg px-3 py-2 text-sm font-medium text-ink transition-colors hover:bg-canvas-raised focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-forest"
    >
      {children}
    </Link>
  );
}

function visiblePageNumbers(current: number, total: number): (number | "ellipsis")[] {
  const windowRadius = 2;
  const pages = new Set<number>([1, total]);
  for (let p = current - windowRadius; p <= current + windowRadius; p++) {
    if (p >= 1 && p <= total) pages.add(p);
  }
  const sorted = [...pages].sort((a, b) => a - b);

  const result: (number | "ellipsis")[] = [];
  for (let i = 0; i < sorted.length; i++) {
    if (i > 0 && sorted[i] - sorted[i - 1] > 1) result.push("ellipsis");
    result.push(sorted[i]);
  }
  return result;
}
