import { describe, expect, it } from "vitest";
import { slugify, candidateSlug } from "@/lib/courses/slug";

describe("slugify", () => {
  it("lower-cases and hyphenates spaces", () => {
    expect(slugify("Modern JavaScript Foundations")).toBe(
      "modern-javascript-foundations",
    );
  });

  it("strips punctuation", () => {
    expect(slugify("What's New: CSS Grid!")).toBe("what-s-new-css-grid");
  });

  it("collapses repeated separators into one hyphen", () => {
    expect(slugify("Too   Many    Spaces")).toBe("too-many-spaces");
  });

  it("trims leading and trailing separators", () => {
    expect(slugify("  --Leading and trailing--  ")).toBe("leading-and-trailing");
  });

  it("strips diacritics to their base Latin letters", () => {
    expect(slugify("Café Résumé Déjà Vu")).toBe("cafe-resume-deja-vu");
  });

  it("produces an empty string for titles with no representable Latin characters", () => {
    expect(slugify("你好世界")).toBe("");
  });

  it("produces an empty string for whitespace/punctuation-only input", () => {
    expect(slugify("   ---   ")).toBe("");
  });
});

describe("candidateSlug", () => {
  it("returns the base slug unchanged on the first attempt", () => {
    expect(candidateSlug("modern-javascript", 0)).toBe("modern-javascript");
  });

  it("appends an incrementing numeric suffix on later attempts", () => {
    expect(candidateSlug("modern-javascript", 1)).toBe("modern-javascript-2");
    expect(candidateSlug("modern-javascript", 2)).toBe("modern-javascript-3");
  });
});
