import type { MetadataRoute } from "next";
import { unstable_cache } from "next/cache";
import { serviceClient } from "@/lib/supabase/server";
import { PUBLIC_DISCOVERY_ENABLED } from "@/lib/config/features";
import { logFailure } from "@/lib/public/log";

export const dynamic = "force-dynamic";
const PAGE = 100, MAX_TEAMS = 5000;

/** Read once an hour at most: robots fetch the sitemap often, and it walks the whole directory. */
const publicSlugs = unstable_cache(async (): Promise<string[]> => {
  const slugs: string[] = [];
  for (let offset = 0; offset < MAX_TEAMS; offset += PAGE) {
    const { data, error } = await serviceClient().rpc("public_team_directory", { p_limit: PAGE, p_offset: offset });
    if (error) throw new Error(error.message); // a thrown error is not cached
    const page = (data ?? []) as { slug: string }[];
    slugs.push(...page.map((team) => team.slug));
    if (page.length < PAGE) break;
  }
  return slugs;
}, ["sitemap-slugs"], { revalidate: 3600 });

export default async function sitemap(): Promise<MetadataRoute.Sitemap> {
  const base = process.env.NEXT_PUBLIC_SITE_URL || "https://fc-manager-psi.vercel.app";
  if (!PUBLIC_DISCOVERY_ENABLED) return [{ url: base, changeFrequency: "weekly", priority: 1 }];
  let slugs: string[] = [];
  try { slugs = await publicSlugs(); } catch (e) { logFailure("sitemap", e); }
  return [
    { url: base, changeFrequency: "weekly", priority: 1 },
    { url: `${base}/teams`, changeFrequency: "daily", priority: 0.8 },
    ...slugs.map((slug) => ({ url: `${base}/teams/${encodeURIComponent(slug)}`, changeFrequency: "weekly" as const, priority: 0.6 })),
  ];
}
