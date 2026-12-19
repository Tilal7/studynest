/** Joins class names, filtering out falsy values. Avoids a clsx dependency for this one use. */
export function cn(...classes: Array<string | false | null | undefined>): string {
  return classes.filter(Boolean).join(" ");
}
