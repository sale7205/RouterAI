/**
 * Headers that do not vary per request live here; the per-request
 * Content-Security-Policy (which needs a fresh nonce) is set in middleware.
 */
const securityHeaders = [
  { key: "X-Content-Type-Options", value: "nosniff" },
  // Belt and braces with the CSP's frame-ancestors, for older browsers.
  { key: "X-Frame-Options", value: "DENY" },
  { key: "Referrer-Policy", value: "no-referrer" },
  {
    key: "Permissions-Policy",
    value: "camera=(), microphone=(), geolocation=(), payment=(), usb=()",
  },
  { key: "Cross-Origin-Opener-Policy", value: "same-origin" },
  { key: "Cross-Origin-Resource-Policy", value: "same-origin" },
  // Ignored over plain http, so it is safe to send in local development too.
  {
    key: "Strict-Transport-Security",
    value: "max-age=31536000; includeSubDomains",
  },
];

/** @type {import('next').NextConfig} */
const nextConfig = {
  // Only Vercel can serve the browser challenge. Expose just the build flag.
  env: {
    NEXT_PUBLIC_ROUTER_BOTID:
      process.env.VERCEL === "1" && process.env.BOTID?.trim().toLowerCase() !== "off"
        ? "on"
        : "off",
  },
  reactStrictMode: true,
  // Do not advertise the framework and version to scanners.
  poweredByHeader: false,
  async headers() {
    return [{ source: "/:path*", headers: securityHeaders }];
  },
};

export default nextConfig;
