"use client";

import { useEffect } from "react";
import { redactSensitiveText, isProductionLogging } from "@/lib/security/redact";

/**
 * Last-resort boundary: only renders if `src/app/layout.tsx` (the ROOT
 * layout) itself throws while rendering - something `src/app/error.tsx`
 * cannot catch, since that boundary is nested INSIDE the root layout and
 * would be unmounted along with it. Per Next.js's documented
 * requirement, this file REPLACES the root layout entirely when active,
 * so it must render its own complete `<html>`/`<body>` - it cannot
 * assume `globals.css`, the Manrope/DM Sans font loaders, or
 * `MotionProvider` from the real root layout are available, since the
 * very thing that may have failed is that layout itself. Deliberately
 * plain inline styles only, no Tailwind utility classes and no
 * dependency on this project's design-token CSS variables - all of
 * which are only guaranteed to exist once the real root layout has
 * successfully rendered, which this file exists specifically to handle
 * the case where it hasn't.
 */
export default function GlobalError({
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
      "[app] fatal root-layout error",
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
    <html lang="en">
      <body
        style={{
          margin: 0,
          minHeight: "100vh",
          display: "flex",
          flexDirection: "column",
          alignItems: "center",
          justifyContent: "center",
          padding: "24px",
          textAlign: "center",
          fontFamily:
            "-apple-system, BlinkMacSystemFont, Segoe UI, Roboto, Helvetica, Arial, sans-serif",
          backgroundColor: "#F1F4F2",
          color: "#192321",
        }}
      >
        <h1 style={{ fontSize: "1.5rem", fontWeight: 700, margin: 0 }}>
          StudyNest hit an unexpected problem
        </h1>
        <p style={{ marginTop: "12px", color: "#4A544F", maxWidth: "32rem" }}>
          Something went wrong while loading the application. Please try again.
        </p>
        <button
          type="button"
          onClick={() => reset()}
          style={{
            marginTop: "24px",
            padding: "12px 24px",
            borderRadius: "8px",
            border: "none",
            backgroundColor: "#163D36",
            color: "#FFFFFF",
            fontWeight: 600,
            cursor: "pointer",
          }}
        >
          Try again
        </button>
      </body>
    </html>
  );
}
