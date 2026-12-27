import { Category, Level } from "@prisma/client";

/**
 * The single, shared catalogue discovery contract - the public API
 * (`GET /api/courses`) and the server-rendered homepage parse the exact
 * same query shape through the two functions below, so "what a filtered
 * URL means" can never drift between the two surfaces. See docs/API.md
 * "Catalogue discovery" for the full documented behaviour table this
 * file implements.
 */

export const PAGE_SIZE = 9;
export const DEFAULT_PAGE = 1;
export const MAX_SEARCH_LENGTH = 100;
// Bounds resource use against a deliberately huge `page` value - with
// PAGE_SIZE=9 this still covers 900,000 courses, far beyond anything
// this project's architecture is sized for.
export const MAX_PAGE = 100_000;

export const SORT_VALUES = ["newest", "price-asc", "price-desc", "title-asc"] as const;
export type CourseSort = (typeof SORT_VALUES)[number];
export const DEFAULT_SORT: CourseSort = "newest";

export type CourseDiscoveryQuery = {
  /** Trimmed, non-empty, length-bounded. `undefined` means "no search term" - never an empty or whitespace-only string. */
  search?: string;
  category?: Category;
  level?: Level;
  sort: CourseSort;
  /** 1-indexed. */
  page: number;
};

/**
 * Case-insensitive match against a fixed set of allowed values - this is
 * what lets `?category=DATA_SCIENCE` (the existing, canonical uppercase
 * enum form) and a lowercase `?category=data_science` alias both resolve
 * to the identical `Category.DATA_SCIENCE` value, without a separate
 * alias table to maintain. A value that matches neither case returns
 * `null` - callers decide whether that's a hard error (API) or a silent
 * ignore (browser recovery).
 */
function matchCaseInsensitive<T extends string>(
  raw: string,
  values: readonly T[],
): T | null {
  const upper = raw.toUpperCase();
  const match = values.find((value) => value.toUpperCase() === upper);
  return match ?? null;
}

function normalizeSearchTerm(raw: string | null): string | undefined {
  if (raw === null) return undefined;
  const trimmed = raw.trim();
  return trimmed.length === 0 ? undefined : trimmed;
}

/**
 * Strict numeric-page parsing: the string must consist ONLY of ASCII
 * digits. `parseInt("2abc", 10)` would silently accept `2abc` as `2` -
 * exactly the partial-parse bug this regex gate exists to rule out.
 * Rejects empty strings, decimals, negative signs, leading `+`, and
 * leading/trailing whitespace (all fail the digits-only pattern).
 */
function parseStrictPageNumber(raw: string): number | null {
  if (!/^[0-9]+$/.test(raw)) return null;
  const value = Number(raw);
  if (!Number.isSafeInteger(value) || value < 1) return null;
  return value;
}

export type DiscoveryParseError = { ok: false; message: string };
export type DiscoveryParseSuccess = { ok: true; value: CourseDiscoveryQuery };

/**
 * STRICT parser for the public API (`GET /api/courses`). Any malformed
 * parameter - an unrecognised category/level/sort, a page value that
 * isn't a plain positive integer, or a search term over
 * `MAX_SEARCH_LENGTH` characters - is a documented `400`, never a
 * silent best-effort guess. Missing parameters fall back to documented
 * defaults; empty or whitespace-only search is treated as "no search",
 * not an error (`?search=` is a legitimate way to mean "all courses").
 *
 * `URLSearchParams.get()` already returns only the first occurrence of
 * a repeated parameter (`?category=A&category=B` -> `"A"`) and already
 * decodes percent-encoded characters - both are the web platform's own
 * behaviour, deliberately not reimplemented here.
 */
export function parseApiCourseDiscoveryQuery(
  searchParams: URLSearchParams,
): DiscoveryParseSuccess | DiscoveryParseError {
  const search = normalizeSearchTerm(searchParams.get("search"));
  if (search && search.length > MAX_SEARCH_LENGTH) {
    return {
      ok: false,
      message: `Search term must be at most ${MAX_SEARCH_LENGTH} characters.`,
    };
  }

  const categoryRaw = searchParams.get("category");
  let category: Category | undefined;
  if (categoryRaw !== null && categoryRaw !== "") {
    const matched = matchCaseInsensitive(categoryRaw, Object.values(Category));
    if (!matched) return { ok: false, message: "Invalid category filter." };
    category = matched;
  }

  const levelRaw = searchParams.get("level");
  let level: Level | undefined;
  if (levelRaw !== null && levelRaw !== "") {
    const matched = matchCaseInsensitive(levelRaw, Object.values(Level));
    if (!matched) return { ok: false, message: "Invalid level filter." };
    level = matched;
  }

  const sortRaw = searchParams.get("sort");
  let sort: CourseSort = DEFAULT_SORT;
  if (sortRaw !== null && sortRaw !== "") {
    const matched = matchCaseInsensitive(sortRaw, SORT_VALUES);
    if (!matched) return { ok: false, message: "Invalid sort option." };
    sort = matched;
  }

  const pageRaw = searchParams.get("page");
  let page: number = DEFAULT_PAGE;
  if (pageRaw !== null && pageRaw !== "") {
    const matched = parseStrictPageNumber(pageRaw);
    if (matched === null) {
      return { ok: false, message: "Page must be a positive whole number." };
    }
    // A valid-but-absurdly-large page is bounded, not rejected - it is
    // meaningful (if wasteful) to ask for "page 1,000,000", so this is
    // a 400 only past a documented ceiling, not at the first out-of-range page.
    if (matched > MAX_PAGE) {
      return { ok: false, message: `Page must be at most ${MAX_PAGE}.` };
    }
    page = matched;
  }

  return { ok: true, value: { search, category, level, sort, page } };
}

