"use client";
import { useCallback, useEffect, useRef, useState } from "react";
import { Check, HelpCircle, MapPin, Plane, X } from "lucide-react";
import { CalendarLinks } from "@/components/public/CalendarLinks";
import { PlayerShell } from "@/components/public/PlayerShell";
import { ReminderSwitch, useReminderState } from "@/components/public/ReminderSwitch";
import { AbsenceEditor } from "@/components/squad/AbsenceEditor";
import { DateTile } from "@/components/ui/DateTile";
import { Field } from "@/components/ui/Field";
import { PageLoader } from "@/components/ui/LoadingSpinner";
import { Section } from "@/components/ui/Section";
import { Toast } from "@/components/ui/Toast";
import { codeFrom, forgetMemory, rememberLast, rememberedClubs, writeMemory, type RememberedClub } from "@/features/me/memory";
import { isOpen, type HomeEvent, type HomeResult, type PlayerHome } from "@/features/me/types";
import { useNotice } from "@/hooks/useNotice";
import { trDyn, useT, type MessageKey } from "@/i18n";
import { formatTime } from "@/i18n/dates";
import { isAppleMobile } from "@/lib/push/client";
import { cn } from "@/lib/utils/cn";
import { readSecretParam, stripSecretParam } from "@/lib/utils/secretParam";
import type { AvailabilityStatus } from "@/types";

const SHOWN = 8;
const since = (t: number) => Date.now() - t;
const ANSWERS: { status: AvailabilityStatus; label: MessageKey; icon: typeof Check; tone: string }[] = [
  { status: "yes", label: "me.yes", icon: Check, tone: "bg-yes border-yes text-ink" },
  { status: "maybe", label: "me.maybe", icon: HelpCircle, tone: "bg-maybe border-maybe text-ink" },
  { status: "no", label: "me.no", icon: X, tone: "bg-no border-no text-ink" },
];

type View = { state: "loading" } | { state: "welcome" } | { state: "invalid" } | { state: "error" } | { state: "ready"; home: PlayerHome; code: string };

async function fetchHome(code: string): Promise<PlayerHome | "gone"> {
  // The code travels in a header, not in the address, so it stays out of the server's access logs.
  const res = await fetch("/api/me", { cache: "no-store", headers: { "x-player-code": code } });
  if (res.status === 404) return "gone";
  if (!res.ok) throw new Error("load");
  return (await res.json()) as PlayerHome;
}

