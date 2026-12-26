import type { NextConfig } from "next";

const dev = process.env.NODE_ENV === "development";

/** Where the browser talks to Supabase: this project only when the address is known at build time. */
function supabaseOrigins(): string {
  try {
    const { origin, protocol, host } = new URL(process.env.NEXT_PUBLIC_SUPABASE_URL ?? "");
    return `${origin} ${protocol === "http:" ? "ws" : "wss"}://${host}`;
  } catch { return "https://*.supabase.co wss://*.supabase.co"; }
}

/**
 * Content Security Policy: a second line of defence, should someone ever get code into a page. The
 * session lives in the browser's storage, so scripts from elsewhere are refused and requests go only
 * to this site and Supabase. Two openings remain on purpose. Inline scripts: Next.js starts its
 * pages with them, and forbidding them would mean rendering every page per request. Images from any
 * https address: that is where team logos live. Turnstile is the optional CAPTCHA.
 */
const turnstile = "https://challenges.cloudflare.com";
const csp = [
  "default-src 'self'",
  `script-src 'self' 'unsafe-inline'${dev ? " 'unsafe-eval'" : ""} ${turnstile}`,
  "style-src 'self' 'unsafe-inline'",
  "img-src 'self' data: blob: https:",
  "font-src 'self' data:",
  `connect-src 'self' ${supabaseOrigins()} ${turnstile}${dev ? " ws:" : ""}`,
  `frame-src ${turnstile}`,
  "worker-src 'self' blob:",
  "manifest-src 'self'",
  "frame-ancestors 'none'", "base-uri 'self'", "form-action 'self'", "object-src 'none'",
].join("; ");

const securityHeaders = [
  { key: "Content-Security-Policy", value: csp },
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
      // Player links carry a secret in the URL (the event token): never leak it, not even the path.
      // They also list the squad's names, so search engines must never index one that leaks.
      // (noindex only works if crawlers may fetch the page, so /a/ is not blocked in robots.txt.)
      { source: "/a/:token*", headers: [{ key: "Referrer-Policy", value: "no-referrer" }, noIndex] },
      { source: "/me", headers: [{ key: "Referrer-Policy", value: "no-referrer" }, noIndex] },
      // Browsers must always ask for the newest version of the reminder script.
      { source: "/sw.js", headers: [{ key: "Cache-Control", value: "no-cache" }] },
      // The signed-in app and the API have nothing for search engines either.
      ...["api", "login", "dashboard", "matches", "players", "trainings", "challenges", "stats", "settings"]
        .map((section) => ({ source: `/${section}/:path*`, headers: [noIndex] })),
    ];
  },
};

export default nextConfig;