/**
 * LENIENT parser for the server-rendered catalogue page. A browser URL
 * can arrive in all sorts of states a human (or a stale bookmark) might
 * produce - this NEVER fails: it recovers to the closest sensible valid
 * state instead of throwing an error page, per the documented
 * API-vs-browser split (docs/API.md "Catalogue discovery").
 *
 *   - Unknown category/level/sort -> ignored (falls back to "all"/default).
 *   - Missing/zero/negative/decimal/non-numeric page -> page 1.
 *   - Search longer than the limit -> truncated, not rejected.
 *
 * The caller (the catalogue page) is responsible for rewriting the
 * visible URL to match the recovered, canonical query if it differs
 * from what was requested, so the address bar never silently disagrees
 * with what's on screen.
 */
export function normalizeBrowserCourseDiscoveryQuery(
  searchParams: URLSearchParams,
): CourseDiscoveryQuery {
  const rawSearch = normalizeSearchTerm(searchParams.get("search"));
  const search = rawSearch ? rawSearch.slice(0, MAX_SEARCH_LENGTH) : undefined;

  const categoryRaw = searchParams.get("category");
  const category =
    categoryRaw !== null
      ? (matchCaseInsensitive(categoryRaw, Object.values(Category)) ?? undefined)
      : undefined;

  const levelRaw = searchParams.get("level");
  const level =
    levelRaw !== null
      ? (matchCaseInsensitive(levelRaw, Object.values(Level)) ?? undefined)
      : undefined;

  const sortRaw = searchParams.get("sort");
  const sort =
    (sortRaw !== null ? matchCaseInsensitive(sortRaw, SORT_VALUES) : null) ??
    DEFAULT_SORT;

  const pageRaw = searchParams.get("page");
  const parsedPage = pageRaw !== null ? parseStrictPageNumber(pageRaw) : null;
  const page = parsedPage !== null ? Math.min(parsedPage, MAX_PAGE) : DEFAULT_PAGE;

  return { search, category, level, sort, page };
}

/**
 * Builds the canonical query string for a discovery state, using
 * `URLSearchParams` (never manual string concatenation) so every
 * special character is encoded correctly. Fields equal to their default
 * (`sort: "newest"`, `page: 1`) or absent (`search`, `category`,
 * `level`) are omitted entirely, keeping the default catalogue view at
 * the bare `/` - an explicit non-default value is always present,
 * satisfying "complete URL state" without the default view carrying
 * redundant parameters.
 */
export function buildCourseDiscoverySearchParams(
  query: Partial<CourseDiscoveryQuery>,
): URLSearchParams {
  const params = new URLSearchParams();
  if (query.search) params.set("search", query.search);
  if (query.category) params.set("category", query.category);
  if (query.level) params.set("level", query.level);
  if (query.sort && query.sort !== DEFAULT_SORT) params.set("sort", query.sort);
  if (query.page && query.page !== DEFAULT_PAGE) params.set("page", String(query.page));
  return params;
}

export type CoursePagination = {
  page: number;
  pageSize: number;
  totalResults: number;
  totalPages: number;
  hasPreviousPage: boolean;
  hasNextPage: boolean;
};

/**
 * `totalPages` is 0 only when `totalResults` is 0 (an intentional,
 * documented choice - "no results" is zero pages of zero, not one empty
 * page). Otherwise always at least 1.
 */
export function buildPagination(
  page: number,
  pageSize: number,
  totalResults: number,
): CoursePagination {
  const totalPages = totalResults === 0 ? 0 : Math.ceil(totalResults / pageSize);
  return {
    page,
    pageSize,
    totalResults,
    totalPages,
    hasPreviousPage: page > 1 && totalResults > 0,
    hasNextPage: totalPages > 0 && page < totalPages,
  };
}
