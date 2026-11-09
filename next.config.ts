import type { NextConfig } from "next";

const nextConfig: NextConfig = {
  // Authenticated pages and the POS are request-time specific. Disabling
  // Cache Components keeps every protected route dynamic without extra
  // Suspense plumbing around cookies and database reads.
  cacheComponents: false,
  serverExternalPackages: ["pg"],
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