/** One page for the whole season: everything a player has to answer, and what they have done so far. */
export default function PlayerPage() {
  const { t } = useT();
  const [view, setView] = useState<View>({ state: "loading" });
  const [clubs, setClubs] = useState<RememberedClub[]>([]);
  const { notice, ok, fail } = useNotice();
  const loadedAt = useRef(0);

  const open = useCallback(async (code: string | null) => {
    const known = rememberedClubs();
    const use = code ?? known[0]?.code;
    if (!use) return setView({ state: "welcome" });
    try {
      const home = await fetchHome(use);
      if (home === "gone") {
        const old = known.find((c) => c.code === use);
        if (old) forgetMemory(old.teamId);
        setClubs(rememberedClubs());
        return setView({ state: "invalid" });
      }
      loadedAt.current = Date.now();
      const kept = writeMemory(home.team.id, { id: home.me.id, code: use, team: home.team.name });
      rememberLast(home.team.id);
      // Out of the address bar once this phone remembers it. Not on an iPhone: there a page on the
      // Home Screen has its own memory, so the address is the only way the code gets there.
      if (kept && readSecretParam("k") && !isAppleMobile()) stripSecretParam("k");
      setClubs(rememberedClubs());
      setView({ state: "ready", home, code: use });
    } catch {
      // Keep what is on the screen when a refresh fails.
      setView((v) => (v.state === "ready" && v.code === use ? v : { state: "error" }));
    }
  }, []);

  const current = view.state === "ready" ? view.code : null;
  const now = useRef(current);
  useEffect(() => { now.current = current; }, [current]);

  useEffect(() => {
    void (async () => { await open(readSecretParam("k")); })();
    const onHash = () => { const c = readSecretParam("k"); if (c && c !== now.current) { setView({ state: "loading" }); void open(c); } };
    // Back on the page (from WhatsApp, or by tapping a reminder): what changed meanwhile shows up.
    const again = () => { if (now.current && document.visibilityState === "visible" && since(loadedAt.current) > 60_000) void open(now.current); };
    const fromReminder = () => { if (now.current) void open(now.current); };
    window.addEventListener("hashchange", onHash);
    document.addEventListener("visibilitychange", again);
    navigator.serviceWorker?.addEventListener("message", fromReminder);
    return () => {
      window.removeEventListener("hashchange", onHash);
      document.removeEventListener("visibilitychange", again);
      navigator.serviceWorker?.removeEventListener("message", fromReminder);
    };
  }, [open]);

  function go(code: string) {
    if (readSecretParam("k")) stripSecretParam("k");
    setView({ state: "loading" });
    void open(code);
  }

  if (view.state === "loading") return <PageLoader />;
  if (view.state === "error") {
    return (
      <PlayerShell>
        <h1 className="text-xl font-semibold mt-2">{t("pub.loadFail")}</h1>
        <p className="text-soft text-[15px] mt-2">{t("pub.loadFailHelp")}</p>
      </PlayerShell>
    );
  }
  if (view.state !== "ready") {
    return (
      <PlayerShell>
        <h1 className="text-xl font-semibold mt-2">{t(view.state === "invalid" ? "me.invalid" : "me.welcome")}</h1>
        <p className="text-soft text-[15px] mt-2">{t(view.state === "invalid" ? "me.invalidHelp" : "me.welcomeHelp")}</p>
        <PasteLink onCode={go} />
        {clubs.length > 0 && <div className="mt-8"><ClubChips clubs={clubs} current={null} onPick={go} /></div>}
      </PlayerShell>
    );
  }

  const { home, code } = view;
  const waiting = home.events.filter(isOpen).length, any = home.events.some((e) => !e.cancelled);
  const patch = (token: string, change: Partial<HomeEvent>) =>
    setView((v) => (v.state === "ready" && v.code === code ? { ...v, home: { ...v.home, events: v.home.events.map((e) => (e.token === token ? { ...e, ...change } : e)) } } : v));

  return (
    <PlayerShell wide head={
      <div className="flex items-end justify-between gap-4">
        <div className="min-w-0">
          <p className="text-sm font-semibold text-card">{home.team.name}</p>
          <h1 className="title text-4xl mt-1.5 [overflow-wrap:anywhere]">{t("me.hi", { name: home.me.name })}</h1>
          {any && <p className="mt-3 text-[15px]" aria-live="polite">{waiting > 0 ? t("me.open", { n: waiting }) : t("me.allDone")}</p>}
        </div>
        {home.me.number != null && <span className="font-display font-semibold text-7xl leading-[.8] tabular-nums text-chalk/25 shrink-0" aria-hidden>{home.me.number}</span>}
      </div>
    }>
      <Toast notice={notice} />
      {clubs.length > 1 && <div className="mb-6"><ClubChips clubs={clubs} current={home.team.id} onPick={go} /></div>}
      <div className="grid gap-10 lg:grid-cols-[minmax(0,1fr)_21rem] items-start">
        <Events key={home.team.id} home={home} code={code} onAnswer={patch} onError={fail} />
        <div className="grid gap-10 min-w-0">
          <Away key={code} home={home} code={code} refresh={() => open(code)} ok={ok} fail={fail} />
          <SeasonNumbers home={home} />
          <Section title={t("me.cal")}>
            <p className="text-sm text-soft">{t("me.calHelp")}</p>
            <CalendarLinks token={home.calendarToken} onCopied={(done) => (done ? ok(t("c.copied")) : fail(t("c.copyFail")))} />
          </Section>
          <Reminders playerId={home.me.id} code={code} fail={() => fail(t("pub.errSave"))} />
          <button className="justify-self-start min-h-11 text-sm text-muted text-left underline underline-offset-4 decoration-line hover:text-chalk"
            onClick={() => { forgetMemory(home.team.id); if (readSecretParam("k")) stripSecretParam("k"); setClubs(rememberedClubs()); setView({ state: "welcome" }); }}>
            {t("me.forget")}
          </button>
        </div>
      </div>
    </PlayerShell>
  );
}

