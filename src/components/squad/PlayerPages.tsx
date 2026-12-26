"use client";
import { Copy, Link2, MessageCircle } from "lucide-react";
import { buildHomeLinksText, buildHomeUrl, needsPrefix, whatsappUrl } from "@/features/availability/logic";
import { useT } from "@/i18n";
import { formatDay } from "@/i18n/dates";
import type { Player, Team } from "@/types";

/** Everyone's link to their own page: to copy, or to send on WhatsApp. Shows who has opened theirs. */
export function PlayerPages({ team, players, onCopy }: { team: Team; players: Player[]; onCopy: (text: string, done: string) => void }) {
  const { t, locale } = useT();
  const origin = window.location.origin;
  const url = (p: Player) => buildHomeUrl(origin, p.accessCode);
  return (
    <div className="space-y-4">
      <p className="text-sm text-soft">{t("p.pagesHelp")}</p>
      <button className="btn-primary w-full" onClick={() => onCopy(buildHomeLinksText(team.name, players.map((p) => ({ name: p.name, url: url(p) }))), t("av.copiedPersonal", { n: players.length }))}>
        <Copy className="w-4 h-4" aria-hidden />{t("p.pagesCopyAll")}
      </button>
      {!team.phonePrefix && players.some((p) => needsPrefix(p.phone)) && <p className="text-[13px] text-soft">{t("av.waPrefix")}</p>}
      <ul className="divide-y divide-line">
        {players.map((p) => {
          const text = `${t("p.pageMsg", { team: team.name })}\n${url(p)}`, wa = whatsappUrl(p.phone, text, team.phonePrefix);
          return (
            <li key={p.id} className="flex items-center gap-2 py-2">
              <span className="flex-1 min-w-0">
                <span className="block text-[15px] leading-snug [overflow-wrap:anywhere]">{p.name}</span>
                <span className={p.homeSeenAt ? "block text-[13px] text-yes" : "block text-[13px] text-muted"}>{p.homeSeenAt ? t("p.seen", { date: formatDay(p.homeSeenAt, locale) }) : t("p.unseen")}</span>
              </span>
              {wa && <a href={wa} target="_blank" rel="noopener noreferrer" aria-label={t("av.whatsapp", { name: p.name })} className="btn-icon border border-line"><MessageCircle className="w-4 h-4" aria-hidden /></a>}
              <button aria-label={t("av.copyOne", { name: p.name })} onClick={() => onCopy(text, t("av.copiedOne", { name: p.name }))} className="btn-icon border border-line"><Link2 className="w-4 h-4" aria-hidden /></button>
            </li>
          );
        })}
      </ul>
    </div>
  );
}
