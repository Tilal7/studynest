import { describe, expect, it } from "vitest";
import {
  parseApiCourseDiscoveryQuery,
  normalizeBrowserCourseDiscoveryQuery,
  buildCourseDiscoverySearchParams,
  buildPagination,
  DEFAULT_PAGE,
  DEFAULT_SORT,
  MAX_SEARCH_LENGTH,
  MAX_PAGE,
} from "@/lib/course-filters";

describe("parseApiCourseDiscoveryQuery (strict - the public API)", () => {
  it("defaults to no filters, newest sort, page 1 when nothing is provided", () => {
    const result = parseApiCourseDiscoveryQuery(new URLSearchParams());
    expect(result).toEqual({
      ok: true,
      value: {
        search: undefined,
        category: undefined,
        level: undefined,
        sort: DEFAULT_SORT,
        page: DEFAULT_PAGE,
      },
    });
  });

  it("treats an empty search param as no search", () => {
    const result = parseApiCourseDiscoveryQuery(new URLSearchParams("search="));
    expect(result).toEqual({
      ok: true,
      value: expect.objectContaining({ search: undefined }),
    });
  });

  it("treats a whitespace-only search as no search", () => {
    const result = parseApiCourseDiscoveryQuery(new URLSearchParams("search=%20%20%20"));
    expect(result).toEqual({
      ok: true,
      value: expect.objectContaining({ search: undefined }),
    });
  });

  it("trims a search term", () => {
    const result = parseApiCourseDiscoveryQuery(
      new URLSearchParams("search=%20python%20"),
    );
    expect(result).toEqual({
      ok: true,
      value: expect.objectContaining({ search: "python" }),
    });
  });

  it("rejects a search term over the documented length limit", () => {
    const tooLong = "a".repeat(MAX_SEARCH_LENGTH + 1);
    const result = parseApiCourseDiscoveryQuery(new URLSearchParams({ search: tooLong }));
    expect(result.ok).toBe(false);
  });

  it("accepts a search term exactly at the length limit", () => {
    const exact = "a".repeat(MAX_SEARCH_LENGTH);
    const result = parseApiCourseDiscoveryQuery(new URLSearchParams({ search: exact }));
    expect(result.ok).toBe(true);
  });

  it("accepts the canonical uppercase category/level form", () => {
    const result = parseApiCourseDiscoveryQuery(
      new URLSearchParams("category=DATA_SCIENCE&level=BEGINNER"),
    );
    expect(result).toEqual({
      ok: true,
      value: expect.objectContaining({ category: "DATA_SCIENCE", level: "BEGINNER" }),
    });
  });

  it("canonicalises a lowercase category/level alias to the same enum value", () => {
    const result = parseApiCourseDiscoveryQuery(
      new URLSearchParams("category=data_science&level=beginner"),
    );
    expect(result).toEqual({
      ok: true,
      value: expect.objectContaining({ category: "DATA_SCIENCE", level: "BEGINNER" }),
    });
  });

  it("accepts the new BUSINESS category", () => {
    const result = parseApiCourseDiscoveryQuery(new URLSearchParams("category=BUSINESS"));
    expect(result).toEqual({
      ok: true,
      value: expect.objectContaining({ category: "BUSINESS" }),
    });
  });

  it("rejects an unknown category", () => {
    expect(
      parseApiCourseDiscoveryQuery(new URLSearchParams("category=NOT_REAL")).ok,
    ).toBe(false);
  });

  it("rejects an unknown level", () => {
    expect(parseApiCourseDiscoveryQuery(new URLSearchParams("level=EXPERT")).ok).toBe(
      false,
    );
  });

  it("accepts every documented sort value, case-insensitively", () => {
    for (const sort of ["newest", "price-asc", "price-desc", "title-asc", "PRICE-ASC"]) {
      const result = parseApiCourseDiscoveryQuery(new URLSearchParams({ sort }));
      expect(result.ok).toBe(true);
    }
  });

  it("rejects an unknown sort value", () => {
    expect(parseApiCourseDiscoveryQuery(new URLSearchParams("sort=random")).ok).toBe(
      false,
    );
  });

  it("rejects page zero", () => {
    expect(parseApiCourseDiscoveryQuery(new URLSearchParams("page=0")).ok).toBe(false);
  });

  it("rejects a negative page", () => {
    expect(parseApiCourseDiscoveryQuery(new URLSearchParams("page=-1")).ok).toBe(false);
  });

  it("rejects a decimal page", () => {
    expect(parseApiCourseDiscoveryQuery(new URLSearchParams("page=1.5")).ok).toBe(false);
  });

  it("rejects a non-numeric page, including a partially-numeric one parseInt would accept", () => {
    expect(parseApiCourseDiscoveryQuery(new URLSearchParams("page=2abc")).ok).toBe(false);
    expect(parseApiCourseDiscoveryQuery(new URLSearchParams("page=abc")).ok).toBe(false);
  });

  it("rejects a page beyond the documented ceiling", () => {
    expect(
      parseApiCourseDiscoveryQuery(new URLSearchParams(`page=${MAX_PAGE + 1}`)).ok,
    ).toBe(false);
  });

  it("accepts a large but within-ceiling page", () => {
    const result = parseApiCourseDiscoveryQuery(new URLSearchParams(`page=${MAX_PAGE}`));
    expect(result).toEqual({
      ok: true,
      value: expect.objectContaining({ page: MAX_PAGE }),
    });
  });

  it("uses only the first value of a repeated query parameter", () => {
    const result = parseApiCourseDiscoveryQuery(
      new URLSearchParams("category=DESIGN&category=BUSINESS"),
    );
    expect(result).toEqual({
      ok: true,
      value: expect.objectContaining({ category: "DESIGN" }),
    });
  });

  it("decodes URL-encoded search characters", () => {
    const result = parseApiCourseDiscoveryQuery(
      new URLSearchParams("search=C%2B%2B%20basics"),
    );
    expect(result).toEqual({
      ok: true,
      value: expect.objectContaining({ search: "C++ basics" }),
    });
  });
});

