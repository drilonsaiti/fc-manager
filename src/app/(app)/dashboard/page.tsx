"use client";
import { useMemo, useState } from "react";
import Link from "next/link";
import { ArrowRight, CalendarDays, MapPin } from "lucide-react";
import { useAuth } from "@/contexts/AuthContext";
import { useAvailability, useEvents, useMatches, usePlayers, useTrainings } from "@/hooks/data";
import { buildTeamSummary, resultLetter } from "@/features/stats/aggregate";
import { computeScore, sortEvents } from "@/features/matchday/stats";
import { TodoList } from "@/components/home/TodoList";
import { AvailabilityPanel } from "@/components/availability/AvailabilityPanel";
import { MatchList, MatchRow } from "@/components/ui/MatchRow";
import { DateTile } from "@/components/ui/DateTile";
import { EmptyState } from "@/components/ui/EmptyState";
import { Scoreboard } from "@/components/ui/Scoreboard";
import { Section } from "@/components/ui/Section";
import { SquadStrip } from "@/components/ui/SquadStrip";
import { ListSkeleton } from "@/components/ui/LoadingSpinner";
import { formatDay, formatTime } from "@/i18n/dates";
import { cn } from "@/lib/utils/cn";
import { trDyn, useT } from "@/i18n";
import type { Match, Player } from "@/types";

const RESULT = { W: "bg-yes text-ink", D: "bg-chalk/15 text-chalk", L: "bg-no text-ink" } as const;

export default function DashboardPage() {
  const { t } = useT();
  const { team, season, canManage } = useAuth();
  const { matches, loading, mutate } = useMatches(team?.id, season?.id);
  const { players } = usePlayers(team?.id);
  const { trainings } = useTrainings(team?.id, season?.id);
  const [now] = useState(() => Date.now());

  if (loading) return <ListSkeleton />;
  const coming = matches.filter((m) => m.status === "live" || (m.status === "scheduled" && m.kickoff.getTime() > now - 3 * 3600_000))
    .sort((a, b) => Number(b.status === "live") - Number(a.status === "live") || a.kickoff.getTime() - b.kickoff.getTime());
  const live = coming.find((m) => m.status === "live"), next = coming.find((m) => m.status === "scheduled");
  const later = coming.filter((m) => m !== live && m !== next).slice(0, 3);
  const nextTraining = trainings.filter((x) => x.startsAt.getTime() > now).sort((a, b) => a.startsAt.getTime() - b.startsAt.getTime())[0];
  const played = matches.filter((m) => m.status === "final");
  // Oldest first, so the newest result is on the right, where the eye ends.
  const form = played.slice(0, 5).reverse();
  const summary = buildTeamSummary(matches);

  return (
    <div>
      {/* The club name is already in the header and the sidebar. */}
      <h1 className="sr-only">{team?.name}</h1>
      {/* On a phone the to-do list comes first; on a desktop it is at the top of the right column. */}
      <div className="grid gap-y-8 lg:grid-cols-[minmax(0,1fr)_20rem] lg:grid-rows-[auto_1fr] lg:gap-x-10 items-start">
        {canManage && <TodoList matches={matches} trainings={trainings} players={players} className="min-w-0 lg:col-start-2" />}
        <div className="min-w-0 space-y-6 lg:col-start-1 lg:row-start-1 lg:row-span-2">
          {live && <LiveMatch match={live} />}
          {next && <NextMatch match={next} players={players} onChange={() => mutate()} />}
          {!live && !next && (
            <EmptyState icon={CalendarDays} title={t("dash.noUpcoming")} description={t("dash.noUpcomingHelp")}
              action={canManage ? <Link href="/matches" className="btn-primary">{t("m.addOne")}</Link> : undefined} />
          )}
        </div>

        <div className="min-w-0 space-y-8 lg:col-start-2">
          {nextTraining && (
            <Section title={t("dash.nextTraining")}>
              <Link href="/trainings" className="surface flex items-center gap-4 px-3 py-3.5 hover:border-chalk/30 transition-colors">
                <DateTile date={nextTraining.startsAt} />
                <span className="flex-1 min-w-0">
                  <span className="block font-semibold">{formatTime(nextTraining.startsAt)}</span>
                  <span className="block text-[13px] text-soft truncate">{[nextTraining.kind ? trDyn(`kind.${nextTraining.kind}`, nextTraining.kind) : "", nextTraining.location].filter(Boolean).join(", ")}</span>
                </span>
                <ArrowRight className="w-4 h-4 text-muted mr-1" aria-hidden />
              </Link>
            </Section>
          )}

          {summary.played > 0 && (
            <Section title={t("dash.form")} action={<Link href="/stats" className="text-sm text-soft underline underline-offset-4 decoration-line hover:text-chalk hover:decoration-card">{t("dash.allStats")}</Link>}>
              <div className="surface p-4 space-y-3">
                <ol className="flex gap-1.5">
                  {form.map((m) => { const r = resultLetter(m) ?? "D"; return (
                    <li key={m.id} className="flex-1 max-w-14">
                      <Link href={`/matches/${m.id}`} title={`${m.opponent} ${m.ourScore}–${m.theirScore}`} aria-label={`${m.opponent} ${m.ourScore}–${m.theirScore}`}
                        className={cn("grid place-items-center h-10 rounded-lg font-display font-semibold text-lg", RESULT[r])}>{t(`st.${r}`)}</Link>
                    </li>
                  ); })}
                </ol>
                <p className="text-sm text-soft">{t("dash.summary", { p: summary.played, w: summary.wins, d: summary.draws, l: summary.losses, gf: summary.goalsFor, ga: summary.goalsAgainst })}</p>
              </div>
            </Section>
          )}

          {later.length > 0 && (
            <Section title={t("m.upcoming")}><MatchList>{later.map((m) => <MatchRow key={m.id} match={m} />)}</MatchList></Section>
          )}
          {played[0] && <Section title={t("dash.lastResult")}><MatchList><MatchRow match={played[0]} /></MatchList></Section>}
        </div>
      </div>
    </div>
  );
}

