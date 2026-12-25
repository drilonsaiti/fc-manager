import type { Metadata } from "next";
import { cache } from "react";
import { notFound } from "next/navigation";
import { serviceClient } from "@/lib/supabase/server";
import { logFailure } from "@/lib/public/log";
import { TeamProfile } from "@/components/public/TeamProfile";
import type { PublicMatchRow, PublicTeamRow } from "@/components/public/TeamDiscovery";
import { PUBLIC_DISCOVERY_ENABLED } from "@/lib/config/features";

export const dynamic = "force-dynamic";
type Props = { params: Promise<{ slug: string }> };

// Used by both the page and its metadata: cache() makes that one database round trip per request, not two.
const load = cache(async (slug: string) => {
  // Slugs are lower-case letters, digits and hyphens; anything else cannot exist.
  if (!PUBLIC_DISCOVERY_ENABLED || !/^[a-z0-9-]{1,100}$/i.test(slug)) return null;
  const db = serviceClient();
  const [profileResult, scheduleResult] = await Promise.all([
    db.rpc("public_team_profile", { p_slug: slug }),
    db.rpc("public_team_schedule", { p_slug: slug }),
  ]);
  // A database outage is an error page, not "team not found": search engines drop pages that say 404.
  if (profileResult.error) { logFailure("team page", profileResult.error); throw new Error("Team page unavailable"); }
  if (!profileResult.data) return null;
  return { profile: profileResult.data as PublicTeamRow, schedule: (scheduleResult.data ?? []) as PublicMatchRow[] };
});

export async function generateMetadata({ params }: Props): Promise<Metadata> {
  const { slug } = await params;
  const data = await load(slug);
  return data ? { title: data.profile.name, description: data.profile.bio || `${data.profile.name} · ${data.profile.city}` } : { title: "Team not found" };
}

export default async function TeamPage({ params }: Props) {
  const { slug } = await params;
  const data = await load(slug);
  if (!data) notFound();
  return <main className="mx-auto max-w-4xl px-4 py-10 space-y-6">
    <TeamProfile profile={data.profile} matches={data.schedule} />
  </main>;
}
