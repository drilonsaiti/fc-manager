"use client";
import { useEffect, useRef, useState } from "react";
import { useParams } from "next/navigation";
import { Check, CheckCircle2, ChevronRight, HelpCircle, MapPin, X } from "lucide-react";
import { formatKickoff, publicHeading } from "@/features/availability/logic";
import { useT, type MessageKey } from "@/i18n";
import { LangSwitch } from "@/components/ui/LangSwitch";
import { PageLoader } from "@/components/ui/LoadingSpinner";
import { cn } from "@/lib/utils/cn";
import { readSecretParam, stripSecretParam } from "@/lib/utils/secretParam";
import type { AvailabilityStatus, PublicEvent } from "@/types";

type Load = { state: "loading" } | { state: "missing" } | { state: "error" } | { state: "ready"; event: PublicEvent };

const OPTIONS: { status: AvailabilityStatus; label: MessageKey; icon: typeof Check; tone: string }[] = [
  { status: "yes", label: "pub.yes", icon: Check, tone: "bg-yes text-ink" },
  { status: "maybe", label: "pub.maybe", icon: HelpCircle, tone: "bg-maybe text-ink" },
  { status: "no", label: "pub.no", icon: X, tone: "bg-no text-ink" },
];

const since = (t: number) => Date.now() - t;

/** "Who am I" for a team, remembered on this phone only. A convenience, never proof of identity. */
interface Remembered { id: string; code: string | null }
const memKey = (teamId: string) => `fcm:me:${teamId}`;
function readMemory(teamId: string): Remembered | null {
  try {
    const v = JSON.parse(localStorage.getItem(memKey(teamId)) ?? "null") as Remembered | null;
    return v && typeof v.id === "string" ? { id: v.id, code: typeof v.code === "string" ? v.code : null } : null;
  } catch { return null; }
}
function writeMemory(teamId: string, v: Remembered): boolean {
  try { localStorage.setItem(memKey(teamId), JSON.stringify(v)); return true; } catch { return false; }
}
function forgetMemory(teamId: string) { try { localStorage.removeItem(memKey(teamId)); } catch { /* ignore */ } }

const savedKey = (kind: PublicEvent["kind"], s: AvailabilityStatus): MessageKey =>
  s === "yes" ? (kind === "match" ? "pub.savedYesMatch" : "pub.savedYesTraining") : s === "maybe" ? "pub.savedMaybe" : "pub.savedNo";

