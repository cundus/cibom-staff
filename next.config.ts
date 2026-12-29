import type { NextConfig } from "next";

const nextConfig: NextConfig = {
  // Authenticated pages and the POS are request-time specific. Disabling
  // Cache Components keeps every protected route dynamic without extra
  // Suspense plumbing around cookies and database reads.
  cacheComponents: false,
  serverExternalPackages: ["pg"],
  // Header keamanan dasar untuk semua halaman dan API. CSP belum dipasang:
  // perlu nonce untuk script inline Next, dikerjakan terpisah. Kamera dan
  // lokasi hanya untuk halaman sendiri (absen shift).
  async headers() {
    return [
      {
        source: "/(.*)",
        headers: [
          { key: "X-Frame-Options", value: "DENY" },
          { key: "X-Content-Type-Options", value: "nosniff" },
          { key: "Referrer-Policy", value: "strict-origin-when-cross-origin" },
          {
            key: "Strict-Transport-Security",
            value: "max-age=31536000; includeSubDomains",
          },
          {
            key: "Permissions-Policy",
            value: "camera=(self), microphone=(), geolocation=(self)",
          },
        ],
      },
    ];
  },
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
