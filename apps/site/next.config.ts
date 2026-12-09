import type { NextConfig } from "next";

const nextConfig: NextConfig = {
  turbopack: {
    root: process.cwd(),
  },
  poweredByHeader: false,
  compress: true,
  reactStrictMode: true,
  compiler: {
    removeConsole: process.env.NODE_ENV === "production" ? { exclude: ["error", "warn"] } : false,
  },
  experimental: {
    optimizePackageImports: [
      "@mdevs/icons",
      "recharts",
      "motion",
      "react-use",
      "cmdk"
    ],
  },
  images: {
    minimumCacheTTL: 2592000, // 30 jours de cache
    remotePatterns: [
      { protocol: "https", hostname: "upload.fs.fr" },
      { protocol: "https", hostname: "files.bpcontent.cloud" },
      { protocol: "https", hostname: "mai.instatus.com" },
      { protocol: "https", hostname: "openrouter.ai" },
      { protocol: "https", hostname: "avatars.githubusercontent.com" },
      { protocol: "https", hostname: "s3.z1storage.com" },
      { protocol: "https", hostname: "*.s3.z1storage.com" },
      { protocol: "https", hostname: "*.z1storage.com" },
    ],
    formats: ["image/avif", "image/webp"],
  },
  async headers() {
    return [
      {
        source: "/(.*)",
        headers: [
          { key: "X-Content-Type-Options", value: "nosniff" },
          { key: "X-Frame-Options", value: "DENY" },
          { key: "Referrer-Policy", value: "strict-origin-when-cross-origin" },
          // Aligné sur `lib/security/headers.ts` de l'application hôte : les
          // mêmes capacités ouvertes, les mêmes fermées.
          {
            key: "Permissions-Policy",
            value:
              "accelerometer=(), autoplay=(self), camera=(self), clipboard-write=(self), display-capture=(), encrypted-media=(self), fullscreen=(self), geolocation=(), gyroscope=(), magnetometer=(), microphone=(self), midi=(), payment=(), picture-in-picture=(self), publickey-credentials-get=(self), screen-wake-lock=(self), serial=(), usb=(), xr-spatial-tracking=()",
          },
          { key: "Strict-Transport-Security", value: "max-age=63072000; includeSubDomains; preload" },
          { key: "Cross-Origin-Opener-Policy", value: "same-origin-allow-popups" },
          { key: "Cross-Origin-Resource-Policy", value: "same-origin" },
        ],
      },
    ];
  },
};

export default nextConfig;
