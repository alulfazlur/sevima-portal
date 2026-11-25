import type { NextConfig } from "next";

const nextConfig: NextConfig = {
  // The e2e build goes to its own folder so it does not overwrite the dev server's `.next`.
  distDir: process.env.NEXT_DIST_DIR || ".next",
  // This application is almost entirely per-user (session + per-institution data),
  // so we do not use Cache Components / partial prefetching.
  // See DECISIONS.md.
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
