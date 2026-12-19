import type { NextConfig } from "next";

const nextConfig: NextConfig = {
  // Disable Next.js's automatic AGENTS.md generation — StudyNest keeps
  // its own developer documentation in docs/DEVELOPMENT.md instead.
  agentRules: false,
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