export default function PublicAvailabilityPage() {
  const { token } = useParams<{ token: string }>();
  const { t, locale } = useT();
  const [load, setLoad] = useState<Load>({ state: "loading" });
  const [me, setMe] = useState<string | null>(null);
  /** Personal code from the link (#p=) or remembered on this phone. It travels with every answer. */
  const [code, setCode] = useState<string | null>(null);
  const [answer, setAnswer] = useState<AvailabilityStatus | null>(null);
  /** True once an answer was sent from this page (vs. one loaded from an earlier visit). */
  const [justSaved, setJustSaved] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const [trap, setTrap] = useState("");
  const shownAt = useRef(0);

  useEffect(() => {
    shownAt.current = Date.now();
    let cancelled = false;
    const load = async (c: string | null) => {
      // The code travels in a header, not in the address, so it stays out of the server's access logs.
      const res = await fetch(`/api/public/${token}${c ? "?personal=1" : ""}`, { cache: "no-store", headers: c ? { "x-player-code": c } : undefined });
      if (res.status === 404) return null;
      if (!res.ok) throw new Error("load");
      return (await res.json()) as PublicEvent;
    };
    (async () => {
      try {
        const fromLink = readSecretParam("p");
        const first = await load(fromLink);
        if (cancelled) return;
        if (!first) return setLoad({ state: "missing" });
        let event = first;
        let known = event.me ? { id: event.me.id, code: fromLink } : null;

        // Not identified by the link: this phone may remember who this is (any link of this team).
        if (!known) {
          const saved = readMemory(event.teamId);
          if (saved?.code) {
            const again = await load(saved.code);
            if (cancelled) return;
            if (again?.me) { event = again; known = { id: again.me.id, code: saved.code }; }
            else forgetMemory(event.teamId);
          } else if (saved && event.roster.some((p) => p.id === saved.id)) {
            known = { id: saved.id, code: null };
          }
        }
        if (known) {
          setMe(known.id); setCode(known.code);
          // A personal link tells us what this player answered before, so they see it straight away.
          if (known.code && event.myStatus) setAnswer(event.myStatus);
          // The personal code is a secret: once this phone remembers it, take it out of the address
          // bar so it does not end up in screenshots, a re-shared link or the browser history.
          if (writeMemory(event.teamId, known) && fromLink && known.code === fromLink) stripSecretParam("p");
        }
        setLoad({ state: "ready", event });
      } catch {
        if (!cancelled) setLoad({ state: "error" });
      }
    })();
    // Opening a personal link while this event is already open changes only the part after "#",
    // which does not load the page again by itself.
    const onHash = () => { if (readSecretParam("p")) window.location.reload(); };
    window.addEventListener("hashchange", onHash);
    return () => { cancelled = true; window.removeEventListener("hashchange", onHash); };
  }, [token]);

  function choose(id: string | null) {
    setMe(id);
    setCode(null);
    setAnswer(null);
    setJustSaved(false);
    setError("");
    if (load.state === "ready") { if (id) writeMemory(load.event.teamId, { id, code: null }); else forgetMemory(load.event.teamId); }
  }

  async function send(status: AvailabilityStatus) {
    if (!me || busy) return;
    setBusy(true);
    setError("");
    try {
      const res = await fetch(`/api/public/${token}`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ playerId: me, status, code, website: trap, elapsedMs: since(shownAt.current) }),
      });
      if (res.ok) { setAnswer(status); setJustSaved(true); }
      else if (res.status === 409) setError(t("pub.errClosed"));
      else if (res.status === 429) setError(t("pub.errRate"));
      else setError(t("pub.errSave"));
    } catch {
      setError(t("pub.errSave"));
    } finally {
      setBusy(false);
    }
  }

  if (load.state === "loading") return <PageLoader />;
  if (load.state !== "ready") {
    return (
      <Shell>
        <h1 className="text-xl font-semibold mt-2">{load.state === "missing" ? t("pub.notFound") : t("pub.loadFail")}</h1>
        <p className="text-soft text-[15px] mt-2">
          {load.state === "missing" ? t("pub.notFoundHelp") : t("pub.loadFailHelp")}
        </p>
      </Shell>
    );
  }

  const { event } = load;
  const heading = publicHeading(event, {
    vs: t("m.vs"), training: t("tr.single"),
    kinds: { fitness: t("kind.fitness"), technical: t("kind.technical"), tactical: t("kind.tactical"), match_practice: t("kind.match_practice"), other: t("kind.other") },
  });
  const player = event.me && event.me.id === me ? event.me : event.roster.find((p) => p.id === me);
  const [hiBefore, hiAfter] = t("pub.hi", { name: "\u0000" }).split("\u0000");

  return (
    <Shell head={
      <>
        <p className="text-sm font-semibold text-card">{event.team}</p>
        <h1 className="title text-4xl mt-1.5 [overflow-wrap:anywhere]">{heading}</h1>
        <p className="mt-3 text-[15px]">{formatKickoff(new Date(event.startsAt), locale)}</p>
        {event.place && <p className="mt-1 text-sm text-soft flex items-start gap-1.5"><MapPin className="w-4 h-4 mt-0.5 shrink-0" aria-hidden />{event.place}</p>}
      </>
    }>
        {event.closed ? (
          <p className="surface p-4 text-[15px] text-soft">{t("pub.closed")}</p>
        ) : !player && event.strict ? (
          <p className="surface p-4 text-[15px] text-soft">{t("pub.personalOnly")}</p>
        ) : !player ? (
          <>
            <h2 className="text-lg font-semibold mb-3">{t("pub.who")}</h2>
            {event.roster.length === 0 ? (
              <p className="text-soft text-sm">{t("pub.emptySquad")}</p>
            ) : (
              <ul className="surface divide-y divide-line overflow-hidden">
                {event.roster.map((p) => (
                  <li key={p.id}>
                    <button onClick={() => choose(p.id)} className="w-full pl-2 pr-4 min-h-14 text-left flex items-center gap-3 hover:bg-chalk/5 active:bg-chalk/10 transition-colors">
                      <span className="w-10 shrink-0 text-center font-display font-semibold text-xl text-soft tabular-nums">{p.number ?? ""}</span>
                      <span className="flex-1 min-w-0 font-medium [overflow-wrap:anywhere]">{p.name}</span>
                      <ChevronRight className="w-4 h-4 text-muted" aria-hidden />
                    </button>
                  </li>
                ))}
              </ul>
            )}
          </>
        ) : (
          <>
            <p className="text-[17px] text-soft mb-4">
              {hiBefore}<strong className="text-chalk font-semibold">{player.name}</strong>{hiAfter}{" "}
              {!code && <button className="underline underline-offset-4 decoration-muted hover:text-chalk" onClick={() => choose(null)}>{t("pub.notYou")}</button>}
            </p>
            <div className="grid gap-2.5">
              {OPTIONS.map(({ status, label: text, icon: Icon, tone }) => {
                const picked = answer === status;
                return (
                  <button key={status} disabled={busy} onClick={() => send(status)} aria-pressed={picked}
                    className={cn("rounded-2xl min-h-[4.5rem] px-5 text-lg font-semibold flex items-center gap-3.5 text-left active:scale-[0.98] transition-[background-color,color,opacity,transform]",
                      // Before an answer all three are in full colour; afterwards only the chosen one is.
                      !answer || picked ? tone : "bg-raised border border-line text-soft", busy && "opacity-60")}>
                    <Icon className="w-6 h-6 shrink-0" strokeWidth={2.25} aria-hidden /><span className="flex-1">{t(text)}</span>
                    {picked && <CheckCircle2 className="w-6 h-6 shrink-0" aria-hidden />}
                  </button>
                );
              })}
            </div>
            {answer && justSaved && <p role="status" className="mt-5 text-[15px]"><strong className="font-semibold">{t(savedKey(event.kind, answer))}.</strong> <span className="text-soft">{t("pub.canChange")}</span></p>}
            {answer && !justSaved && (
              <p role="status" className="mt-5 text-soft text-[15px]">
                {t("pub.current", { answer: t(OPTIONS.find((o) => o.status === answer)!.label) })}
              </p>
            )}
            {error && <p role="alert" className="mt-5 text-no text-[15px]">{error}</p>}
          </>
        )}

      {/* Honeypot: invisible to people, tempting to bots */}
      <div aria-hidden="true" style={{ position: "absolute", left: "-10000px", width: 1, height: 1, overflow: "hidden" }}>
        <label>Website<input tabIndex={-1} autoComplete="off" name="website" value={trap} onChange={(e) => setTrap(e.target.value)} /></label>
      </div>
    </Shell>
  );
}

/** Match on the pitch at the top, the question below: nothing else, because players open this between two other things. */
function Shell({ head, children }: { head?: React.ReactNode; children: React.ReactNode }) {
  return (
    <main className="min-h-dvh bg-ground">
      <div className="stripes border-b border-line">
        <div className="max-w-md mx-auto px-5 pt-[calc(1rem+env(safe-area-inset-top))] pb-6">
          <div className="flex items-center justify-between gap-3"><span className="font-display font-medium tracking-wide text-soft whitespace-nowrap">FC Manager</span><LangSwitch /></div>
          {head && <div className="mt-7">{head}</div>}
        </div>
      </div>
      <div className="relative max-w-md mx-auto px-5 py-6 pb-12">{children}</div>
    </main>
  );
}
