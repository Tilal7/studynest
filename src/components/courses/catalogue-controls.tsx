"use client";

import { useEffect, useRef, useState, useTransition } from "react";
import { usePathname, useRouter, useSearchParams } from "next/navigation";
import {
  SORT_VALUES,
  buildCourseDiscoverySearchParams,
  normalizeBrowserCourseDiscoveryQuery,
  type CourseDiscoveryQuery,
  type CourseSort,
} from "@/lib/course-filters";
import {
  categoryMeta,
  categoryOptions,
  levelLabel,
  levelOptions,
} from "@/lib/category-meta";
import { cn } from "@/lib/cn";

const SEARCH_DEBOUNCE_MS = 350;

const sortLabel: Record<CourseSort, string> = {
  newest: "Newest",
  "price-asc": "Price: Low to High",
  "price-desc": "Price: High to Low",
  "title-asc": "Title: A–Z",
};

/**
 * Owns every interactive discovery control (search, category, level,
 * sort, active-filter chips, reset) in one client component, so there
 * is exactly one place that knows how to turn "the current URL plus one
 * change" into "the next URL" - `navigate()` below. Deliberate race-
 * condition handling (see docs/API.md "Debounced search"):
 *
 *   - The debounced search commit reads `window.location.search` at the
 *     moment it actually FIRES, not whatever was captured when the
 *     timer was scheduled - so a category/level/sort change (or a
 *     browser Back/Forward) that happens while a search is still
 *     debouncing is never silently overwritten by the stale commit.
 *   - Every immediate action (category/level/sort change, Clear
 *     search, Reset all) first cancels any pending debounce timer and
 *     commits synchronously itself - there is never a "race" between
 *     an immediate action and a delayed one, because the immediate
 *     action always wins by construction.
 *   - A `useEffect` watching the URL's own `search` param resyncs the
 *     visible input and cancels any pending timer the instant the URL
 *     changes from anywhere else (Back/Forward, Reset, a pasted link) -
 *     a pending keystroke-driven commit can never clobber that
 *     navigation afterwards.
 */