function ClubChips({ clubs, current, onPick }: { clubs: RememberedClub[]; current: string | null; onPick: (code: string) => void }) {
  const { t } = useT();
  return (
    <div role="group" aria-label={t("me.clubs")} className="flex flex-wrap gap-2">
      {clubs.slice().sort((a, b) => a.team.localeCompare(b.team)).map((c) => (
        <button key={c.teamId} className="chip" aria-pressed={c.teamId === current} onClick={() => { if (c.teamId !== current) onPick(c.code); }}>{c.team || "FC Manager"}</button>
      ))}
    </div>
  );
}

function PasteLink({ onCode }: { onCode: (code: string) => void }) {
  const { t } = useT();
  const [text, setText] = useState("");
  const [bad, setBad] = useState(false);
  return (
    <form className="mt-6 space-y-3" onSubmit={(e) => { e.preventDefault(); const c = codeFrom(text); if (c) onCode(c); else setBad(true); }}>
      <Field label={t("me.paste")}>
        <input className="input-field" value={text} onChange={(e) => { setText(e.target.value); setBad(false); }} autoComplete="off" autoCapitalize="off" spellCheck={false} />
      </Field>
      {bad && <p role="alert" className="text-no text-sm">{t("me.pasteErr")}</p>}
      <button className="btn-primary w-full !min-h-12">{t("me.pasteBtn")}</button>
    </form>
  );
}

function Events({ home, code, onAnswer, onError }: {
  home: PlayerHome; code: string; onAnswer: (token: string, change: Partial<HomeEvent>) => void; onError: (text: string) => void;
}) {
  const { t } = useT();
  const [all, setAll] = useState(false);
  const [busy, setBusy] = useState<string | null>(null);
  const shownAt = useRef(0);
  useEffect(() => { shownAt.current = Date.now(); }, []);

  async function answer(e: HomeEvent, status: AvailabilityStatus) {
    if (busy === e.token || (e.answer === status && !e.away)) return;
    setBusy(e.token);
    // The button reacts at once; if saving fails it goes back.
    onAnswer(e.token, { answer: status, away: false });
    try {
      const res = await fetch(`/api/public/${e.token}`, {
        method: "POST", headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ playerId: home.me.id, status, code, website: "", elapsedMs: since(shownAt.current) }),
      });
      if (!res.ok) {
        onAnswer(e.token, { answer: e.answer, away: e.away, ...(res.status === 409 ? { closed: true } : {}) });
        onError(t(res.status === 409 ? "pub.errClosed" : res.status === 429 ? "pub.errRate" : "pub.errSave"));
      }
    } catch {
      onAnswer(e.token, { answer: e.answer, away: e.away });
      onError(t("pub.errSave"));
    }
    setBusy((b) => (b === e.token ? null : b));
  }

  const list = all ? home.events : home.events.slice(0, SHOWN);
  return (
    <Section title={t("me.next")}>
      {home.events.length === 0 ? <p className="surface p-4 text-[15px] text-soft">{t("me.nothing")}</p> : (
        <ul className="surface divide-y divide-line overflow-hidden">
          {list.map((e) => <EventRow key={e.token} e={e} busy={busy === e.token} onAnswer={(s) => answer(e, s)} />)}
        </ul>
      )}
      {!all && home.events.length > SHOWN && <button className="btn-secondary w-full" onClick={() => setAll(true)}>{t("me.more", { n: home.events.length })}</button>}
    </Section>
  );
}

