import type { MetadataRoute } from "next";

/**
 * Only the landing page and the public team directory are meant for search engines.
 * Player links (/a/...) are deliberately NOT listed here: they are kept out of search results
 * with an X-Robots-Tag header (see next.config.ts), which a crawler can only see if it is
 * allowed to fetch the page.
 */
export default function robots(): MetadataRoute.Robots {
  const base = process.env.NEXT_PUBLIC_SITE_URL || "https://fc-manager-psi.vercel.app";
  return {
    rules: [{ userAgent: "*", allow: "/", disallow: ["/api/", "/dashboard", "/matches", "/players", "/trainings", "/challenges", "/stats", "/settings"] }],
    sitemap: `${base}/sitemap.xml`,
  };
}
