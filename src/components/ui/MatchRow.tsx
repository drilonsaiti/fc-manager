import Link from "next/link";
import { ChevronRight } from "lucide-react";
import { Badge } from "./Badge";
import { DateTile } from "./DateTile";
import { resultLetter } from "@/features/stats/aggregate";
import { formatTime } from "@/i18n/dates";
import { cn } from "@/lib/utils/cn";
import { useT } from "@/i18n";
import type { Match } from "@/types";

const RESULT = { W: "bg-yes/15 text-yes", D: "bg-chalk/10 text-chalk", L: "bg-no/15 text-no" } as const;

/** One match in a list. The rows share one panel; put them inside <MatchList>. */
export function MatchRow({ match, next = false }: { match: Match; next?: boolean }) {
  const { t } = useT();
  const r = match.status === "final" ? resultLetter(match) : null;
  const details = [match.isHome ? t("f.home") : t("f.away"), match.venue].filter(Boolean).join(", ");
  return (
    <li>
      <Link href={`/matches/${match.id}`} className={cn("group flex items-center gap-3 sm:gap-5 px-3 sm:px-5 py-3.5 hover:bg-chalk/[.04] transition-colors")}>
        <DateTile date={match.kickoff} tone={match.status === "cancelled" ? "off" : next ? "next" : "quiet"} />
        <span className="flex-1 min-w-0">
          <span className={cn("block font-semibold text-[15px] sm:text-base leading-snug [overflow-wrap:anywhere]", match.status === "cancelled" && "line-through text-muted")}>{match.opponent}</span>
          <span className="block mt-0.5 text-[13px] text-soft leading-snug"><span>{formatTime(match.kickoff)}</span><span className="text-muted"> {details}</span></span>
        </span>
        {r && <span className={cn("font-display font-semibold text-lg tabular-nums px-2.5 py-1 rounded-lg whitespace-nowrap", RESULT[r])}>{match.ourScore}–{match.theirScore}</span>}
        {match.status === "live" && <Badge variant="live">{t("c.live")}</Badge>}
        {match.status === "cancelled" && <Badge>{t("c.cancelled")}</Badge>}
        <ChevronRight className="w-4 h-4 text-muted shrink-0 max-sm:hidden group-hover:text-chalk" aria-hidden />
      </Link>
    </li>
  );
}

export function MatchList({ children }: { children: React.ReactNode }) {
  return <ul className="surface divide-y divide-line overflow-hidden">{children}</ul>;
}