function EventRow({ e, busy, onAnswer }: { e: HomeEvent; busy: boolean; onAnswer: (s: AvailabilityStatus) => void }) {
  const { t } = useT();
  const at = new Date(e.startsAt);
  const name = e.event === "match" ? `${t(e.isHome === false ? "m.at" : "m.vs")} ${e.opponent}` : e.kind ? `${t("tr.single")}: ${trDyn(`kind.${e.kind}`, e.kind)}` : t("tr.single");
  return (
    <li className="flex gap-3 sm:gap-4 pl-2 pr-3 sm:px-4 py-4">
      <DateTile date={at} tone={e.cancelled ? "off" : isOpen(e) ? "next" : "quiet"} />
      <div className="flex-1 min-w-0">
        <h3 className={cn("text-[15px] sm:text-base leading-snug [overflow-wrap:anywhere]", e.event === "match" ? "font-semibold" : "font-medium", e.cancelled && "line-through text-muted")}>{name}</h3>
        <p className="mt-0.5 text-[13px] text-soft">
          {formatTime(at)}{e.place && <span className="text-muted"> <MapPin className="inline w-3.5 h-3.5 -mt-0.5" aria-hidden /> {e.place}</span>}
        </p>
        {e.cancelled ? <p className="mt-1.5 text-sm font-semibold text-no">{t("c.cancelled")}</p> : e.closed ? (
          <p className="mt-1.5 text-[13px] text-soft">{e.answer ? t("pub.closed") + " " + t(ANSWERS.find((a) => a.status === e.answer)!.label) : t("pub.closed")}</p>
        ) : (
          <>
            <div role="group" aria-label={name} className={cn("mt-3 grid grid-cols-[1fr_1.35fr_1fr] sm:grid-cols-3 gap-1.5 sm:max-w-sm", busy && "opacity-70")}>
              {ANSWERS.map(({ status, label, icon: Icon, tone }) => (
                <button key={status} aria-pressed={e.answer === status} onClick={() => onAnswer(status)}
                  className={cn("min-h-11 min-w-0 px-1 rounded-[10px] border text-sm font-semibold inline-flex items-center justify-center gap-1 active:scale-[0.97] transition-[background-color,border-color,color,transform]",
                    e.answer === status ? tone : isOpen(e) ? "bg-raised border-chalk/25 text-chalk hover:border-chalk/50" : "border-line text-muted hover:text-chalk hover:border-chalk/35")}>
                  <Icon className="w-4 h-4 shrink-0 max-[429px]:hidden" strokeWidth={2.25} aria-hidden /><span className="truncate">{t(label)}</span>
                </button>
              ))}
            </div>
            {e.away && <p className="mt-2 text-[13px] text-soft flex items-center gap-1.5"><Plane className="w-3.5 h-3.5" aria-hidden />{t("me.away")}</p>}
          </>
        )}
      </div>
    </li>
  );
}

function SeasonNumbers({ home }: { home: PlayerHome }) {
  const { t } = useT();
  const { stats, training, results } = home;
  if (stats.appearances === 0 && training.held === 0 && results.length === 0) return null;
  const numbers: [MessageKey, string | number][] = [["me.apps", stats.appearances], ["me.goals", stats.goals], ["me.assists", stats.assists], ["me.training", `${training.attended}/${training.held}`]];
  return (
    <Section title={t("me.season")}>
      <dl className="surface grid grid-cols-4 divide-x divide-line">
        {numbers.map(([label, value]) => (
          <div key={label} className="flex flex-col-reverse items-center justify-end gap-1.5 px-1 py-4 text-center">
            <dt className="text-[11px] sm:text-xs leading-tight text-muted [overflow-wrap:anywhere]">{t(label)}</dt>
            <dd className="font-display font-semibold text-[28px] leading-none tabular-nums">{value}</dd>
          </div>
        ))}
      </dl>
      {results.length > 0 && (
        <>
          <h3 className="pt-3 text-[13px] font-medium text-soft">{t("me.results")}</h3>
          <ul className="surface divide-y divide-line">{results.map((r) => <ResultRow key={r.startsAt + r.opponent} r={r} />)}</ul>
        </>
      )}
    </Section>
  );
}

