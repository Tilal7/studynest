import { describe, expect, it } from "vitest";
import {
  createLessonSchema,
  updateLessonSchema,
  reorderLessonsSchema,
} from "@/lib/courses/lesson-schemas";

const validInput = {
  title: "Variables and Scope",
  content:
    "This lesson covers let, const, and the difference between block and function scope.",
};

describe("createLessonSchema", () => {
  it("accepts valid input without a video URL", () => {
    expect(createLessonSchema.safeParse(validInput).success).toBe(true);
  });

  it("accepts a valid https video URL", () => {
    const result = createLessonSchema.safeParse({
      ...validInput,
      videoUrl: "https://example.com/lesson.mp4",
    });
    expect(result.success).toBe(true);
  });

  it("rejects a title below the minimum length", () => {
    expect(createLessonSchema.safeParse({ ...validInput, title: "Hi" }).success).toBe(
      false,
    );
  });

  it("rejects content below the minimum length", () => {
    expect(
      createLessonSchema.safeParse({ ...validInput, content: "Too short" }).success,
    ).toBe(false);
  });

  it("rejects a javascript: video URL", () => {
    const result = createLessonSchema.safeParse({
      ...validInput,
      videoUrl: "javascript:alert(1)",
    });
    expect(result.success).toBe(false);
  });

  it("rejects a file: video URL", () => {
    const result = createLessonSchema.safeParse({
      ...validInput,
      videoUrl: "file:///etc/passwd",
    });
    expect(result.success).toBe(false);
  });

  it("rejects a malformed video URL", () => {
    const result = createLessonSchema.safeParse({ ...validInput, videoUrl: "not a url" });
    expect(result.success).toBe(false);
  });

  it("treats an empty-string video URL as omitted", () => {
    const result = createLessonSchema.safeParse({ ...validInput, videoUrl: "" });
    expect(result.success).toBe(true);
    if (result.success) expect(result.data.videoUrl).toBeUndefined();
  });

  it("rejects a forged position field", () => {
    expect(createLessonSchema.safeParse({ ...validInput, position: 1 }).success).toBe(
      false,
    );
  });

  it("rejects a forged courseId field", () => {
    expect(createLessonSchema.safeParse({ ...validInput, courseId: "x" }).success).toBe(
      false,
    );
  });
});

describe("updateLessonSchema", () => {
  it("accepts a single-field partial update", () => {
    expect(updateLessonSchema.safeParse({ title: "A New Lesson Title" }).success).toBe(
      true,
    );
  });

  it("rejects an empty update", () => {
    expect(updateLessonSchema.safeParse({}).success).toBe(false);
  });

  it("distinguishes an omitted videoUrl (key absent) from an explicitly cleared one", () => {
    const omitted = updateLessonSchema.parse({ title: "A New Lesson Title" });
    expect("videoUrl" in omitted).toBe(false);

    const cleared = updateLessonSchema.parse({
      title: "A New Lesson Title",
      videoUrl: "",
    });
    expect("videoUrl" in cleared).toBe(true);
    expect(cleared.videoUrl).toBeUndefined();
  });
});

describe("reorderLessonsSchema", () => {
  it("accepts a valid ordered list of lesson ids", () => {
    expect(reorderLessonsSchema.safeParse({ lessonIds: ["a", "b", "c"] }).success).toBe(
      true,
    );
  });

  it("rejects an empty list", () => {
    expect(reorderLessonsSchema.safeParse({ lessonIds: [] }).success).toBe(false);
  });

  it("rejects a duplicate lesson id in the list", () => {
    const result = reorderLessonsSchema.safeParse({ lessonIds: ["a", "b", "a"] });
    expect(result.success).toBe(false);
  });
});
