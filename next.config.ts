import type { NextConfig } from "next";

const nextConfig: NextConfig = {
  // Test e2e membangun ke folder sendiri agar tidak menimpa `.next` milik dev server.
  distDir: process.env.NEXT_DIST_DIR || ".next",
  // Aplikasi ini hampir seluruhnya per-user (session + data per institusi),
  // jadi kita tidak memakai Cache Components / partial prefetching.
  // Lihat DECISIONS.md.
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