function ResultRow({ r }: { r: HomeResult }) {
  const { t } = useT();
  const us = r.ourScore ?? 0, them = r.theirScore ?? 0;
  const mine = [r.minutes ? t("me.minutes", { n: r.minutes }) : "", r.goals ? t("me.goalsN", { n: r.goals }) : "", r.assists ? t("me.assistsN", { n: r.assists }) : ""].filter(Boolean).join(", ");
  return (
    <li className="flex items-center gap-3 pl-2 pr-3 py-2.5">
      <DateTile date={new Date(r.startsAt)} />
      <span className="flex-1 min-w-0">
        <span className="block text-[15px] font-medium leading-snug [overflow-wrap:anywhere]">{r.opponent}</span>
        {mine && <span className="block text-[13px] text-soft">{mine}</span>}
      </span>
      <span className={cn("font-display font-semibold text-lg tabular-nums px-2.5 py-1 rounded-lg whitespace-nowrap", us > them ? "bg-yes/15 text-yes" : us < them ? "bg-no/15 text-no" : "bg-chalk/10 text-chalk")}>{us}–{them}</span>
    </li>
  );
}

function Away({ home, code, refresh, ok, fail }: { home: PlayerHome; code: string; refresh: () => Promise<void>; ok: (s: string) => void; fail: (s: string) => void }) {
  const { t } = useT();
  const send = async (body: Record<string, unknown>): Promise<"ok" | "invalid" | "failed"> => {
    try {
      const res = await fetch("/api/me", { method: "POST", headers: { "Content-Type": "application/json", "x-player-code": code }, body: JSON.stringify(body) });
      return res.ok ? "ok" : res.status === 400 ? "invalid" : "failed";
    } catch { return "failed"; }
  };
  return (
    <Section title={t("me.absTitle")}>
      <p className="text-sm text-soft">{t("me.absHelp")}</p>
      <AbsenceEditor absences={home.absences.map((a) => ({ id: a.id, startsAt: new Date(a.startsAt), endsAt: new Date(a.endsAt), note: a.note }))}
        onAdd={async (start, end, note) => {
          const done = await send({ action: "away", from: start.toISOString(), to: end.toISOString(), note });
          if (done !== "ok") return t(done === "invalid" ? "me.absErr" : "pub.errSave");
          await refresh(); ok(t("me.absSaved"));
          return null;
        }}
        onRemove={async (id) => { if (await send({ action: "back", id }) === "ok") { await refresh(); ok(t("me.absRemoved")); } else fail(t("pub.errSave")); }} />
    </Section>
  );
}

function Reminders({ playerId, code, fail }: { playerId: string; code: string; fail: () => void }) {
  const { t } = useT();
  const send = useCallback(async (body: Record<string, unknown>) => {
    try { return (await fetch("/api/me", { method: "POST", headers: { "Content-Type": "application/json", "x-player-code": code }, body: JSON.stringify(body) })).ok; } catch { return false; }
  }, [code]);
  const scope = `player:${playerId}`;
  const [state, setState] = useReminderState(scope, send);
  if (state === "none") return null;
  return (
    <Section title={t("me.rem")}>
      <p className="text-sm text-soft">{t("me.remHelp")}</p>
      <ReminderSwitch scope={scope} state={state} setState={setState} send={send} onError={fail} />
    </Section>
  );
}
