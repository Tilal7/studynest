"use client";

import { useEffect } from "react";
import Link from "next/link";
import { redactSensitiveText, isProductionLogging } from "@/lib/security/redact";

/**
 * Error boundary scoped to the `(site)` route group - sits BELOW
 * `(site)/layout.tsx` in the tree, so the header/footer chrome stays
 * mounted and a reviewer never loses navigation just because one page's
 * content failed to render. The root `src/app/error.tsx` is the deeper
 * fallback for anything outside this group (login/register) or a
 * failure in the `(site)` layout itself. See that file for the fuller
 * reasoning (Client Component requirement, what this does and doesn't
 * catch, why `error.message` is never rendered).
 */
export default function SiteErrorBoundary({
  error,
  reset,
}: {
  error: Error & { digest?: string };
  reset: () => void;
}) {
  useEffect(() => {
    // Production logs only the fixed name/digest; development retains
    // the redacted message - see src/app/error.tsx's fuller comment
    // and docs/SECURITY.md §14.
    console.error(
      "[app] unexpected render error",
      isProductionLogging()
        ? { name: error.name, digest: error.digest }
        : {
            name: error.name,
            message: redactSensitiveText(error.message),
            digest: error.digest,
          },
    );
  }, [error]);

  return (
    <div className="mx-auto flex max-w-2xl flex-col items-center px-6 py-24 text-center">
      <h1 className="font-heading text-3xl font-bold text-ink">Something went wrong</h1>
      <p className="mt-3 text-ink-muted">
        We hit an unexpected problem loading this page. You can try again, or head back to
        the homepage.
      </p>
      <div className="mt-8 flex flex-wrap items-center justify-center gap-3">
        <button
          type="button"
          onClick={() => reset()}
          className="inline-flex items-center justify-center rounded-lg bg-forest px-6 py-3 font-semibold text-canvas-raised transition-colors hover:bg-forest-dark"
        >
          Try again
        </button>
        <Link
          href="/"
          className="inline-flex items-center justify-center rounded-lg border border-border px-6 py-3 font-semibold text-ink transition-colors hover:border-forest/50"
        >
          Go home
        </Link>
      </div>
    </div>
  );
}
