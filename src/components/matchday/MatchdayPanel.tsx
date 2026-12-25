"use client";
import { useEffect, useMemo, useState } from "react";
import { Flag, Play, RotateCcw, Square, Trash2 } from "lucide-react";
import { useAuth } from "@/contexts/AuthContext";
import { useEvents, useLineup } from "@/hooks/data";
import { addEvent, deleteEvent, finishMatch, reopenMatch } from "@/lib/db/events";
import { startMatch } from "@/lib/db/matches";
import { friendlyError } from "@/lib/db/util";
import { buildPlayerStats, clockMinute, computeScore, eventIssue, onPitch, playedSoFar, sortEvents } from "@/features/matchday/stats";
import { useT, type MessageKey, type Params } from "@/i18n";
import { Modal } from "@/components/ui/Modal";
import { ask } from "@/components/ui/Confirm";
import { EventIcon } from "@/components/ui/EventIcon";
import { Scoreboard } from "@/components/ui/Scoreboard";
import { cn } from "@/lib/utils/cn";
import type { EventType, Match, MatchEvent, Player, Side } from "@/types";

type Draft = { type: EventType; side: Side } | null;

type T = (key: MessageKey, params?: Params) => string;

export function describeEvent(e: MatchEvent, name: (id: string | null) => string, opponent: string, t: T): string {
  switch (e.type) {
    case "goal":
      if (e.side !== "us") return t("ev.goalThem", { opponent });
      if (!e.playerId) return t("ev.goalNoScorer");
      return e.relatedPlayerId ? t("ev.goalUsAssist", { name: name(e.playerId), assist: name(e.relatedPlayerId) }) : t("ev.goalUs", { name: name(e.playerId) });
    case "own_goal": return e.side === "us" ? t("ev.ownGoalUs", { name: name(e.playerId) }) : t("ev.ownGoalThem", { opponent });
    case "yellow": return t("ev.yellowCard", { name: e.side === "us" ? name(e.playerId) : opponent });
    case "red": return t("ev.redCard", { name: e.side === "us" ? name(e.playerId) : opponent });
    case "sub": return t("ev.subLine", { on: name(e.relatedPlayerId), off: name(e.playerId) });
  }
}

