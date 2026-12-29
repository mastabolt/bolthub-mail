import type { NextConfig } from "next"

const isDev = process.env.NODE_ENV !== "production"

/**
 * Page CSP (with a per-request script nonce) is set in `src/proxy.ts`. API
 * routes skip the proxy, so they get this static policy without any inline
 * script allowance.
 */
const apiCsp = [
  "default-src 'self'",
  "script-src 'self'",
  "style-src 'self' 'unsafe-inline'",
  "img-src 'self' data: blob: https:",
  "font-src 'self' data:",
  "frame-ancestors 'none'",
  "object-src 'none'",
  "base-uri 'self'",
  "form-action 'self'",
].join("; ")

const securityHeaders = [
  { key: "X-Content-Type-Options", value: "nosniff" },
  { key: "Referrer-Policy", value: "strict-origin-when-cross-origin" },
  { key: "Permissions-Policy", value: "camera=(), microphone=(), geolocation=(), browsing-topics=()" },
  { key: "Cross-Origin-Opener-Policy", value: "same-origin" },
  ...(isDev ? [] : [{ key: "Strict-Transport-Security", value: "max-age=63072000; includeSubDomains" }]),
]

const nextConfig: NextConfig = {
  output: "standalone",
  poweredByHeader: false,
  // Allow testing the dev server via 127.0.0.1 in addition to localhost
  allowedDevOrigins: ["127.0.0.1"],
  reactStrictMode: true,
  serverExternalPackages: ["imapflow", "mailparser", "nodemailer", "sanitize-html", "postgres"],
  // next/image isn't used; without optimization `/_next/image` can't be abused as an open image proxy
  images: { unoptimized: true },
  experimental: {
    serverActions: { bodySizeLimit: "30mb" },
  },
  async headers() {
    return [
      { source: "/:path*", headers: securityHeaders },
      // Keep every route except the explicitly integrated workspace and ticket exchange unframeable.
      { source: "/((?!w/bolthub(?:/|$)|api/bolthub/sso/consume$).*)", headers: [{ key: "X-Frame-Options", value: "DENY" }] },
      { source: "/api/:path*", headers: [{ key: "Content-Security-Policy", value: apiCsp }] },
      { source: "/api/bolthub/sso/consume", headers: [{ key: "Content-Security-Policy", value: apiCsp.replace("frame-ancestors 'none'", "frame-ancestors https://bolthub.net https://www.bolthub.net") }] },
      // Only the self-hosted PDF parser worker may compile its packaged WASM decoders.
      // The application and email-body CSP stay unchanged.
      { source: "/pdf-preview-v6-5-438/pdf.worker.min.mjs", headers: [{ key: "Content-Security-Policy", value: "default-src 'none'; script-src 'self' 'wasm-unsafe-eval'; connect-src 'self'; worker-src 'none'; object-src 'none'" }] },
      // Downloaded attachments / inline previews: never run scripts in our origin.
      {
        source: "/api/w/:slug/attachments/:id",
        headers: [
          {
            key: "Content-Security-Policy",
            value: "sandbox allow-downloads allow-popups; default-src 'none'; img-src 'self' data:; style-src 'unsafe-inline'; object-src 'self'",
          },
        ],
      },
    ]
  },
}

export default nextConfig
