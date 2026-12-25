"use client";
import Link from "next/link";
import Image from "next/image";
import { useEffect, useState, type ReactNode } from "react";
import { ChevronLeft, ChevronRight, Search, SlidersHorizontal } from "lucide-react";
import { useAuth } from "@/contexts/AuthContext";
import { ask, ConfirmHost } from "@/components/ui/Confirm";
import { LangSwitch } from "@/components/ui/LangSwitch";
import { formatDay, formatTime } from "@/i18n/dates";
import { shortDate } from "@/lib/utils/datetime";
import { challengeApi } from "@/lib/public/challenges";
import { FORMAT_KEYS, type GameFormat } from "@/features/formats/config";
import { useT } from "@/i18n";
import { safeImageUrl } from "@/lib/utils/safeImageUrl";

export interface PublicTeamRow {
  slug: string; name: string; logoUrl: string | null; city: string; formats: GameFormat[]; level: string; bio: string;
  rosterCount: number | null; contactPreference?: "in_app" | "email" | "phone" | null;
}
export interface PublicMatchRow {
  matchId: string; kickoff: string; format: GameFormat; opponent: string; venue: string; teamSlug: string; teamName: string; city: string; level: string;
}
export interface PublicChallengeRow {
  id: string; teamId: string; teamSlug: string; teamName: string; logoUrl: string | null; city: string; format: GameFormat;
  startsAt: string; endsAt: string | null; location: string; level: string; notes: string; expiresAt: string;
}

/** The value, once it has stopped changing for a moment. */
function useDebounced<T>(value: T, ms = 300): T {
  const [settled, setSettled] = useState(value);
  useEffect(() => {
    const timer = window.setTimeout(() => setSettled(value), ms);
    return () => window.clearTimeout(timer);
  }, [value, ms]);
  return settled;
}

/** One page of one public list. Reloads when its page or filters change, and only while it is shown. */
function useDiscoveryList<T>(
  kind: "directory" | "matches" | "challenges", enabled: boolean, page: number, pageSize: number, initial: T[], params: Record<string, string>,
) {
  const [state, setState] = useState({ rows: initial, hasMore: initial.length === pageSize, pending: true });
  const search = new URLSearchParams({ action: kind, limit: String(pageSize), offset: String(page * pageSize), ...params }).toString();
  useEffect(() => {
    if (!enabled) return;
    const abort = new AbortController();
    void (async () => {
      setState((s) => ({ ...s, pending: true }));
      try {
        const response = await fetch(`/api/discovery?${search}`, { signal: abort.signal });
        if (!response.ok) throw new Error("Discovery request failed");
        const rows = ((await response.json()) as { data?: T[] }).data ?? [];
        setState({ rows, hasMore: rows.length === pageSize, pending: false });
      } catch (error) {
        if (!(error instanceof DOMException && error.name === "AbortError")) setState({ rows: [], hasMore: false, pending: false });
      }
    })();
    return () => abort.abort();
  }, [enabled, search, pageSize]);
  return state;
}

