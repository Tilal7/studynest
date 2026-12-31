import type { NextConfig } from "next";

// Day 7 security hardening (docs/SECURITY.md "Security headers" and
// "Content Security Policy"). Applied globally via `headers()` below -
// StudyNest is a same-origin app with no separate API domain, so one
// consistent policy for every page and API response is correct; there
// is no legitimate cross-origin page to carve out an exception for.
//
// script-src/style-src include 'unsafe-inline': Next.js's own RSC
// hydration payload ships as inline <script> tags on every page (not
// something this app's code controls), and several existing components
// use React's `style={{...}}` prop (compiled to an inline `style`
// attribute) for data-driven colors (category accents, progress-bar
// fill widths). A real nonce-based CSP would remove the need for
// 'unsafe-inline' but requires moving nonce generation into `proxy.ts`
// (renamed middleware) and widening its matcher to run on every route,
// which was judged disproportionate to implement and verify safe within
// the remaining time - see docs/SECURITY.md for this honestly-stated
// limitation. This policy still blocks the two things that matter most
// for this app's actual risk profile: loading a REMOTE script/
// stylesheet/font the app didn't ship, and embedding this app in a
// third-party frame (clickjacking) - both fully enforced below.
const CONTENT_SECURITY_POLICY = [
  "default-src 'self'",
  "script-src 'self' 'unsafe-inline'",
  "style-src 'self' 'unsafe-inline'",
  // 'blob:' is required for the cover-upload local preview
  // (URL.createObjectURL, docs/UPLOADS.md) - never for a remote image.
  "img-src 'self' data: blob:",
  "font-src 'self' data:",
  "connect-src 'self'",
  "object-src 'none'",
  "base-uri 'self'",
  "form-action 'self'",
  "frame-ancestors 'none'",
].join("; ");

const SECURITY_HEADERS = [
  { key: "X-Content-Type-Options", value: "nosniff" },
  // Belt-and-braces with `frame-ancestors 'none'` above - CSP's
  // frame-ancestors is the modern mechanism and already covers every
  // CSP-aware browser, but costs nothing to also set explicitly for any
  // older/CSP-unaware client.
  { key: "X-Frame-Options", value: "DENY" },
  { key: "Referrer-Policy", value: "strict-origin-when-cross-origin" },
  // Disables browser capabilities this app never uses - never grants
  // anything beyond the default "same-origin only" the browser already
  // applies, just removes access entirely rather than leaving it at the
  // (looser) default for features with no legitimate use here.
  {
    key: "Permissions-Policy",
    value: "camera=(), microphone=(), geolocation=(), payment=(), usb=()",
  },
  { key: "Content-Security-Policy", value: CONTENT_SECURITY_POLICY },
];

const nextConfig: NextConfig = {
  // Disable Next.js's automatic AGENTS.md generation — StudyNest keeps
  // its own developer documentation in docs/DEVELOPMENT.md instead.
  agentRules: false,
  // Removes the `X-Powered-By: Next.js` response header - no
  // functional purpose, just an unnecessary hint about the stack.
  poweredByHeader: false,
  async headers() {
    return [
      {
        // Every route, pages and API alike - see the module comment
        // above for why one global policy is correct for this app.
        source: "/(.*)",
        headers: SECURITY_HEADERS,
      },
    ];
  },
  experimental: {
    serverActions: {
      // createCourseAction accepts an optional cover image (2 MiB,
      // docs/UPLOADS.md) directly in its FormData. Next's default 1MB
      // Server Action body limit would reject a valid image before it
      // ever reaches processUploadedCoverImage's own, authoritative
      // size check — this only raises the transport ceiling, it does
      // not relax that check.
      bodySizeLimit: "3mb",
    },
  },
  // Cache Components/PPR require every dynamic data access to sit behind
  // a Suspense boundary. The homepage is intentionally fully dynamic -
  // it reads searchParams and queries the database fresh on every
  // request (see docs/ARCHITECTURE.md §11 and docs/QA_REPORT.md for the
  // verified caching behaviour) - so those experimental flags would add
  // Suspense boilerplate without changing what actually gets served.
  turbopack: {
    rules: {
      "*.css": {
        loaders: ["@tailwindcss/turbopack"],
        as: "*.css",
      },
    },
  },
};

export default nextConfig;