export function MatchdayPanel({ match, players, onMatchChange }: { match: Match; players: Player[]; onMatchChange: () => void }) {
  const { t } = useT();
  const { team, canManage } = useAuth();
  const { events, mutate } = useEvents(match.id, match.status === "live");
  const { lineup } = useLineup(match.id);
  const [now, setNow] = useState(() => new Date());
  const [draft, setDraft] = useState<Draft>(null);
  const [finishing, setFinishing] = useState(false);
  const [error, setError] = useState("");
  const [quickBusy, setQuickBusy] = useState(false);

  const live = match.status === "live";
  useEffect(() => {
    if (!live) return;
    const t = setInterval(() => setNow(new Date()), 15_000);
    return () => clearInterval(t);
  }, [live]);

  const byId = useMemo(() => new Map(players.map((p) => [p.id, p])), [players]);
  const name = (id: string | null) => (id ? byId.get(id)?.name ?? t("r.unknownPlayer") : "—");
  const starters = useMemo(() => (lineup?.entries ?? []).filter((e) => e.role === "starter").map((e) => e.playerId), [lineup]);
  const hasLineup = starters.length > 0;
  const sorted = useMemo(() => sortEvents(events), [events]);
  const score = computeScore(sorted);
  const minute = clockMinute(match.startedAt, now, match.durationMinutes);

  async function run(fn: () => Promise<void>) {
    setError("");
    try { await fn(); } catch (e) { setError(friendlyError(e)); }
  }

  async function add(type: EventType, side: Side, minuteValue: number, playerId: string | null, related: string | null) {
    // The match's own team, not whichever team happens to be selected in the switcher.
    await addEvent(match.id, match.teamId, { type, side, minute: minuteValue, playerId, relatedPlayerId: related });
    await mutate();
  }

  // ── Not started ────────────────────────────────────────────────
  if (match.status === "scheduled" || match.status === "cancelled") {
    return (
      <div className="stripes border border-line rounded-2xl px-5 py-12 text-center space-y-5">
        <p className="text-soft text-[15px]">{match.status === "cancelled" ? t("md.cancelled") : hasLineup ? t("md.lineupReady") : t("md.noLineup")}</p>
        {canManage && match.status === "scheduled" && (
          <button className="btn-primary !min-h-14 !px-8 !text-base" onClick={() => run(async () => { await startMatch(match.id); onMatchChange(); })}>
            <Play className="w-5 h-5" />{t("md.kickoff")}
          </button>
        )}
        {error && <p role="alert" className="text-no text-sm">{error}</p>}
      </div>
    );
  }

  const final = match.status === "final";

  // Same order as on every scoreboard: home side first.
  const us = { name: team && team.id === match.teamId ? team.name : t("md.us"), goals: final ? match.ourScore ?? 0 : score.us };
  const them = { name: match.opponent, goals: final ? match.theirScore ?? 0 : score.them };
  const [home, away] = match.isHome ? [us, them] : [them, us];

  return (
    <section aria-label={t("tab.matchday")} className={cn("grid gap-6 items-start", canManage && live && "lg:grid-cols-[minmax(0,1fr)_24rem] lg:gap-8")}>
      <div className="space-y-4 min-w-0">
        <Scoreboard home={home.name} away={away.name} homeScore={home.goals} awayScore={away.goals}
          label={final ? t("md.fullTime") : <span className="inline-flex items-center gap-2 text-card text-lg font-display tabular-nums"><span className="w-2 h-2 rounded-full bg-card animate-pulse" aria-hidden />{minute}&prime;</span>} />

        {canManage && live && (
          <>
            <div className="grid grid-cols-2 gap-2">
              <Big tone="bg-yes text-ink" icon="goal" onClick={() => setDraft({ type: "goal", side: "us" })}>{t("md.ourGoal")}</Big>
              <Big tone="bg-no text-ink" icon="goal" disabled={quickBusy} onClick={() => {
                if (quickBusy) return;
                setQuickBusy(true);
                void run(() => add("goal", "them", minute, null, null)).finally(() => setQuickBusy(false));
              }}>{t("md.theirGoal", { opponent: match.opponent })}</Big>
              <Big icon="yellow" onClick={() => setDraft({ type: "yellow", side: "us" })}>{t("md.yellow")}</Big>
              <Big icon="red" onClick={() => setDraft({ type: "red", side: "us" })}>{t("md.red")}</Big>
              <Big icon="sub" onClick={() => setDraft({ type: "sub", side: "us" })}>{t("md.sub")}</Big>
              <Big icon="own_goal" onClick={() => setDraft({ type: "own_goal", side: "us" })}>{t("md.ownGoal")}</Big>
            </div>
            <button className="btn-primary w-full !min-h-14 !text-base" onClick={() => setFinishing(true)}>
              <Flag className="w-5 h-5" aria-hidden />{t("md.fullTime")}
            </button>
          </>
        )}
        {error && <p role="alert" className="text-no text-sm">{error}</p>}
      </div>

      <div className="min-w-0">
        <h3 className="section-title mb-3">{t("md.timeline")}</h3>
        {sorted.length === 0 ? <p className="text-sm text-muted">{t("md.nothing")}</p> : (
          <ul className="surface divide-y divide-line">
            {sorted.map((e) => (
              <li key={e.id} className="flex items-center gap-3 pl-4 pr-1.5 min-h-12 py-1.5 text-sm">
                <span className="w-8 shrink-0 font-display font-medium text-base text-soft tabular-nums">{e.minute}&prime;</span>
                <span className="w-5 shrink-0 grid place-items-center"><EventIcon type={e.type} className={e.type === "goal" && e.side === "them" ? "text-no" : e.type === "goal" ? "text-yes" : undefined} /></span>
                <span className="flex-1 min-w-0 leading-snug">{describeEvent(e, name, match.opponent, t)}</span>
                {canManage && !final && (
                  <button aria-label={t("md.undo")} className="btn-icon hover:!text-no"
                    onClick={() => run(async () => {
                      if (!(await ask({ text: t("md.confirmDeleteEvent", { event: describeEvent(e, name, match.opponent, t) }), action: t("c.delete"), danger: true }))) return;
                      await deleteEvent(e.id); await mutate();
                    })}><Trash2 className="w-4 h-4" aria-hidden /></button>
                )}
              </li>
            ))}
          </ul>
        )}
        {canManage && final && (
          <button className="btn-secondary mt-4" onClick={() => run(async () => {
            if (!(await ask({ text: t("md.confirmReopen"), action: t("md.reopen") }))) return;
            await reopenMatch(match.id); onMatchChange();
          })}><RotateCcw className="w-4 h-4" aria-hidden />{t("md.reopen")}</button>
        )}
      </div>

      {draft && (
        <EventSheet key={draft.type} draft={draft} defaultMinute={minute} duration={match.durationMinutes} players={players} starters={starters}
          events={sorted} hasLineup={hasLineup} onClose={() => setDraft(null)}
          onSave={async (m, p, r) => { await add(draft.type, draft.side, m, p, r); setDraft(null); }} />
      )}

      <Modal open={finishing} onClose={() => setFinishing(false)} title={t("md.fullTime")} size="sm">
        <FinishForm ours={score.us} theirs={score.them} onCancel={() => setFinishing(false)} onConfirm={async (o, t) => {
          // Another coach may have recorded something in the last seconds: build the stats from
          // the timeline as it is now, not as this phone last saw it.
          const latest = sortEvents((await mutate()) ?? events);
          await finishMatch(match.id, o, t, buildPlayerStats({ starters, events: latest, durationMinutes: match.durationMinutes }));
          setFinishing(false); onMatchChange();
        }} />
      </Modal>
    </section>
  );
}

