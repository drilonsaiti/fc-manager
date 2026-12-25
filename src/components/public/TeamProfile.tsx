"use client";
import type { PublicMatchRow, PublicTeamRow } from "@/components/public/TeamDiscovery";
import { useSyncExternalStore } from "react";
import Link from "next/link";
import { useT } from "@/i18n";
import { safeImageUrl } from "@/lib/utils/safeImageUrl";
import { shortDate } from "@/lib/utils/datetime";
import Image from "next/image";

const noop = () => () => {};
/**
 * Kick-off in the visitor's own time zone and language. The server does not know either (it
 * would print its own clock, usually UTC), so it renders the plain date and the browser fills
 * in the local time once the page is live. This also avoids a hydration mismatch.
 */
function LocalKickoff({ iso, locale }: { iso: string; locale: string }) {
  const inBrowser = useSyncExternalStore(noop, () => true, () => false);
  return <time dateTime={iso}>{inBrowser ? shortDate(new Date(iso), locale) : iso.slice(0, 10)}</time>;
}

export function TeamProfile({ profile, matches }: { profile: PublicTeamRow; matches: PublicMatchRow[] }) {
  const { t, locale } = useT();
  return <>
    <Link href="/teams" className="text-sm text-pitch-400 underline">← {t("pub.title")}</Link>
    <header className="surface p-5 sm:p-7 space-y-3">
      <p className="text-xs uppercase tracking-widest text-pitch-400">{t("pub.profile")}</p>
      {safeImageUrl(profile.logoUrl) && <Image src={safeImageUrl(profile.logoUrl)!} alt="" width={88} height={88} unoptimized referrerPolicy="no-referrer" onError={(event) => { event.currentTarget.style.display = "none"; }} className="w-20 h-20 rounded-full object-cover bg-white/10" />}
      <h1 className="font-display text-4xl sm:text-5xl">{profile.name}</h1>
      <p className="text-pitch-300">{profile.city}{profile.level ? ` · ${t(`level.${profile.level}` as "level.any")}` : ""}</p>
      {profile.bio && <p className="max-w-2xl text-sm text-pitch-200 whitespace-pre-wrap">{profile.bio}</p>}
      <div className="flex flex-wrap gap-2">{profile.formats.map((format) => <span key={format} className="rounded-full bg-white/10 px-3 py-1 text-xs">{t(`fmt.${format}` as "fmt.11v11")}</span>)}</div>
      {profile.rosterCount != null && <p className="text-sm text-pitch-300">{t("pub.squadCount", { count: profile.rosterCount })}</p>}
      {profile.contactPreference && <p className="text-xs text-pitch-400">{t("pub.contact")}: {t(`s.contact.${profile.contactPreference}` as "s.contact.in_app")}</p>}
    </header>
    {matches.length > 0 && <section className="space-y-3"><h2 className="font-display text-2xl">{t("pub.matches")}</h2>
      <div className="surface divide-y divide-white/5">{matches.map((m) => <div key={m.matchId} className="px-4 py-3 flex flex-wrap gap-2 text-sm">
        <LocalKickoff iso={m.kickoff} locale={locale} />
        <span>{m.opponent}</span><span className="text-pitch-400">{m.venue} · {t(`fmt.${m.format}` as "fmt.11v11")}</span>
      </div>)}</div>
    </section>}
  </>;
}
