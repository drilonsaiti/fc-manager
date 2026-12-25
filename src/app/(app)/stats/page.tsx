"use client";
import { BarChart3 } from "lucide-react";
import { useAuth } from "@/contexts/AuthContext";
import { useMatches, usePlayers, useSeasonStats } from "@/hooks/data";
import { buildSeasonTable, buildTeamSummary } from "@/features/stats/aggregate";
import { EmptyState } from "@/components/ui/EmptyState";
import { CardIcon } from "@/components/ui/EventIcon";
import { ListSkeleton } from "@/components/ui/LoadingSpinner";
import { PageHeader } from "@/components/ui/PageHeader";
import { cn } from "@/lib/utils/cn";
import { useT } from "@/i18n";

export default function StatsPage() {
  const { t } = useT();
  const { team, season, seasons, setSeasonId } = useAuth();
  const { matches, loading: lm } = useMatches(team?.id, season?.id);
  const { players, loading: lp } = usePlayers(team?.id);
  const { data, loading: ls } = useSeasonStats(team?.id, season?.id);

  if (lm || lp || ls) return <ListSkeleton />;

  const team_ = buildTeamSummary(matches);
  const rows = buildSeasonTable({
    players, stats: data?.stats ?? [], attended: data?.training.attended ?? new Map(),
    trainingsHeld: data?.training.held ?? 0, matchesPlayed: team_.played,
  });

  const record = [
    { key: "W", n: team_.wins, label: t("st.W"), bar: "bg-yes" }, { key: "D", n: team_.draws, label: t("st.D"), bar: "bg-chalk/40" }, { key: "L", n: team_.losses, label: t("st.L"), bar: "bg-no" },
  ];
  /** Zeros step back, so the numbers that say something stand out. */
  const num = (n: number, strong = false) => <td className={cn("px-2.5 py-3", n === 0 ? "text-muted/70" : strong && "font-semibold text-card")}>{n}</td>;

  return (
    <div className="space-y-6">
      <PageHeader title={t("st.title")} actions={seasons.length > 1 && (
        <select className="input-field !w-auto" aria-label={t("st.season")} value={season?.id} onChange={(e) => setSeasonId(e.target.value)}>
          {seasons.map((s) => <option key={s.id} value={s.id}>{s.name}</option>)}
        </select>
      )} />

      {team_.played === 0 && (rows.every((r) => r.trainingsAttended === 0)) ? (
        <EmptyState icon={BarChart3} title={t("st.empty")} description={t("st.emptyHelp")} />
      ) : (
        <>
          <section className="surface p-5 sm:p-6">
            <div className="flex flex-wrap items-end justify-between gap-x-10 gap-y-4">
              <dl className="flex gap-7 sm:gap-10 font-display tabular-nums">
                {[{ key: "P", n: team_.played, label: t("st.P") }, ...record].map(({ key, n, label }) => (
                  <div key={key} className="flex flex-col-reverse"><dt className="mt-1.5 font-sans text-[13px] text-soft">{label}</dt><dd className="font-semibold text-4xl leading-none">{n}</dd></div>
                ))}
              </dl>
              <p className="text-[15px] text-soft">{t("st.goalsLine", { gf: team_.goalsFor, ga: team_.goalsAgainst, pts: team_.points })}</p>
            </div>
            {team_.played > 0 && <div className="mt-5 flex gap-1 h-2" aria-hidden>{record.filter((r) => r.n > 0).map((r) => <span key={r.key} className={cn("rounded-full", r.bar)} style={{ flexGrow: r.n }} />)}</div>}
          </section>

          {/* Goals and assists come first: on a phone those are the columns you see without scrolling. The name stays put. */}
          <div role="region" aria-label={t("st.title")} tabIndex={0} className="surface relative overflow-x-auto overscroll-x-contain">
            <table className="w-full text-sm">
              <thead className="text-[13px] text-muted">
                <tr className="text-right [&>th]:font-medium [&>th]:px-2.5 [&>th]:py-3">
                  <th scope="col" className="text-left !pl-4 sticky left-0 bg-panel z-10">{t("st.player")}</th>
                  <th scope="col"><abbr className="no-underline" title={t("st.gTip")}>{t("st.g")}</abbr></th>
                  <th scope="col"><abbr className="no-underline" title={t("st.aTip")}>{t("st.a")}</abbr></th>
                  <th scope="col"><abbr className="no-underline" title={t("st.appTip")}>{t("st.app")}</abbr></th>
                  <th scope="col"><abbr className="no-underline" title={t("st.minTip")}>{t("st.min")}</abbr></th>
                  <th scope="col" title={t("st.yTip")}><CardIcon color="yellow" className="align-middle" /><span className="sr-only">{t("st.yTip")}</span></th>
                  <th scope="col" title={t("st.rTip")}><CardIcon color="red" className="align-middle" /><span className="sr-only">{t("st.rTip")}</span></th>
                  <th scope="col" className="!pr-4"><abbr className="no-underline" title={t("st.trainTip")}>{t("st.train")}</abbr></th>
                </tr>
              </thead>
              <tbody className="divide-y divide-line">
                {rows.map((r) => (
                  <tr key={r.playerId} className="text-right tabular-nums">
                    <th scope="row" className="text-left font-medium pl-4 pr-2 py-3 sticky left-0 bg-panel z-10 min-w-36 max-w-44 sm:max-w-none leading-snug">{r.name}{!r.active && <span className="text-muted text-xs font-normal"> {t("st.archived")}</span>}</th>
                    {num(r.goals, true)}{num(r.assists, true)}{num(r.appearances)}{num(r.minutes)}{num(r.yellow)}{num(r.red)}
                    <td className="pl-2.5 pr-4 py-3 text-soft">{r.attendancePct == null ? "–" : `${r.attendancePct}%`}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
          <p className="text-[13px] text-muted">{t("st.footnote")}</p>
        </>
      )}
    </div>
  );
}