/** Big enough to hit on the touchline, in the rain, with gloves on. */
function Big({ children, onClick, icon, tone = "bg-raised border border-line text-chalk hover:border-chalk/40", disabled }: { children: React.ReactNode; onClick: () => void; icon: EventType; tone?: string; disabled?: boolean }) {
  return (
    <button onClick={onClick} disabled={disabled} className={cn("min-h-[4.5rem] px-3 rounded-xl flex items-center justify-center gap-2.5 text-[15px] sm:text-base font-semibold leading-tight active:scale-[0.97] transition-transform disabled:opacity-60", tone)}>
      <EventIcon type={icon} className={icon === "own_goal" ? "text-soft" : undefined} /><span className="min-w-0 [overflow-wrap:anywhere] text-left">{children}</span>
    </button>
  );
}

function FinishForm({ ours, theirs, onConfirm, onCancel }: { ours: number; theirs: number; onConfirm: (o: number, th: number) => Promise<void>; onCancel: () => void }) {
  const { t } = useT();
  const [o, setO] = useState(String(ours));
  const [th, setTh] = useState(String(theirs));
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const valid = (v: string) => /^\d{1,2}$/.test(v);
  return (
    <div className="space-y-4">
      <p className="text-sm text-soft">{t("md.finishHelp")}</p>
      <div className="flex items-center justify-center gap-3">
        <input aria-label={t("md.ourGoals")} className="input-field !w-24 text-center font-display font-semibold !text-4xl !py-3" inputMode="numeric" value={o} onChange={(e) => setO(e.target.value)} />
        <span>–</span>
        <input aria-label={t("md.theirGoals")} className="input-field !w-24 text-center font-display font-semibold !text-4xl !py-3" inputMode="numeric" value={th} onChange={(e) => setTh(e.target.value)} />
      </div>
      {error && <p role="alert" className="text-no text-sm">{error}</p>}
      <div className="flex justify-end gap-2">
        <button className="btn-ghost" onClick={onCancel}>{t("md.back")}</button>
        <button className="btn-primary" disabled={busy || !valid(o) || !valid(th)}
          onClick={async () => { setBusy(true); try { await onConfirm(Number(o), Number(th)); } catch (e) { setError(friendlyError(e)); setBusy(false); } }}>
          <Square className="w-4 h-4" />{t("md.finish")}
        </button>
      </div>
    </div>
  );
}

