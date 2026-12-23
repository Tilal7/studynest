/** Formats USD minor units (cents) as a display string, e.g. 4900 -> "$49.00". */
export function formatPriceCents(priceCents: number): string {
  return new Intl.NumberFormat("en-US", {
    style: "currency",
    currency: "USD",
  }).format(priceCents / 100);
}

/** Dollars-and-cents input (as typed into a form, e.g. "49", "49.9", "49.00") for the editor UI. */
export function dollarsToCents(priceCents: number): string {
  return (priceCents / 100).toFixed(2);
}

/**
 * Parses a decimal dollar-amount string (e.g. "49.99", "49", " 49.00 ")
 * into integer cents, or `null` for anything ambiguous: non-numeric
 * input, more than two decimal places (a fractional cent), negative
 * values, or non-finite results. Never used server-side for the actual
 * trust boundary - `priceCentsField` in `src/lib/courses/schemas.ts` is
 * the real validation; this only turns a UI-friendly string into the
 * integer the server action then re-validates like any other input.
 */
export function parsePriceInputToCents(raw: string): number | null {
  const trimmed = raw.trim();
  if (!/^\d+(\.\d{1,2})?$/.test(trimmed)) return null;

  const [wholePart, fractionPart = ""] = trimmed.split(".");
  const cents = Number(wholePart) * 100 + Number(fractionPart.padEnd(2, "0"));
  return Number.isFinite(cents) ? cents : null;
}