export function TeamDiscovery({ teams, matches, challenges }: {
  teams: PublicTeamRow[]; matches: PublicMatchRow[]; challenges: PublicChallengeRow[];
}) {
  const { t, locale } = useT();
  const { team } = useAuth();
  const pageSize = 6;
  const [activeTab, setActiveTab] = useState<"all" | "challenges" | "matches" | "teams">("all");
  const [searchInput, setSearchInput] = useState("");
  const [teamArea, setTeamArea] = useState("");
  const [teamFormat, setTeamFormat] = useState("");
  const [teamLevel, setTeamLevel] = useState("");
  const [matchArea, setMatchArea] = useState("");
  const [matchFormat, setMatchFormat] = useState("");
  const [matchFrom, setMatchFrom] = useState("");
  const [matchTo, setMatchTo] = useState("");
  const [challengeArea, setChallengeArea] = useState("");
  const [challengeFormat, setChallengeFormat] = useState("");
  const [challengeLevel, setChallengeLevel] = useState("");
  const [challengeFrom, setChallengeFrom] = useState("");
  const [challengeTo, setChallengeTo] = useState("");
  const [teamPage, setTeamPage] = useState(0);
  const [matchPage, setMatchPage] = useState(0);
  const [challengePage, setChallengePage] = useState(0);
  // Free-text filters wait until typing pauses; each list reloads only when its own filters change.
  // (Every keystroke in any box used to reload all three lists.)
  const query = useDebounced(searchInput.trim());
  const teamList = useDiscoveryList<PublicTeamRow>("directory", activeTab === "all" || activeTab === "teams", teamPage, pageSize, teams,
    { q: query, area: useDebounced(teamArea), format: teamFormat, level: teamLevel });
  const matchList = useDiscoveryList<PublicMatchRow>("matches", activeTab === "all" || activeTab === "matches", matchPage, pageSize, matches,
    { q: query, area: useDebounced(matchArea), format: matchFormat, from: matchFrom, to: matchTo });
  const challengeList = useDiscoveryList<PublicChallengeRow>("challenges", activeTab === "all" || activeTab === "challenges", challengePage, pageSize, challenges,
    { q: query, area: useDebounced(challengeArea), format: challengeFormat, level: challengeLevel, from: challengeFrom, to: challengeTo });
  const visibleTeams = teamList.rows, visibleMatches = matchList.rows, visibleChallenges = challengeList.rows;
  const teamHasMore = teamList.hasMore, matchHasMore = matchList.hasMore, challengeHasMore = challengeList.hasMore;
  const pending = { teams: teamList.pending, matches: matchList.pending, challenges: challengeList.pending };

  const reset = () => { setTeamPage(0); setMatchPage(0); setChallengePage(0); };
  const area = (value: string, set: (value: string) => void) => <PaperField label={t("pub.area")}><input className="paper-field" value={value} onChange={(e) => { set(e.target.value); reset(); }} /></PaperField>;
  const formatFilter = (value: string, set: (value: string) => void) => <PaperField label={t("fmt.label")}><select className="paper-field select" value={value} onChange={(e) => { set(e.target.value); reset(); }}>
    <option value="">{t("pub.allFormats")}</option>{FORMAT_KEYS.map((x) => <option key={x} value={x}>{t(`fmt.${x}` as "fmt.11v11")}</option>)}</select></PaperField>;
  const levelFilter = (value: string, set: (value: string) => void) => <PaperField label={t("pub.level")}><select className="paper-field select" value={value} onChange={(e) => { set(e.target.value); reset(); }}>
    <option value="">{t("pub.allLevels")}</option>{(["beginner", "recreational", "intermediate", "competitive", "elite"] as const).map((x) => <option key={x} value={x}>{t(`level.${x}` as "level.any")}</option>)}</select></PaperField>;
  const dates = (from: string, setFrom: (value: string) => void, to: string, setTo: (value: string) => void) => <div className="grid grid-cols-2 gap-2">
    <PaperField label={t("pub.from")}><input type="date" className="paper-field !px-2.5" value={from} onChange={(e) => { setFrom(e.target.value); reset(); }} /></PaperField>
    <PaperField label={t("pub.to")}><input type="date" className="paper-field !px-2.5" value={to} onChange={(e) => { setTo(e.target.value); reset(); }} /></PaperField></div>;
  // Nothing to turn: a single page has no pager.
  const pager = (page: number, more: boolean, setPage: (next: number) => void, loading: boolean) => (page > 0 || more) && <div className="flex flex-wrap items-center justify-between gap-3 text-sm">
    <span className="text-paper-soft tabular-nums">{t("pub.page", { page: page + 1 })}</span>
    <div className="flex gap-2">
      <button type="button" disabled={page === 0 || loading} onClick={() => setPage(page - 1)} className="btn-paper"><ChevronLeft className="w-4 h-4" aria-hidden />{t("pub.previous")}</button>
      <button type="button" disabled={!more || loading} onClick={() => setPage(page + 1)} className="btn-ink">{t("pub.next")}<ChevronRight className="w-4 h-4" aria-hidden /></button>
    </div></div>;
  const calendar = new Map<string, PublicMatchRow[]>();
  for (const match of visibleMatches) {
    const key = formatDay(new Date(match.kickoff), locale, { weekday: "long", month: "long" });
    calendar.set(key, [...(calendar.get(key) ?? []), match]);
  }

  return <main className="min-h-dvh bg-paper text-ink">
    <ConfirmHost />
    <header className="relative isolate overflow-hidden rounded-b-[1.75rem] sm:rounded-b-[2rem] bg-[#0a1a12] px-4 sm:px-10 pt-[calc(1rem+env(safe-area-inset-top))] sm:pt-7 pb-9 sm:pb-14 text-chalk">
      <div aria-hidden className="absolute inset-0 -z-10 opacity-40" style={{ background: "repeating-linear-gradient(90deg,#0a1a12 0 9.09%,#10261b 9.09% 18.18%)" }} />
      <nav className="mx-auto max-w-7xl flex items-center justify-between gap-3">
        <Link href="/" className="font-display font-semibold uppercase text-xl sm:text-2xl whitespace-nowrap">FC Manager</Link>
        <div className="flex items-center gap-2"><span className="max-[400px]:hidden"><LangSwitch /></span><Link href={team ? "/dashboard" : "/login"} className="btn-primary">{team ? t("lp.open") : t("lp.signin")}</Link></div>
      </nav>
      <div className="mx-auto max-w-7xl mt-12 sm:mt-20">
        <h1 className="title max-w-4xl text-[clamp(1.9rem,11.5vw,2.75rem)] sm:text-7xl lg:text-8xl [text-wrap:balance]">{t("pub.title")}</h1>
        <p className="mt-4 sm:mt-5 max-w-xl text-[15px] sm:text-lg leading-relaxed text-chalk/80">{t("pub.intro")}</p>
        <span className="hidden max-[400px]:inline-block mt-5"><LangSwitch /></span>
      </div>
    </header>
    <div className="px-4 sm:px-10 py-7 sm:py-12"><div className="mx-auto max-w-7xl space-y-8 sm:space-y-10">
    <div className="space-y-5">
      <label className="relative block max-w-2xl"><Search aria-hidden="true" className="absolute left-4 top-1/2 h-5 w-5 -translate-y-1/2 text-paper-soft" /><span className="sr-only">{t("pub.searchAll")}</span>
        <input type="search" className="paper-field !min-h-[3.25rem] !pl-12 !rounded-xl !text-base" placeholder={t("pub.searchAll")} value={searchInput} onChange={(e) => { setSearchInput(e.target.value); reset(); }} /></label>
      <div role="tablist" aria-label={t("pub.directoryTabs")} className="flex gap-1 -mx-4 px-4 sm:mx-0 sm:px-0 overflow-x-auto no-scrollbar border-b border-ink/15">
        {(["all", "challenges", "matches", "teams"] as const).map((tab) => <button key={tab} id={`directory-tab-${tab}`} type="button" role="tab" aria-selected={activeTab === tab} aria-controls="directory-panel" onClick={() => setActiveTab(tab)}
          className={`relative shrink-0 px-3 sm:px-4 h-12 text-sm font-semibold whitespace-nowrap transition-colors ${activeTab === tab ? "text-ink" : "text-paper-soft hover:text-ink"}`}>
          {tab === "all" ? t("pub.tabAll") : tab === "challenges" ? t("pub.challenges") : tab === "matches" ? t("pub.matches") : t("pub.teams")}
          {activeTab === tab && <span className="absolute inset-x-2 bottom-0 h-[3px] rounded-full bg-ink" aria-hidden />}
        </button>)}
      </div>
    </div>

    <div id="directory-panel" role="tabpanel" aria-labelledby={`directory-tab-${activeTab}`} tabIndex={0} className="space-y-12 sm:space-y-16 focus-visible:outline-offset-8">

    {(activeTab === "all" || activeTab === "challenges") && <section id="challenges" className="space-y-4">
      <Heading title={t("pub.challenges")} />
      <Filters className="sm:grid-cols-2 lg:grid-cols-4" active={[challengeArea, challengeFormat, challengeLevel, challengeFrom, challengeTo]}>
        {area(challengeArea, setChallengeArea)}{formatFilter(challengeFormat, setChallengeFormat)}{levelFilter(challengeLevel, setChallengeLevel)}{dates(challengeFrom, setChallengeFrom, challengeTo, setChallengeTo)}
      </Filters>
      {visibleChallenges.length === 0 ? <EmptyResult text={t("pub.emptyChallenges")} loading={pending.challenges} /> : <div className="grid gap-3 md:grid-cols-2 lg:grid-cols-3">{visibleChallenges.map((x) => <ChallengeCard key={x.id} challenge={x} />)}</div>}
      {pager(challengePage, challengeHasMore, setChallengePage, pending.challenges)}
    </section>}

    {(activeTab === "all" || activeTab === "matches") && <section id="matches" className="space-y-4"><Heading title={t("pub.matches")} />
      <Filters className="sm:grid-cols-2 lg:grid-cols-3" active={[matchArea, matchFormat, matchFrom, matchTo]}>{area(matchArea, setMatchArea)}{formatFilter(matchFormat, setMatchFormat)}{dates(matchFrom, setMatchFrom, matchTo, setMatchTo)}</Filters>
      {visibleMatches.length === 0 ? <EmptyResult text={t("pub.emptyMatches")} loading={pending.matches} /> : <div className="space-y-5">{[...calendar.entries()].map(([day, dayMatches]) => <section key={day}>
          <h3 className="mb-2 text-[15px] font-semibold first-letter:uppercase">{day}</h3>
          <ul className="paper-card divide-y divide-ink/10">{dayMatches.map((x) => <li key={x.matchId} className="flex items-center gap-4 px-4 py-3.5">
            <time className="shrink-0 font-display font-semibold text-xl tabular-nums" dateTime={x.kickoff}>{formatTime(new Date(x.kickoff))}</time>
            <span className="flex-1 min-w-0"><span className="block font-semibold text-[15px] leading-snug">{x.teamName} <span className="font-normal text-paper-soft">{t("m.vs")}</span> {x.opponent}</span>
              <span className="block mt-0.5 text-[13px] text-paper-soft">{x.venue || x.city}, {t(`fmt.${x.format}` as "fmt.11v11")}</span></span>
            <Link href={`/teams/${encodeURIComponent(x.teamSlug)}`} className="shrink-0 text-sm font-semibold underline underline-offset-4 decoration-ink/30 hover:decoration-ink max-sm:hidden">{t("pub.profile")}</Link>
          </li>)}</ul>
        </section>)}</div>}
      {pager(matchPage, matchHasMore, setMatchPage, pending.matches)}
    </section>}

    {(activeTab === "all" || activeTab === "teams") && <section id="teams" className="space-y-4"><Heading title={t("pub.teams")} />
      <Filters className="sm:grid-cols-3" active={[teamArea, teamFormat, teamLevel]}>{area(teamArea, setTeamArea)}{formatFilter(teamFormat, setTeamFormat)}{levelFilter(teamLevel, setTeamLevel)}</Filters>
      {visibleTeams.length === 0 ? <EmptyResult text={t("pub.emptyTeams")} loading={pending.teams} /> :
        <ul className="grid gap-3 sm:grid-cols-2 lg:grid-cols-3">{visibleTeams.map((x) => <li key={x.slug}><Link href={`/teams/${encodeURIComponent(x.slug)}`} className="paper-card h-full flex flex-col p-4 sm:p-5 hover:border-ink/40 hover:bg-white transition-colors">
          <span className="flex items-center gap-3"><TeamLogo url={x.logoUrl} name={x.name} />
            <span className="min-w-0 flex-1"><span className="block font-semibold leading-snug">{x.name}</span><span className="block text-[13px] text-paper-soft">{[x.city, x.level && x.level !== "any" ? t(`level.${x.level}` as "level.any") : ""].filter(Boolean).join(", ")}</span></span></span>
          {x.bio && <span className="mt-3.5 text-sm leading-relaxed text-paper-soft line-clamp-2">{x.bio}</span>}
          <span className="mt-auto pt-3.5 flex flex-wrap gap-1.5 text-xs font-medium">{x.formats.map((f) => <span key={f} className="rounded-md bg-ink/[.07] px-2 py-1">{t(`fmt.${f}` as "fmt.11v11")}</span>)}
            {x.rosterCount != null && <span className="px-1 py-1 text-paper-soft">{t("pub.squadCount", { count: x.rosterCount })}</span>}</span>
        </Link></li>)}</ul>}
      {pager(teamPage, teamHasMore, setTeamPage, pending.teams)}
    </section>}
    </div>
    <footer className="border-t border-ink/15 pt-5 text-sm text-paper-soft">FC Manager</footer>
    </div></div>
  </main>;
}

