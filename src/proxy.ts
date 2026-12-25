import { NextResponse, type NextRequest } from "next/server";

const SESSION_COOKIE_NAME = "studynest_session";

/**
 * Named `proxy.ts` per Next.js 16's renamed convention (formerly
 * `middleware.ts`). Proxy now runs on the Node.js runtime rather than
 * Edge, but this file deliberately still does not import Prisma or
 * perform a database-backed session check - not because the runtime
 * forbids it, but because docs/AUTH.md commits to a single
 * authoritative place for authorization (requireUser()/requireRole(),
 * called directly in every protected page) rather than splitting that
 * decision across two layers that could drift out of sync. This file
 * does two things only, both safe without a database lookup:
 *
 * 1. Sets Cache-Control: private, no-store on every protected-path
 *    response, as one layer of defence against the browser's
 *    back-forward cache showing stale protected content after logout
 *    (the authoritative layer is ProtectedContentGuard's pageshow
 *    handler, which doesn't depend on any particular browser's cache
 *    header behaviour).
 * 2. Redirects obviously logged-out requests (no session cookie at
 *    all) to /login early, purely as a UX optimisation. Every
 *    protected page still calls requireUser()/requireRole() itself
 *    and is the real authorization check - a request that reaches a
 *    page with a present-but-invalid/expired/forged cookie is caught
 *    there, not here.
 */
export function proxy(request: NextRequest) {
  const hasSessionCookie = request.cookies.has(SESSION_COOKIE_NAME);

  if (!hasSessionCookie) {
    const loginUrl = new URL("/login", request.url);
    const response = NextResponse.redirect(loginUrl);
    response.headers.set("Cache-Control", "private, no-store");
    return response;
  }

  const response = NextResponse.next();
  response.headers.set("Cache-Control", "private, no-store");
  return response;
}

export const config = {
  matcher: ["/dashboard/:path*", "/admin/:path*", "/learn/:path*"],
};
