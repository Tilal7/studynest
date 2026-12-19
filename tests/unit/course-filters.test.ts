import { describe, expect, it } from "vitest";
import { parseCourseFilters } from "@/lib/course-filters";

describe("parseCourseFilters", () => {
  it("accepts no filters", () => {
    const result = parseCourseFilters(new URLSearchParams());
    expect(result).toEqual({ ok: true, value: {} });
  });

  it("accepts a valid category", () => {
    const result = parseCourseFilters(new URLSearchParams("category=DESIGN"));
    expect(result).toEqual({ ok: true, value: { category: "DESIGN" } });
  });

  it("accepts a valid level", () => {
    const result = parseCourseFilters(new URLSearchParams("level=ADVANCED"));
    expect(result).toEqual({ ok: true, value: { level: "ADVANCED" } });
  });

  it("accepts both filters together", () => {
    const result = parseCourseFilters(
      new URLSearchParams("category=DEVELOPMENT&level=BEGINNER"),
    );
    expect(result).toEqual({
      ok: true,
      value: { category: "DEVELOPMENT", level: "BEGINNER" },
    });
  });

  it("rejects an invalid category", () => {
    const result = parseCourseFilters(new URLSearchParams("category=NOT_REAL"));
    expect(result.ok).toBe(false);
  });

  it("rejects an invalid level", () => {
    const result = parseCourseFilters(new URLSearchParams("level=EXPERT"));
    expect(result.ok).toBe(false);
  });
});
