/**
 * One fixed, locale-independent date format shared by every server-
 * rendered date in the admin workspace (users table "joined", courses
 * table "last updated") - using a single explicit locale (`en-US`)
 * rather than the server or viewer's ambient locale is what keeps this
 * safe to call from a Server Component: the exact same string is
 * produced wherever it runs, so there is no server/client formatting
 * disagreement for React to warn about during hydration.
 */
const dateFormatter = new Intl.DateTimeFormat("en-US", {
  year: "numeric",
  month: "short",
  day: "numeric",
});

export function formatDate(iso: string): string {
  return dateFormatter.format(new Date(iso));
}