describe("normalizeBrowserCourseDiscoveryQuery (lenient - never fails)", () => {
  it("recovers an unknown category to 'no filter' instead of throwing", () => {
    const result = normalizeBrowserCourseDiscoveryQuery(
      new URLSearchParams("category=NOT_REAL"),
    );
    expect(result.category).toBeUndefined();
  });

  it("recovers an unknown sort to the default", () => {
    const result = normalizeBrowserCourseDiscoveryQuery(
      new URLSearchParams("sort=bogus"),
    );
    expect(result.sort).toBe(DEFAULT_SORT);
  });

  it("recovers page zero, a negative page, and a non-numeric page to page 1", () => {
    for (const page of ["0", "-5", "abc", "2abc", "1.5"]) {
      const result = normalizeBrowserCourseDiscoveryQuery(new URLSearchParams({ page }));
      expect(result.page).toBe(1);
    }
  });

  it("truncates an overlong search instead of rejecting it", () => {
    const tooLong = "a".repeat(MAX_SEARCH_LENGTH + 50);
    const result = normalizeBrowserCourseDiscoveryQuery(
      new URLSearchParams({ search: tooLong }),
    );
    expect(result.search?.length).toBe(MAX_SEARCH_LENGTH);
  });

  it("canonicalises a lowercase category alias", () => {
    const result = normalizeBrowserCourseDiscoveryQuery(
      new URLSearchParams("category=business"),
    );
    expect(result.category).toBe("BUSINESS");
  });
});

describe("buildCourseDiscoverySearchParams", () => {
  it("produces an empty query string for the default discovery state", () => {
    const params = buildCourseDiscoverySearchParams({
      sort: DEFAULT_SORT,
      page: DEFAULT_PAGE,
    });
    expect(params.toString()).toBe("");
  });

  it("includes every non-default field, URL-encoded", () => {
    const params = buildCourseDiscoverySearchParams({
      search: "C++ basics",
      category: "DATA_SCIENCE",
      level: "BEGINNER",
      sort: "price-asc",
      page: 2,
    });
    expect(params.get("search")).toBe("C++ basics");
    expect(params.get("category")).toBe("DATA_SCIENCE");
    expect(params.get("level")).toBe("BEGINNER");
    expect(params.get("sort")).toBe("price-asc");
    expect(params.get("page")).toBe("2");
  });
});

describe("buildPagination", () => {
  it("is zero pages for zero results", () => {
    expect(buildPagination(1, 9, 0)).toEqual({
      page: 1,
      pageSize: 9,
      totalResults: 0,
      totalPages: 0,
      hasPreviousPage: false,
      hasNextPage: false,
    });
  });

  it("computes total pages, previous and next correctly on a middle page", () => {
    const result = buildPagination(2, 9, 21);
    expect(result.totalPages).toBe(3);
    expect(result.hasPreviousPage).toBe(true);
    expect(result.hasNextPage).toBe(true);
  });

  it("has no next page on the final (possibly partial) page", () => {
    const result = buildPagination(3, 9, 21);
    expect(result.totalPages).toBe(3);
    expect(result.hasNextPage).toBe(false);
    expect(result.hasPreviousPage).toBe(true);
  });

  it("is exactly one page when results fit within one page", () => {
    const result = buildPagination(1, 9, 5);
    expect(result.totalPages).toBe(1);
    expect(result.hasPreviousPage).toBe(false);
    expect(result.hasNextPage).toBe(false);
  });
});
