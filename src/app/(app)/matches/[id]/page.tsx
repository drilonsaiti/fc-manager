"use client";
import { Activity, useEffect, useMemo, useRef, useState } from "react";
import dynamic from "next/dynamic";
import Link from "next/link";
import { useParams, useRouter } from "next/navigation";
import { ArrowLeft, CalendarDays, MapPin, Megaphone, Pencil, RotateCcw, Trash2, Trophy, XCircle } from "lucide-react";
import { useAuth } from "@/contexts/AuthContext";
import { useAvailability, useInvalidate, useMatch, usePlayers } from "@/hooks/data";
import { useHash } from "@/hooks/useHash";
import { deleteMatch, setMatchStatus, updateMatch } from "@/lib/db/matches";
import { friendlyError } from "@/lib/db/util";
import { announceChanges } from "@/lib/push/announce";
import { EarlierMatches } from "@/components/matchday/EarlierMatches";
import { AvailabilityPanel } from "@/components/availability/AvailabilityPanel";
import { MatchForm } from "@/components/forms/MatchForm";
import { Modal } from "@/components/ui/Modal";
import { PostModal } from "@/components/social/PostModal";
import { PageLoader } from "@/components/ui/LoadingSpinner";
import { Badge } from "@/components/ui/Badge";
import { Menu, type MenuItem } from "@/components/ui/Menu";
import { ask } from "@/components/ui/Confirm";
import { formatDay, formatTime } from "@/i18n/dates";
import { cn } from "@/lib/utils/cn";
import { useT, type MessageKey } from "@/i18n";
import type { AvailabilityState } from "@/types";

// Loaded on demand: the lineup builder, matchday and report are only needed once their tab is opened.
const Loading = () => <div className="h-64 rounded-xl bg-panel animate-pulse" aria-busy="true" />;
const LineupBuilder = dynamic(() => import("@/components/lineup/LineupBuilder").then((m) => m.LineupBuilder), { loading: Loading });
const MatchdayPanel = dynamic(() => import("@/components/matchday/MatchdayPanel").then((m) => m.MatchdayPanel), { loading: Loading });
const ReportView = dynamic(() => import("@/components/report/ReportView").then((m) => m.ReportView), { loading: Loading });

type Tab = "availability" | "lineup" | "matchday" | "report";
const TABS: { id: Tab; label: MessageKey }[] = [
  { id: "availability", label: "tab.availability" }, { id: "lineup", label: "tab.lineup" },
  { id: "matchday", label: "tab.matchday" }, { id: "report", label: "tab.report" },
];