export function CatalogueControls() {
  const router = useRouter();
  const pathname = usePathname();
  const searchParams = useSearchParams();
  const [isPending, startTransition] = useTransition();

  const effective = normalizeBrowserCourseDiscoveryQuery(searchParams);
  const [draft, setDraft] = useState(effective.search ?? "");
  const debounceRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const lastCommittedRef = useRef(effective.search ?? "");

  useEffect(() => {
    const urlSearch = effective.search ?? "";
    if (urlSearch !== lastCommittedRef.current) {
      if (debounceRef.current) clearTimeout(debounceRef.current);
      setDraft(urlSearch);
      lastCommittedRef.current = urlSearch;
    }
    // Only the URL's own search value should resync the draft/timer -
    // not every render of this effective query object.
  }, [effective.search]);

  useEffect(() => {
    return () => {
      if (debounceRef.current) clearTimeout(debounceRef.current);
    };
  }, []);

  function navigate(patch: Partial<CourseDiscoveryQuery>) {
    const liveParams = new URLSearchParams(window.location.search);
    const current = normalizeBrowserCourseDiscoveryQuery(liveParams);
    const next: CourseDiscoveryQuery = {
      ...current,
      ...patch,
      // Any discovery-criteria change resets pagination to page 1 -
      // callers that explicitly want to change the page pass `page`
      // in `patch` themselves (the pagination links do this directly,
      // bypassing this component entirely).
      page: patch.page ?? 1,
    };
    const qs = buildCourseDiscoverySearchParams(next).toString();
    startTransition(() => {
      router.push(qs ? `${pathname}?${qs}` : pathname, { scroll: false });
    });
  }

  function commitSearch(value: string) {
    const trimmed = value.trim();
    lastCommittedRef.current = trimmed;
    navigate({ search: trimmed || undefined });
  }

  function handleSearchChange(value: string) {
    setDraft(value);
    if (debounceRef.current) clearTimeout(debounceRef.current);
    debounceRef.current = setTimeout(() => commitSearch(value), SEARCH_DEBOUNCE_MS);
  }

  function handleSearchKeyDown(event: React.KeyboardEvent<HTMLInputElement>) {
    if (event.key === "Enter") {
      event.preventDefault();
      if (debounceRef.current) clearTimeout(debounceRef.current);
      commitSearch(draft);
    }
  }

  function handleClearSearch() {
    if (debounceRef.current) clearTimeout(debounceRef.current);
    setDraft("");
    lastCommittedRef.current = "";
    navigate({ search: undefined });
  }

  /** Immediate (non-debounced) change - cancels any pending search commit and folds the current draft in, so nothing the user already typed is lost. */
  function commitImmediate(patch: Partial<CourseDiscoveryQuery>) {
    if (debounceRef.current) {
      clearTimeout(debounceRef.current);
      debounceRef.current = null;
    }
    const trimmed = draft.trim();
    lastCommittedRef.current = trimmed;
    navigate({ search: trimmed || undefined, ...patch });
  }

  function handleResetAll() {
    if (debounceRef.current) {
      clearTimeout(debounceRef.current);
      debounceRef.current = null;
    }
    setDraft("");
    lastCommittedRef.current = "";
    startTransition(() => router.push(pathname, { scroll: false }));
  }

  const hasActiveFilters = Boolean(
    effective.search || effective.category || effective.level,
  );

  return (
    <div className="flex flex-col gap-4">
      <div className="flex flex-col gap-3 sm:flex-row sm:items-end sm:gap-4">
        <div className="flex-1">
          <label
            htmlFor="course-search"
            className="mb-1.5 block text-sm font-medium text-ink"
          >
            Search courses
          </label>
          <div className="relative">
            <input
              id="course-search"
              type="search"
              value={draft}
              onChange={(event) => handleSearchChange(event.target.value)}
              onKeyDown={handleSearchKeyDown}
              placeholder="Search by title or description…"
              className="w-full rounded-lg border border-border bg-canvas-raised py-2.5 pl-4 pr-10 text-ink placeholder:text-ink-muted focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-forest"
            />
            {draft && (
              <button
                type="button"
                onClick={handleClearSearch}
                aria-label="Clear search"
                className="absolute inset-y-0 right-0 flex w-10 items-center justify-center text-ink-muted transition-colors hover:text-forest"
              >
                <svg
                  viewBox="0 0 24 24"
                  className="h-4 w-4"
                  fill="none"
                  aria-hidden="true"
                >
                  <path
                    d="M6 6L18 18M18 6L6 18"
                    stroke="currentColor"
                    strokeWidth="2"
                    strokeLinecap="round"
                  />
                </svg>
              </button>
            )}
          </div>
        </div>

        <div className="flex flex-wrap gap-3">
          <div>
            <label
              htmlFor="course-category"
              className="mb-1.5 block text-sm font-medium text-ink"
            >
              Category
            </label>
            <select
              id="course-category"
              value={effective.category ?? ""}
              onChange={(event) =>
                commitImmediate({
                  category: (event.target.value ||
                    undefined) as CourseDiscoveryQuery["category"],
                })
              }
              className="rounded-lg border border-border bg-canvas-raised py-2.5 pl-3 pr-8 text-sm text-ink focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-forest"
            >
              <option value="">All categories</option>
              {categoryOptions.map((option) => (
                <option key={option.value} value={option.value}>
                  {option.label}
                </option>
              ))}
            </select>
          </div>

          <div>
            <label
              htmlFor="course-level"
              className="mb-1.5 block text-sm font-medium text-ink"
            >
              Level
            </label>
            <select
              id="course-level"
              value={effective.level ?? ""}
              onChange={(event) =>
                commitImmediate({
                  level: (event.target.value ||
                    undefined) as CourseDiscoveryQuery["level"],
                })
              }
              className="rounded-lg border border-border bg-canvas-raised py-2.5 pl-3 pr-8 text-sm text-ink focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-forest"
            >
              <option value="">All levels</option>
              {levelOptions.map((option) => (
                <option key={option.value} value={option.value}>
                  {option.label}
                </option>
              ))}
            </select>
          </div>

          <div>
            <label
              htmlFor="course-sort"
              className="mb-1.5 block text-sm font-medium text-ink"
            >
              Sort by
            </label>
            <select
              id="course-sort"
              value={effective.sort}
              onChange={(event) =>
                commitImmediate({ sort: event.target.value as CourseSort })
              }
              className="rounded-lg border border-border bg-canvas-raised py-2.5 pl-3 pr-8 text-sm text-ink focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-forest"
            >
              {SORT_VALUES.map((value) => (
                <option key={value} value={value}>
                  {sortLabel[value]}
                </option>
              ))}
            </select>
          </div>
        </div>
      </div>

      <div
        className={cn(
          "flex min-h-8 flex-wrap items-center gap-2 text-sm",
          !hasActiveFilters && !isPending && "sr-only",
        )}
      >
        {isPending && (
          <span role="status" className="text-ink-muted">
            Updating results…
          </span>
        )}
        {effective.search && (
          <FilterChip label={`"${effective.search}"`} onRemove={handleClearSearch} />
        )}
        {effective.category && (
          <FilterChip
            label={categoryMeta[effective.category].label}
            onRemove={() => commitImmediate({ category: undefined })}
          />
        )}
        {effective.level && (
          <FilterChip
            label={levelLabel[effective.level]}
            onRemove={() => commitImmediate({ level: undefined })}
          />
        )}
        {hasActiveFilters && (
          <button
            type="button"
            onClick={handleResetAll}
            className="font-semibold text-forest underline-offset-2 hover:underline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-forest"
          >
            Reset all
          </button>
        )}
      </div>
    </div>
  );
}

function FilterChip({ label, onRemove }: { label: string; onRemove: () => void }) {
  return (
    <span className="inline-flex items-center gap-1.5 rounded-full border border-forest/30 bg-forest/10 py-1 pl-3 pr-1.5 font-medium text-forest">
      {label}
      <button
        type="button"
        onClick={onRemove}
        aria-label={`Remove filter ${label}`}
        className="flex h-5 w-5 items-center justify-center rounded-full transition-colors hover:bg-forest/20"
      >
        <svg viewBox="0 0 24 24" className="h-3 w-3" fill="none" aria-hidden="true">
          <path
            d="M6 6L18 18M18 6L6 18"
            stroke="currentColor"
            strokeWidth="2.5"
            strokeLinecap="round"
          />
        </svg>
      </button>
    </span>
  );
}
