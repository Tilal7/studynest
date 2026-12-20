"use client";

import { useEffect } from "react";

/**
 * Wraps protected page content. If the browser restores this page from
 * the back-forward cache (bfcache) - e.g. a user logs out, then
 * presses Back - `pageshow` fires with `persisted: true` instead of
 * the page re-requesting from the server. A `Cache-Control: no-store`
 * header (set in proxy.ts) stops this in most cases, but isn't
 * guaranteed across every browser, so this is the second, authoritative
 * layer: force a full reload, which re-runs the server component and
 * its requireUser()/requireRole() check against the current session.
 *
 * `reload()` itself still takes a round trip, and the restored bfcache
 * snapshot is already on screen the instant `pageshow` fires - so
 * calling `reload()` alone leaves a window where stale protected
 * content is visible before the fresh response replaces it. To close
 * that, `pagehide` (which fires right before the page would be
 * snapshotted into the bfcache) hides the whole document synchronously.
 * That hidden state becomes part of the cached snapshot itself, so the
 * next time it's restored it is already invisible before any script
 * runs - there is nothing left to flash.
 *
 * See docs/AUTH.md "Browser Back and caching behaviour".
 */
export function ProtectedContentGuard({ children }: { children: React.ReactNode }) {
  useEffect(() => {
    function handlePageHide(event: PageTransitionEvent) {
      if (event.persisted) {
        document.documentElement.style.visibility = "hidden";
      }
    }
    function handlePageShow(event: PageTransitionEvent) {
      if (event.persisted) {
        window.location.reload();
      } else {
        document.documentElement.style.visibility = "";
      }
    }
    window.addEventListener("pagehide", handlePageHide);
    window.addEventListener("pageshow", handlePageShow);
    return () => {
      window.removeEventListener("pagehide", handlePageHide);
      window.removeEventListener("pageshow", handlePageShow);
    };
  }, []);

  return <>{children}</>;
}
