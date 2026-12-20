"use client";

import { useEffect } from "react";

/**
 * Wraps protected page content. If the browser restores this page from
 * the back-forward cache (bfcache) - e.g. a user logs out, then
 * presses Back - `pageshow` fires with `persisted: true` instead of
 * the page re-requesting from the server. A `Cache-Control: no-store`
 * header (set in middleware.ts) stops this in most cases, but isn't
 * guaranteed across every browser, so this is the second, authoritative
 * layer: force a full reload, which re-runs the server component and
 * its requireUser()/requireRole() check against the current session.
 * See docs/AUTH.md "Browser Back and caching behaviour".
 */
export function ProtectedContentGuard({ children }: { children: React.ReactNode }) {
  useEffect(() => {
    function handlePageShow(event: PageTransitionEvent) {
      if (event.persisted) {
        window.location.reload();
      }
    }
    window.addEventListener("pageshow", handlePageShow);
    return () => window.removeEventListener("pageshow", handlePageShow);
  }, []);

  return <>{children}</>;
}
