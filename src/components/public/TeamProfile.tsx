"use client";
import type { PublicMatchRow, PublicTeamRow } from "@/components/public/TeamDiscovery";
import { useSyncExternalStore } from "react";
import Link from "next/link";
import { useT } from "@/i18n";
import { safeImageUrl } from "@/lib/utils/safeImageUrl";
import { shortDate } from "@/lib/utils/datetime";
import Image from "next/image";
import { ArrowLeft } from "lucide-react";
import { Section } from "@/components/ui/Section";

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
  const logo = safeImageUrl(profile.logoUrl);
  return <>
    <header className="stripes border-b border-line">
      <div className="max-w-4xl mx-auto px-4 sm:px-6 pt-5 pb-8 sm:pb-12">
        <Link href="/teams" className="inline-flex items-center gap-1.5 min-h-10 text-sm text-soft hover:text-chalk"><ArrowLeft className="w-4 h-4" aria-hidden />{t("pub.title")}</Link>
        <div className="mt-6 sm:mt-10 flex flex-wrap items-center gap-x-6 gap-y-4">
          {logo && <Image src={logo} alt="" width={96} height={96} unoptimized referrerPolicy="no-referrer" onError={(event) => { event.currentTarget.style.display = "none"; }} className="w-20 h-20 sm:w-24 sm:h-24 rounded-full object-cover bg-chalk/10" />}
          <div className="min-w-0">
            <h1 className="title text-4xl sm:text-6xl [overflow-wrap:anywhere]">{profile.name}</h1>
            <p className="mt-2.5 text-[15px] text-soft">{[profile.city, profile.level && profile.level !== "any" ? t(`level.${profile.level}` as "level.any") : ""].filter(Boolean).join(", ")}</p>
          </div>
        </div>
      </div>
    </header>
    <div className="max-w-4xl mx-auto px-4 sm:px-6 py-8 sm:py-10 grid gap-10 md:grid-cols-[minmax(0,1fr)_16rem] items-start">
      <div className="space-y-10 min-w-0">
        {profile.bio && <p className="max-w-prose text-[17px] leading-relaxed whitespace-pre-wrap">{profile.bio}</p>}
        {matches.length > 0 && <Section title={t("pub.matches")}>
          <ul className="surface divide-y divide-line">{matches.map((m) => <li key={m.matchId} className="px-4 py-3.5">
            <p className="font-semibold text-[15px]">{m.opponent}</p>
            <p className="mt-0.5 text-[13px] text-soft"><LocalKickoff iso={m.kickoff} locale={locale} /><span className="text-muted"> {[m.venue, t(`fmt.${m.format}` as "fmt.11v11")].filter(Boolean).join(", ")}</span></p>
          </li>)}</ul>
        </Section>}
      </div>
      <dl className="surface p-5 space-y-4 text-[15px]">
        <div><dt className="text-[13px] text-muted mb-1.5">{t("pub.formats")}</dt><dd className="flex flex-wrap gap-1.5">{profile.formats.map((format) => <span key={format} className="rounded-md bg-chalk/10 px-2 py-1 text-[13px] font-medium">{t(`fmt.${format}` as "fmt.11v11")}</span>)}</dd></div>
        {profile.rosterCount != null && <div><dt className="text-[13px] text-muted">{t("nav.squad")}</dt><dd>{t("pub.squadCount", { count: profile.rosterCount })}</dd></div>}
        {profile.contactPreference && <div><dt className="text-[13px] text-muted">{t("pub.contact")}</dt><dd>{t(`s.contact.${profile.contactPreference}` as "s.contact.in_app")}</dd></div>}
      </dl>
    </div>
  </>;
}
