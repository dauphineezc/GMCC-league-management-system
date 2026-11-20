// Sites allowed to show this app in an iframe (the public WordPress site embeds the schedules).
// Override with a space-separated FRAME_ANCESTORS env var if the site moves.
const frameAncestors =
  process.env.FRAME_ANCESTORS?.trim() ||
  "https://greatermidland.org https://*.greatermidland.org";

const securityHeaders = [
  { key: "Content-Security-Policy", value: `frame-ancestors 'self' ${frameAncestors}` },
  { key: "X-Content-Type-Options", value: "nosniff" },
  { key: "Referrer-Policy", value: "strict-origin-when-cross-origin" },
  { key: "Permissions-Policy", value: "camera=(), microphone=(), geolocation=()" },
];

/** @type {import('next').NextConfig} */
const nextConfig = {
  experimental: {
    serverActions: {
      // Same-host requests are always allowed; this list is only for extra hosts that proxy to the app.
      allowedOrigins: ["localhost:3000"],
    },
  },
  async headers() {
    return [{ source: "/:path*", headers: securityHeaders }];
  },
};

export default nextConfig;