function Heading({ title }: { title: string }) {
  return <h2 className="title text-2xl sm:text-4xl">{title}</h2>;
}

function PaperField({ label, children }: { label: string; children: ReactNode }) {
  return <label className="block"><span className="block mb-1.5 text-[13px] font-medium text-paper-soft">{label}</span>{children}</label>;
}

/** The filters of one list. On a phone they stay folded, so the results are what you see first. */
function Filters({ children, className, active }: { children: ReactNode; className: string; active: string[] }) {
  const { t } = useT();
  const [open, setOpen] = useState(false);
  const count = active.filter(Boolean).length;
  return <div>
    <button type="button" className="btn-paper sm:!hidden" aria-expanded={open} onClick={() => setOpen((o) => !o)}><SlidersHorizontal className="w-4 h-4" aria-hidden />{t("pub.filters")}{count > 0 && <span className="grid place-items-center min-w-5 h-5 rounded-full bg-ink text-paper text-xs">{count}</span>}</button>
    <div className={`grid gap-3 max-sm:mt-3 ${open ? "" : "max-sm:hidden"} ${className}`}>{children}</div>
  </div>;
}

function TeamLogo({ url, name }: { url: string | null; name: string }) {
  const src = safeImageUrl(url);
  return <span className="relative grid h-12 w-12 shrink-0 place-items-center overflow-hidden rounded-full bg-[#0a1a12] font-display font-semibold text-xl text-card" aria-hidden>
    {name.slice(0, 1).toUpperCase()}
    {src && <Image src={src} alt="" width={48} height={48} unoptimized referrerPolicy="no-referrer" onError={(event) => { event.currentTarget.style.display = "none"; }} className="absolute inset-0 w-full h-full object-cover" />}
  </span>;
}