export default function MatchPage() {
  const { id } = useParams<{ id: string }>();
  const router = useRouter();
  const { t, locale } = useT();
  const { team, teams, switchTeam, canManage } = useAuth();
  const { match, loading, mutate: mutateMatch } = useMatch(id);
  const invalidate = useInvalidate();
  // After any change to this match, the lists and season numbers that include it are out of date too.
  const mutate = () => { void invalidate("matches", "season-stats"); return mutateMatch(); };

  // Opened a match of another of the coach's teams (a bookmark, or a link from a challenge):
  // switch to that team, otherwise its lineup would be built from the wrong squad.
  const otherTeam = match && team && match.teamId !== team.id && teams.some((m) => m.team.id === match.teamId) ? match.teamId : null;
  // Only once, when the match is opened. A coach who picks another club while this page is open means it.
  const openedMatch = useRef<string | null>(null);
  useEffect(() => {
    if (!match || !team || openedMatch.current === match.id) return;
    openedMatch.current = match.id;
    if (otherTeam) switchTeam(otherTeam);
  }, [match, team, otherTeam, switchTeam]);
  const { players } = usePlayers(team?.id);
  const { rows } = useAvailability("match", id, players, match?.status === "scheduled");
  const [tab, setTab] = useState<Tab | null>(null);
  // The to-do list on Home links straight to a tab: /matches/<id>#lineup.
  const hash = useHash();
  const [editing, setEditing] = useState(false);
  const [posting, setPosting] = useState(false);
  const [error, setError] = useState("");

  const availability = useMemo(() => new Map<string, AvailabilityState>(rows.map((r) => [r.player.id, r.status])), [rows]);
  // The lineup keeps its unsaved edits while another tab is open (it stays mounted, hidden),
  // and the browser asks before the page is closed or reloaded with edits not saved.
  const [lineupOpened, setLineupOpened] = useState(false);
  const [lineupDirty, setLineupDirty] = useState(false);
  useEffect(() => {
    if (!lineupDirty) return;
    const warn = (e: BeforeUnloadEvent) => { e.preventDefault(); e.returnValue = ""; };
    window.addEventListener("beforeunload", warn);
    return () => window.removeEventListener("beforeunload", warn);
  }, [lineupDirty]);

  if (loading || otherTeam) return <PageLoader />;
  if (!match || !team || match.teamId !== team.id) return <p className="text-muted">{t("m.notFound")} <Link className="underline" href="/matches">{t("m.backToMatches")}</Link></p>;

  // Sensible default tab for where the match is in its life.
  const current: Tab = tab ?? TABS.find((x) => x.id === hash)?.id ?? (match.status === "scheduled" ? "availability" : match.status === "live" ? "matchday" : "report");
  const run = async (fn: () => Promise<void>) => { setError(""); try { await fn(); } catch (e) { setError(friendlyError(e)); } };

  const cancelled = match.status === "cancelled";
  function openTab(id: Tab) {
    setTab(id);
    if (id === "lineup" || current === "lineup") setLineupOpened(true);
  }
  const menu: MenuItem[] = canManage && (match.status === "scheduled" || cancelled) ? [
    { label: t("c.edit"), icon: Pencil, onSelect: () => setEditing(true) },
    { label: cancelled ? t("m.reinstate") : t("m.cancelMatch"), icon: cancelled ? RotateCcw : XCircle,
      onSelect: () => run(async () => { await setMatchStatus(match.id, cancelled ? "scheduled" : "cancelled"); await mutate(); announceChanges(); }) },
    { label: t("c.delete"), icon: Trash2, danger: true, onSelect: async () => {
      if (!(await ask({ text: t("m.confirmDelete"), action: t("c.delete"), danger: true }))) return;
      await run(async () => { await deleteMatch(match.id); announceChanges(); await invalidate("matches", "season-stats"); router.replace("/matches"); });
    } },
  ] : [];

  return (
    <div className="space-y-6">
      <header>
        <Link href="/matches" className="inline-flex items-center gap-1.5 min-h-8 text-sm text-soft hover:text-chalk"><ArrowLeft className="w-4 h-4" aria-hidden />{t("m.backToMatches")}</Link>
        <div className="mt-2 flex flex-wrap items-start justify-between gap-x-6 gap-y-4">
          <div className="min-w-0">
            <h1 className="title text-4xl lg:text-5xl [overflow-wrap:anywhere]">{match.opponent}</h1>
            <ul className="mt-3 flex flex-wrap gap-x-5 gap-y-1.5 text-sm text-soft">
              <li className="flex items-center gap-1.5"><CalendarDays className="w-4 h-4 text-muted" aria-hidden />{formatDay(match.kickoff, locale)}, <span className="text-chalk font-semibold">{formatTime(match.kickoff)}</span></li>
              <li className="flex items-center gap-1.5"><MapPin className="w-4 h-4 text-muted shrink-0" aria-hidden />{[match.isHome ? t("f.home") : t("f.away"), match.venue].filter(Boolean).join(", ")}</li>
              <li className="flex items-center gap-1.5"><Trophy className="w-4 h-4 text-muted" aria-hidden />{t(`comp.${match.competition}` as MessageKey)}</li>
              {cancelled && <li><Badge variant="no">{t("m.cancelledNote")}</Badge></li>}
            </ul>
          </div>
          {canManage && (
            <div className="flex items-center gap-2">
              {!cancelled && <button className="btn-secondary" onClick={() => setPosting(true)}><Megaphone className="w-4 h-4" aria-hidden />{t("post.button")}</button>}
              <Menu label={t("c.more")} items={menu} />
            </div>
          )}
        </div>
        {error && <p role="alert" className="text-no text-sm mt-3">{error}</p>}
      </header>

      {/* Tabs scroll sideways when a language needs more room than the phone has. */}
      <div role="tablist" className="flex gap-1 -mx-4 px-4 md:mx-0 md:px-0 overflow-x-auto no-scrollbar border-b border-line">
        {TABS.map((tb) => (
          <button key={tb.id} role="tab" aria-selected={current === tb.id} onClick={() => openTab(tb.id)}
            className={cn("relative shrink-0 max-md:flex-1 px-1.5 md:px-4 h-11 text-sm font-semibold whitespace-nowrap transition-colors", current === tb.id ? "text-chalk" : "text-muted hover:text-chalk")}>
            {t(tb.label)}
            {current === tb.id && <span className="absolute inset-x-1 bottom-0 h-0.5 rounded-full bg-card" aria-hidden />}
          </button>
        ))}
      </div>

      {current === "availability" && (
        <>
        <AvailabilityPanel wide kind="match" eventId={match.id} title={`${t("m.vs")} ${match.opponent}`} startsAt={match.kickoff} place={match.venue}
          shareToken={match.shareToken} responsesOpen={match.responsesOpen} locked={match.status !== "scheduled"} players={players} onOpenChange={() => mutate()} />
        {match.status === "scheduled" && <EarlierMatches match={match} />}
        </>
      )}
      {(current === "lineup" || lineupOpened) && (
        <Activity mode={current === "lineup" ? "visible" : "hidden"}>
          <LineupBuilder key={match.id} match={match} teamName={team.name} players={players} availability={availability}
            readOnly={match.status === "final" || match.status === "cancelled"} onDirtyChange={setLineupDirty} />
        </Activity>
      )}
      {current === "matchday" && <MatchdayPanel match={match} players={players} onMatchChange={() => mutate()} />}
      {current === "report" && <ReportView match={match} players={players} teamName={team.name} onChange={() => mutate()} />}

      {posting && <PostModal match={match} players={players} teamName={team.name} onClose={() => setPosting(false)} />}

      <Modal open={editing} onClose={() => setEditing(false)} title={t("m.editTitle")}>
        <MatchForm initial={match} defaultFormat={match.format} onCancel={() => setEditing(false)} onSubmit={async (input) => { await updateMatch(match.id, input); await mutate(); setEditing(false); announceChanges(); }} />
      </Modal>
    </div>
  );
}
