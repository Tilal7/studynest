"use client";

import { useEffect } from "react";
import Link from "next/link";
import { redactSensitiveText, isProductionLogging } from "@/lib/security/redact";

/**
 * Root error boundary. Next.js renders this IN PLACE of the failed
 * segment, still nested inside `src/app/layout.tsx`'s own `<html>`/
 * `<body>` - a genuine `<html>`/`<body>` of its own is only needed by
 * `global-error.tsx` (which replaces the root layout entirely, see that
 * file). Must be a Client Component - Next.js requires this for any
 * `error.tsx` boundary. Catches render/data errors thrown while
 * rendering a Server or Client Component in this subtree; it does NOT
 * catch errors thrown from an event handler (an onClick's own try/catch
 * is the right place for those) or from code that runs after the
 * initial render has already committed successfully.
 *
 * `error.message`/`error.stack` are deliberately never rendered here -
 * same "never show the user a raw internal detail" policy as the API's
 * own error-response contract (docs/API.md). The error IS already
 * logged server-side for a Server Component failure; this is a
 * reasonable place to add client-side reporting if this project ever
 * adds one, without inventing a monitoring integration it doesn't have.
 */
export default function ErrorBoundary({
  error,
  reset,
}: {
  error: Error & { digest?: string };
  reset: () => void;
}) {
  useEffect(() => {
    // Server-side errors are already logged where they're thrown
    // (src/lib/api/handle-route.ts and equivalent Server Action
    // try/catch blocks). This is the one place a genuinely unexpected
    // RENDER-time failure surfaces at all - logging it client-side (the
    // browser's own console, not sent anywhere) keeps that visible for
    // local debugging without inventing an external reporting service.
    // In a production build, only the fixed `name` classification and
    // `digest` (Next's own safe correlation id for this error) are
    // logged - never `message`, even redacted. Pattern-based redaction
    // can't guarantee completeness against free text that happens not
    // to match a known secret shape (docs/SECURITY.md §14). In
    // development, the redacted message is retained since this log
    // never leaves the developer's own browser.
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
    <div className="mx-auto flex max-w-2xl flex-1 flex-col items-center justify-center px-6 py-24 text-center">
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
