import { describe, expect, it } from "vitest";
import { formatPriceCents } from "@/lib/money";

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
