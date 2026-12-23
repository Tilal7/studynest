import { describe, expect, it } from "vitest";
import {
  createCourseSchema,
  updateCourseSchema,
  MAX_PRICE_CENTS,
} from "@/lib/courses/schemas";

const validInput = {
  title: "Modern JavaScript Foundations",
  description:
    "A practical, hands-on grounding in modern JavaScript for working developers.",
  category: "DEVELOPMENT",
  level: "BEGINNER",
  priceCents: 4900,
};

describe("createCourseSchema", () => {
  it("accepts valid input", () => {
    expect(createCourseSchema.safeParse(validInput).success).toBe(true);
  });

  it("rejects a title shorter than 5 characters", () => {
    const result = createCourseSchema.safeParse({ ...validInput, title: "Hi" });
    expect(result.success).toBe(false);
  });

  it("rejects a title longer than 100 characters", () => {
    const result = createCourseSchema.safeParse({
      ...validInput,
      title: "a".repeat(101),
    });
    expect(result.success).toBe(false);
  });

  it("trims surrounding whitespace from the title", () => {
    const result = createCourseSchema.safeParse({
      ...validInput,
      title: "  Spaced Title  ",
    });
    expect(result.success).toBe(true);
    if (result.success) expect(result.data.title).toBe("Spaced Title");
  });

  it("rejects a description below the minimum length", () => {
    const result = createCourseSchema.safeParse({
      ...validInput,
      description: "Too short",
    });
    expect(result.success).toBe(false);
  });

  it("rejects a description above the maximum length", () => {
    const result = createCourseSchema.safeParse({
      ...validInput,
      description: "a".repeat(2001),
    });
    expect(result.success).toBe(false);
  });

  it("rejects an invalid category", () => {
    const result = createCourseSchema.safeParse({ ...validInput, category: "ASTROLOGY" });
    expect(result.success).toBe(false);
  });

  it("rejects an invalid level", () => {
    const result = createCourseSchema.safeParse({ ...validInput, level: "EXPERT" });
    expect(result.success).toBe(false);
  });

  it("rejects a negative price", () => {
    const result = createCourseSchema.safeParse({ ...validInput, priceCents: -100 });
    expect(result.success).toBe(false);
  });

  it("rejects a non-integer (fractional-cent) price", () => {
    const result = createCourseSchema.safeParse({ ...validInput, priceCents: 49.5 });
    expect(result.success).toBe(false);
  });

  it("rejects a price above the documented ceiling", () => {
    const result = createCourseSchema.safeParse({
      ...validInput,
      priceCents: MAX_PRICE_CENTS + 1,
    });
    expect(result.success).toBe(false);
  });

  it("rejects NaN as a price", () => {
    const result = createCourseSchema.safeParse({
      ...validInput,
      priceCents: Number.NaN,
    });
    expect(result.success).toBe(false);
  });

  it("rejects a non-finite price", () => {
    const result = createCourseSchema.safeParse({ ...validInput, priceCents: Infinity });
    expect(result.success).toBe(false);
  });

  it("rejects a price submitted as a string", () => {
    const result = createCourseSchema.safeParse({ ...validInput, priceCents: "4900" });
    expect(result.success).toBe(false);
  });

  it("rejects a forged instructorId field", () => {
    const result = createCourseSchema.safeParse({
      ...validInput,
      instructorId: "someone-else",
    });
    expect(result.success).toBe(false);
  });

  it("rejects a forged status field", () => {
    const result = createCourseSchema.safeParse({ ...validInput, status: "PUBLISHED" });
    expect(result.success).toBe(false);
  });

  it("rejects a forged id field", () => {
    const result = createCourseSchema.safeParse({ ...validInput, id: "not-a-real-id" });
    expect(result.success).toBe(false);
  });
});

describe("updateCourseSchema", () => {
  it("accepts a single-field partial update", () => {
    const result = updateCourseSchema.safeParse({ title: "A Brand New Title" });
    expect(result.success).toBe(true);
  });

  it("rejects an empty update", () => {
    const result = updateCourseSchema.safeParse({});
    expect(result.success).toBe(false);
  });

  it("rejects an update containing only an unknown field", () => {
    const result = updateCourseSchema.safeParse({
      publishedAt: new Date().toISOString(),
    });
    expect(result.success).toBe(false);
  });

  it("still validates field constraints on a partial update", () => {
    const result = updateCourseSchema.safeParse({ title: "Hi" });
    expect(result.success).toBe(false);
  });
});
