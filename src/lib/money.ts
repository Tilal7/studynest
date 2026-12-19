/** Formats USD minor units (cents) as a display string, e.g. 4900 -> "$49.00". */
export function formatPriceCents(priceCents: number): string {
  return new Intl.NumberFormat("en-US", {
    style: "currency",
    currency: "USD",
  }).format(priceCents / 100);
}