function EmptyResult({ text, loading }: { text: string; loading: boolean }) {
  const { t } = useT();
  return <div className="rounded-2xl border border-dashed border-ink/25 px-5 py-10 text-center text-[15px] text-paper-soft">{loading ? t("c.loading") : text}</div>;
}

function ChallengeCard({ challenge }: { challenge: PublicChallengeRow }) {
  const { t, locale } = useT();
  const { team, canManage } = useAuth();
  const [message, setMessage] = useState("");
  const [reason, setReason] = useState("");
  const [status, setStatus] = useState("");
  const [busy, setBusy] = useState(false);
  async function request() {
    if (!team || !canManage) return;
    setBusy(true);
    try {
      await challengeApi({ action: "request", teamId: team.id, challengeId: challenge.id, message });
      setStatus(t("pub.requestSent"));
    } catch { setStatus(t("pub.requestFailed")); }
    finally { setBusy(false); }
  }
  async function report() {
    if (!team || !canManage || !reason.trim()) return;
    setBusy(true);
    try { await challengeApi({ action: "report", teamId: team.id, challengeId: challenge.id, reason }); setStatus(t("pub.reported")); }
    catch { setStatus(t("pub.requestFailed")); }
    finally { setBusy(false); }
  }
  async function block() {
    if (!team || !canManage || !(await ask({ text: t("pub.confirmBlock"), action: t("pub.block"), danger: true }))) return;
    setBusy(true);
    try { await challengeApi({ action: "block", teamId: team.id, blockedTeamId: challenge.teamId }); setStatus(t("pub.blocked")); }
    catch { setStatus(t("pub.requestFailed")); }
    finally { setBusy(false); }
  }
  return <article className="paper-card p-4 sm:p-5 flex flex-col gap-3">
    <div className="flex items-start justify-between gap-3">
      <div className="min-w-0"><Link className="font-semibold text-[17px] leading-snug hover:underline underline-offset-4" href={`/teams/${encodeURIComponent(challenge.teamSlug)}`}>{challenge.teamName}</Link>
        <p className="mt-0.5 text-[13px] text-paper-soft">{t(`level.${challenge.level}` as "level.any")}</p></div>
      <span className="shrink-0 rounded-md bg-ink px-2 py-1 text-xs font-semibold text-paper">{t(`fmt.${challenge.format}` as "fmt.11v11")}</span></div>
    <div className="text-[15px]"><p className="font-semibold">{shortDate(new Date(challenge.startsAt), locale)}</p><p className="text-sm text-paper-soft">{[challenge.location, challenge.city].filter(Boolean).join(", ")}</p></div>
    {challenge.notes && <p className="text-sm leading-relaxed text-paper-soft">{challenge.notes}</p>}
    {canManage && team?.slug !== challenge.teamSlug ? <div className="mt-auto space-y-2.5">
      <label className="block"><span className="sr-only">{t("pub.requestMessage")}</span>
        <input className="paper-field" maxLength={1000} value={message} onChange={(e) => setMessage(e.target.value)} placeholder={t("pub.requestMessage")} /></label>
      <button disabled={busy} className="btn-ink w-full" onClick={request}>{busy ? t("c.wait") : t("pub.request")}</button>
      {/* Rarely needed, so out of the way. */}
      <details className="text-sm"><summary className="cursor-pointer py-1.5 text-paper-soft hover:text-ink">{t("pub.report")}</summary>
        <div className="mt-2 flex gap-2"><input className="paper-field" maxLength={500} aria-label={t("pub.reportReason")} value={reason} onChange={(e) => setReason(e.target.value)} placeholder={t("pub.reportReason")} />
          <button disabled={busy || !reason.trim()} className="btn-paper shrink-0" onClick={report}>{t("pub.report")}</button></div>
        <button disabled={busy} className="btn-paper mt-2" onClick={block}>{t("pub.block")}</button></details>
    </div> : !canManage ? <Link className="mt-auto text-sm font-semibold underline underline-offset-4 decoration-ink/30 hover:decoration-ink" href="/login">{t("pub.loginRequired")}</Link> : null}
    {status && <p role="status" className="text-sm font-medium">{status}</p>}
  </article>;
}
