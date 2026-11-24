import type { NextConfig } from "next";

const nextConfig: NextConfig = {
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
