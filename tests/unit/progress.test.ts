import { describe, expect, it } from "vitest";
import { calculateAverageProgress, calculateProgress } from "@/server/services/progress";

describe("calculateProgress", () => {
  it("is 0% for a course with zero lessons, never a division error", () => {
    expect(calculateProgress(0, 0)).toBe(0);
    expect(calculateProgress(5, 0)).toBe(0);
  });

  it("computes completed / total as a rounded whole-number percentage", () => {
    expect(calculateProgress(0, 5)).toBe(0);
    expect(calculateProgress(1, 5)).toBe(20);
    expect(calculateProgress(2, 3)).toBe(67); // rounds to nearest, not floors
    expect(calculateProgress(5, 5)).toBe(100);
  });

  it("clamps to [0, 100] even for malformed inputs", () => {
    expect(calculateProgress(-3, 5)).toBe(0);
    expect(calculateProgress(9, 5)).toBe(100);
  });
});

describe("calculateAverageProgress", () => {
  it("is 0% when there are no courses to average", () => {
    expect(calculateAverageProgress([])).toBe(0);
  });

  it("is the arithmetic mean of per-course progress, not a proportion of all lessons", () => {
    // A 1-lesson course at 100% and a 40-lesson course at 0% averages
    // to 50% - NOT ~2.4% (1 completed lesson out of 41 total), which is
    // the exact confusion the Day 4 brief calls out by name.
    expect(calculateAverageProgress([100, 0])).toBe(50);
  });

  it("rounds the mean to the nearest whole number", () => {
    expect(calculateAverageProgress([33, 34, 34])).toBe(34);
  });
});
