import type { NextConfig } from "next";

/**
 * Headers that are safe for every page. The CSP only sets directives that do not depend on
 * script/style sources (so Next.js inline bootstrapping keeps working): no framing, no
 * <base> hijacking, forms post only to this site, no plugins.
 */
const securityHeaders = [
  { key: "Content-Security-Policy", value: "frame-ancestors 'none'; base-uri 'self'; form-action 'self'; object-src 'none'" },
  { key: "X-Frame-Options", value: "DENY" },
  { key: "X-Content-Type-Options", value: "nosniff" },
  { key: "Referrer-Policy", value: "strict-origin-when-cross-origin" },
  { key: "Permissions-Policy", value: "camera=(), microphone=(), geolocation=(), payment=(), usb=()" },
  { key: "Strict-Transport-Security", value: "max-age=63072000; includeSubDomains" },
];

const noIndex = { key: "X-Robots-Tag", value: "noindex, nofollow" };

const nextConfig: NextConfig = {
  poweredByHeader: false,
  async headers() {
    return [
      { source: "/:path*", headers: securityHeaders },
      // Player links carry a secret in the URL (?p=<code>): never leak it, not even the path.
      // They also list the squad's names, so search engines must never index one that leaks.
      // (noindex only works if crawlers may fetch the page, so /a/ is not blocked in robots.txt.)
      { source: "/a/:token*", headers: [{ key: "Referrer-Policy", value: "no-referrer" }, noIndex] },
      // The signed-in app and the API have nothing for search engines either.
      ...["api", "login", "dashboard", "matches", "players", "trainings", "challenges", "stats", "settings"]
        .map((section) => ({ source: `/${section}/:path*`, headers: [noIndex] })),
    ];
  },
};

export default nextConfig;