function EventSheet({ draft, defaultMinute, duration, players, starters, events, hasLineup, onClose, onSave }: {
  draft: NonNullable<Draft>; defaultMinute: number; duration: number; players: Player[]; starters: string[];
  events: MatchEvent[]; hasLineup: boolean; onClose: () => void;
  onSave: (minute: number, playerId: string | null, related: string | null) => Promise<void>;
}) {
  const { t } = useT();
  const [minute, setMinute] = useState(String(defaultMinute));
  const [primary, setPrimary] = useState<string | null>(null);
  const [related, setRelated] = useState<string | null>(null);
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);

  const active = players.filter((p) => p.active);
  const nameOf = (id: string) => players.find((p) => p.id === id)?.name ?? t("r.unknownPlayer");
  const m = Math.max(0, Math.min(Number(minute) || 0, duration + 20));
  const pitch = new Set(hasLineup ? onPitch(starters, events, m) : active.map((p) => p.id));
  const played = playedSoFar(starters, events);

  const isSub = draft.type === "sub";
  const primaryList = active.filter((p) => pitch.has(p.id));
  const relatedList = isSub ? active.filter((p) => !pitch.has(p.id) && !(hasLineup && played.has(p.id))) : primaryList.filter((p) => p.id !== primary);
  const titles: Record<EventType, [MessageKey, MessageKey | null]> = {
    goal: ["md.whoScored", "md.assist"], own_goal: ["md.whoOwn", null],
    yellow: ["md.whoCard", null], red: ["md.whoCard", null], sub: ["md.whoOff", "md.whoOn"],
  };
  const [t1, t2] = titles[draft.type];
  const eventTitle: Record<EventType, MessageKey> = { goal: "ev.goal", own_goal: "ev.ownGoal", sub: "ev.sub", yellow: "ev.yellow", red: "ev.red" };
  const needsPlayer = draft.type !== "goal";

  async function save() {
    setError("");
    if (needsPlayer && !primary) return setError(t("prob.pick"));
    if (isSub && !related) return setError(t("prob.pickOn"));
    if (hasLineup) {
      const issue = eventIssue(starters, events.filter((e) => e.minute <= m), { type: draft.type, side: draft.side, playerId: primary, relatedPlayerId: related }, nameOf);
      if (issue) return setError(t(`prob.${issue.code}` as MessageKey, { name: issue.name ?? "" }));
    }
    setBusy(true);
    try { await onSave(m, primary, related); } catch (e) { setError(friendlyError(e)); setBusy(false); }
  }

  return (
    <Modal open onClose={onClose} title={t(eventTitle[draft.type])}>
      <div className="space-y-4">
        <label className="flex items-center gap-3 text-sm">{t("md.minute")}
          <input className="input-field !w-20 text-center" inputMode="numeric" value={minute} onChange={(e) => setMinute(e.target.value)} />
        </label>
        <PickList title={t(t1)} players={primaryList} value={primary} onChange={(id) => { setPrimary(id); if (id === related) setRelated(null); }} allowNone={draft.type === "goal"} noneLabel={t("md.skip")} empty={t("md.nobody")} />
        {t2 && <PickList title={t(t2)} players={relatedList} value={related} onChange={setRelated} allowNone={!isSub} noneLabel={t("md.noAssist")} empty={t("md.nobody")} />}
        {error && <p role="alert" className="text-no text-sm">{error}</p>}
        <div className="modal-actions">
          <button className="btn-ghost" onClick={onClose}>{t("c.cancel")}</button>
          <button className="btn-primary" disabled={busy} onClick={save}>{busy ? t("c.saving") : t("c.save")}</button>
        </div>
      </div>
    </Modal>
  );
}

function PickList({ title, players, value, onChange, allowNone, noneLabel, empty }: {
  title: string; players: Player[]; value: string | null; onChange: (id: string | null) => void; allowNone: boolean; noneLabel: string; empty: string;
}) {
  return (
    <fieldset>
      <legend className="text-sm font-medium text-soft mb-2">{title}</legend>
      <div className="flex flex-wrap gap-2">
        {allowNone && (
          <button type="button" aria-pressed={value === null} onClick={() => onChange(null)}
            className={cn("chip")}>{noneLabel}</button>
        )}
        {players.map((p) => (
          <button type="button" key={p.id} aria-pressed={value === p.id} onClick={() => onChange(p.id)}
            className={cn("chip !text-current", value !== p.id && "!text-chalk")}>
            {p.number != null && <span className="font-display font-medium opacity-60 tabular-nums">{p.number}</span>}{p.name}
          </button>
        ))}
        {players.length === 0 && <span className="text-xs text-muted">{empty}</span>}
      </div>
    </fieldset>
  );
}