function NextMatch({ match, players, onChange }: { match: Match; players: Player[]; onChange: () => void }) {
  const { t, locale } = useT();
  const { rows } = useAvailability("match", match.id, players);
  return (
    <>
      <section className="stripes border border-line rounded-2xl p-5 sm:p-7" aria-label={t("dash.nextMatch")}>
        <div className="flex flex-wrap items-start justify-between gap-x-6 gap-y-4">
          <div className="min-w-0">
            <p className="text-sm font-semibold text-card">{t("dash.nextMatch")}</p>
            <h2 className="title text-4xl sm:text-5xl mt-1.5 [overflow-wrap:anywhere]">{match.opponent}</h2>
            <p className="mt-3 text-[15px] text-chalk">{formatDay(match.kickoff, locale, { weekday: "long", month: "long" })}, <span className="font-semibold">{formatTime(match.kickoff)}</span></p>
            <p className="mt-1 text-sm text-soft flex items-center gap-1.5"><MapPin className="w-4 h-4 shrink-0" aria-hidden />{[match.isHome ? t("f.home") : t("f.away"), match.venue].filter(Boolean).join(", ")}</p>
          </div>
          <Link href={`/matches/${match.id}`} className="btn-secondary">{t("dash.openMatch")}</Link>
        </div>
        <SquadStrip rows={rows} className="mt-6 pt-6 border-t border-line" />
      </section>
      <AvailabilityPanel kind="match" eventId={match.id} title={`${t("m.vs")} ${match.opponent}`} startsAt={match.kickoff} place={match.venue}
        shareToken={match.shareToken} responsesOpen={match.responsesOpen} players={players} onOpenChange={onChange} hideSummary />
    </>
  );
}

function LiveMatch({ match }: { match: Match }) {
  const { t } = useT();
  const { team } = useAuth();
  const { events } = useEvents(match.id, true);
  const score = useMemo(() => computeScore(sortEvents(events)), [events]);
  const us = { name: team?.name ?? t("md.us"), goals: score.us }, them = { name: match.opponent, goals: score.them };
  const [home, away] = match.isHome ? [us, them] : [them, us];
  return (
    <section aria-label={t("dash.liveNow")}>
      <Scoreboard label={<span className="inline-flex items-center gap-2 text-card"><span className="w-2 h-2 rounded-full bg-card animate-pulse" aria-hidden />{t("dash.liveNow")}</span>}
        home={home.name} away={away.name} homeScore={home.goals} awayScore={away.goals} meta={<Link href={`/matches/${match.id}`} className="btn-primary">{t("dash.openMatch")}</Link>} />
    </section>
  );
}
