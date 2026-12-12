import type { NextConfig } from "next";

const isDev = process.env.NODE_ENV === "development";

const CONTENT_SECURITY_POLICY = [
  "default-src 'self'",
  "base-uri 'self'",
  "form-action 'self'",
  "frame-ancestors 'none'",
  "object-src 'none'",
  [
    "script-src 'self' 'unsafe-inline' https://cdn.botpress.cloud https://files.bpcontent.cloud",
    isDev ? "'unsafe-eval'" : "",
  ]
    .filter(Boolean)
    .join(" "),
  "style-src 'self' 'unsafe-inline' https://cdn.botpress.cloud",
  "img-src 'self' data: blob: https://upload.fs.fr https://avatars.githubusercontent.com https://s3.z1storage.com https://*.s3.z1storage.com https://*.r2.dev https://cdn.botpress.cloud https://files.bpcontent.cloud",
  "font-src 'self' data:",
  "connect-src 'self' https://mai.val.run https://mai.instatus.com https://cdn.botpress.cloud https://files.bpcontent.cloud https://*.botpress.cloud wss://*.botpress.cloud",
  "frame-src 'self' https://www.youtube.com https://www.youtube-nocookie.com https://cdn.botpress.cloud",
  "worker-src 'self' blob:",
].join("; ");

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
      { protocol: "https", hostname: "upload.fs.fr", pathname: "/*" },
      { protocol: "https", hostname: "avatars.githubusercontent.com", pathname: "/u/**" },
      { protocol: "https", hostname: "s3.z1storage.com", pathname: "/*/**" },
      { protocol: "https", hostname: "*.s3.z1storage.com", pathname: "/**" },
      { protocol: "https", hostname: "*.r2.dev", pathname: "/**" },
    ],
    formats: ["image/avif", "image/webp"],
  },
  async headers() {
    return [
      {
        source: "/(.*)",
        headers: [
          { key: "Content-Security-Policy", value: CONTENT_SECURITY_POLICY },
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
