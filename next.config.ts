import type { NextConfig } from "next";

const nextConfig: NextConfig = {
  // Disable Next.js's automatic AGENTS.md generation — StudyNest keeps
  // its own developer documentation in docs/DEVELOPMENT.md instead.
  agentRules: false,
  cacheComponents: true,
  partialPrefetching: true,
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
