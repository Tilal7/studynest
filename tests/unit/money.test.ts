import { describe, expect, it } from "vitest";
import { formatPriceCents, parsePriceInputToCents } from "@/lib/money";

describe("formatPriceCents", () => {
  it("formats whole-dollar cent values", () => {
    expect(formatPriceCents(4900)).toBe("$49.00");
  });

  it("formats values with cents", () => {
    expect(formatPriceCents(1999)).toBe("$19.99");
  });

  it("formats zero as free", () => {
    expect(formatPriceCents(0)).toBe("$0.00");
  });
});

describe("parsePriceInputToCents", () => {
  it("parses a whole dollar amount", () => {
    expect(parsePriceInputToCents("49")).toBe(4900);
  });

  it("parses a two-decimal amount", () => {
    expect(parsePriceInputToCents("49.99")).toBe(4999);
  });

  it("parses a single-decimal amount as the first cent digit", () => {
    expect(parsePriceInputToCents("49.9")).toBe(4990);
  });

  it("parses zero", () => {
    expect(parsePriceInputToCents("0")).toBe(0);
  });

  it("tolerates surrounding whitespace", () => {
    expect(parsePriceInputToCents("  49.00  ")).toBe(4900);
  });

  it("rejects a fractional cent", () => {
    expect(parsePriceInputToCents("49.999")).toBeNull();
  });

  it("rejects a negative amount", () => {
    expect(parsePriceInputToCents("-5")).toBeNull();
  });

  it("rejects non-numeric input", () => {
    expect(parsePriceInputToCents("free")).toBeNull();
  });

  it("rejects an empty string", () => {
    expect(parsePriceInputToCents("")).toBeNull();
  });

  it("rejects ambiguous multi-dot input", () => {
    expect(parsePriceInputToCents("49.00.00")).toBeNull();
  });
});
