import type { NextConfig } from "next";

const nextConfig: NextConfig = {
  // Disable Next.js's automatic AGENTS.md generation — StudyNest keeps
  // its own developer documentation in docs/DEVELOPMENT.md instead.
  agentRules: false,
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
