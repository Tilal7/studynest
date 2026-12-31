import Link from "next/link";
import { SiteHeader } from "@/components/layout/site-header";
import { SiteFooter } from "@/components/layout/site-footer";

/**
 * Root-level 404 - catches any unmatched route across the whole app
 * (login/register's own pages included, since they sit outside the
 * `(site)` route group this still wraps with the same header/footer for
 * a consistent, branded experience rather than Next's bare default
 * page). The existing course-specific `not-found.tsx`
 * (`src/app/(site)/courses/[slug]/not-found.tsx`) still handles the
 * "course doesn't exist or isn't published" case with its own, more
 * specific wording - this is the catch-all behind it. Next.js renders
 * this with a real 404 HTTP status automatically; no manual status code
 * is needed here.
 */
export default function NotFound() {
  return (
    <>
      <SiteHeader />
      <main className="flex-1">
        <div className="mx-auto flex max-w-2xl flex-col items-center px-6 py-24 text-center">
          <p className="font-heading text-sm font-semibold text-forest">404</p>
          <h1 className="mt-2 font-heading text-3xl font-bold text-ink">
            Page not found
          </h1>
          <p className="mt-3 text-ink-muted">
            The page you&apos;re looking for doesn&apos;t exist, or may have moved.
          </p>
          <div className="mt-8 flex flex-wrap items-center justify-center gap-3">
            <Link
              href="/"
              className="inline-flex items-center justify-center rounded-lg bg-forest px-6 py-3 font-semibold text-canvas-raised transition-colors hover:bg-forest-dark"
            >
              Browse courses
            </Link>
            <Link
              href="/"
              className="inline-flex items-center justify-center rounded-lg border border-border px-6 py-3 font-semibold text-ink transition-colors hover:border-forest/50"
            >
              Go home
            </Link>
          </div>
        </div>
      </main>
      <SiteFooter />
    </>
  );
}
