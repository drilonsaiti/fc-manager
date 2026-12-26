"use client";
import { useState, type FormEvent } from "react";
import useSWR from "swr";
import { Search, Swords } from "lucide-react";
import { useAuth } from "@/contexts/AuthContext";
import { loadChallengeInbox, challengeApi } from "@/lib/public/challenges";
import type { GameFormat } from "@/features/formats/config";
import Link from "next/link";
import { useT } from "@/i18n";
import { defaultKickoff, fromLocalInput, shortDate, toLocalInput } from "@/lib/utils/datetime";
import { cn } from "@/lib/utils/cn";
import { useNotice } from "@/hooks/useNotice";
import { Badge } from "@/components/ui/Badge";
import { EmptyState } from "@/components/ui/EmptyState";
import { Field } from "@/components/ui/Field";
import { PageHeader } from "@/components/ui/PageHeader";
import { Section } from "@/components/ui/Section";
import { Toast } from "@/components/ui/Toast";
import { useInvalidate } from "@/hooks/data";

interface Challenge {
  id: string; format: GameFormat; startsAt: string; endsAt: string | null; location: string;
  level: string; notes: string; status: string; expiresAt: string;
}
interface RequestRow {
  id: string; challengeId: string; challengeTeamId: string; teamId: string; teamName: string; message: string;
  status: string; createdAt: string; homeMatchId: string | null; awayMatchId: string | null;
  format: GameFormat; startsAt: string; location: string; challengeStatus: string;
}
interface Inbox { challenges: Challenge[]; requests: RequestRow[]; notifications: { id: string; kind: string; payload: Record<string, string>; readAt: string | null }[] }

/** Colour of a status: waiting is quiet, agreed is green, over is red. */
/** After a "no" the challenge is open again for others, but for this club the answer was no. */
const outcome = (r: { status: string; challengeStatus: string }) => (r.status === "declined" || r.status === "cancelled" ? r.status : r.challengeStatus);
const STATUS_TONE: Record<string, string> = { accepted: "maybe", confirmed: "yes", declined: "no", cancelled: "no" };

export default function ChallengesPage() {
  const { t, locale } = useT();
  const { team, canManage, userId } = useAuth();
  const { notice, ok, fail } = useNotice(4000);
  const invalidate = useInvalidate();
  /** Says why something failed (too many requests, no longer available …) instead of a bare "failed". */
  const explain = (e: unknown) => {
    const code = e instanceof Error ? e.message : "";
    return code === "rate_limited" ? t("err.tooMany") : code === "not_found" ? t("admin.gone")
      : code === "not_allowed" ? t("err.permission") : code === "invalid" || code === "bad_request" ? t("err.invalid")
      : /fetch|network|load failed/i.test(code) ? t("err.network") : t("admin.error");
  };
  const { data, mutate } = useSWR<Inbox>(userId && team && canManage ? ["challenge-inbox", userId, team.id] : null, () => loadChallengeInbox(team!.id) as Promise<Inbox>);
  const [format, setFormat] = useState<GameFormat>(team?.defaultFormat ?? "11v11");
  const [when, setWhen] = useState(toLocalInput(defaultKickoff()));
  const [location, setLocation] = useState("");
  const [level, setLevel] = useState("any");
  const [notes, setNotes] = useState("");
  const [busy, setBusy] = useState(false);

  async function create(e: FormEvent) {
    e.preventDefault();
    const startsAt = fromLocalInput(when);
    if (!team || !startsAt || !location.trim()) return fail(t("err.invalid"));
    if (startsAt.getTime() <= Date.now()) return fail(t("admin.pastDate"));
    setBusy(true);
    try {
      await challengeApi({ action: "create", teamId: team.id, format, startsAt: startsAt.toISOString(), location, level, notes });
      setNotes(""); await mutate(); ok(t("admin.saved"));
    } catch (err) { fail(explain(err)); } finally { setBusy(false); }
  }

  async function action(body: { action: string; requestId?: string; challengeId?: string; notificationId?: string; accept?: boolean }) {
    setBusy(true);
    try {
      await challengeApi(body); await mutate(); ok(t("admin.saved"));
      // Accepting adds a match to the calendar, cancelling can cancel one.
      if (body.action === "respond" || body.action === "cancel") void invalidate("matches");
    } catch (err) { fail(explain(err)); await mutate(); } finally { setBusy(false); }
  }

  if (!team || !canManage) return null;
  const incoming = (data?.requests ?? []).filter((r) => r.challengeTeamId === team.id && r.status === "requested");
  const outgoing = (data?.requests ?? []).filter((r) => r.teamId === team.id);
  const challenges = data?.challenges ?? [], notifications = data?.notifications ?? [];
  const nothing = !!data && incoming.length + outgoing.length + challenges.length + notifications.length === 0;
  const line = (f: GameFormat, startsAt: string) => `${t(`fmt.${f}` as "fmt.11v11")}, ${shortDate(new Date(startsAt), locale)}`;
  return (
    <div className="space-y-8">
      <Toast notice={notice} />
      <PageHeader title={t("admin.challenges")} actions={<Link className="btn-secondary" href="/teams"><Search className="w-4 h-4" aria-hidden />{t("pub.title")}</Link>} />

      <div className="grid gap-8 lg:grid-cols-[minmax(0,1fr)_22rem] lg:gap-10 items-start">
        <div className="space-y-8 min-w-0">
          {/* Requests that wait for this coach's answer come first; sections without anything in them are left out. */}
          {incoming.length > 0 && <Section title={t("admin.incoming")}>{incoming.map((r) => (
            <article key={r.id} className="stripes border border-line rounded-2xl p-5 space-y-3">
              <div><p className="title text-2xl">{r.teamName}</p><p className="mt-1.5 text-sm">{line(r.format, r.startsAt)}</p><p className="text-sm text-soft">{r.location}</p></div>
              {r.message && <p className="text-sm text-soft border-l-2 border-line pl-3">{r.message}</p>}
              <div className="flex gap-2"><button disabled={busy} className="btn-primary" onClick={() => action({ action: "respond", requestId: r.id, accept: true })}>{t("admin.accept")}</button>
                <button disabled={busy} className="btn-secondary" onClick={() => action({ action: "respond", requestId: r.id, accept: false })}>{t("admin.decline")}</button></div>
            </article>))}</Section>}

          {outgoing.length > 0 && <Section title={t("admin.outgoing")}><ul className="surface divide-y divide-line">{outgoing.map((r) => (
            <li key={r.id} className="flex flex-wrap items-center gap-3 px-4 py-3.5">
              <div className="flex-1 min-w-48"><p className="font-semibold text-[15px]">{line(r.format, r.startsAt)}</p><p className="mt-0.5 text-[13px] text-soft">{r.location}</p></div>
              <Badge variant={STATUS_TONE[outcome(r)]}>{t(`admin.status.${outcome(r)}` as "admin.status.open")}</Badge>
              {r.status === "requested" && <button className="btn-ghost" disabled={busy} onClick={() => action({ action: "cancel_request", requestId: r.id })}>{t("admin.cancel")}</button>}
              {r.status === "accepted" && r.challengeStatus === "accepted" && <button className="btn-primary" disabled={busy} onClick={() => action({ action: "confirm", requestId: r.id })}>{t("admin.confirm")}</button>}
            </li>))}</ul></Section>}

          {challenges.length > 0 && <Section title={t("admin.open")}><ul className="surface divide-y divide-line">{challenges.map((c) => (
            <li key={c.id} className="flex flex-wrap items-center gap-3 px-4 py-3.5">
              <div className="flex-1 min-w-48"><p className="font-semibold text-[15px]">{line(c.format, c.startsAt)}</p><p className="mt-0.5 text-[13px] text-soft">{c.location}</p></div>
              <Badge variant={STATUS_TONE[c.status]}>{t(`admin.status.${c.status}` as "admin.status.open")}</Badge>
              <button className="btn-ghost" disabled={busy} onClick={() => action({ action: "cancel", challengeId: c.id })}>{t("admin.cancel")}</button>
            </li>))}</ul></Section>}

          {notifications.length > 0 && <Section title={t("admin.notifications")}><ul className="surface divide-y divide-line">{notifications.map((n) => (
            <li key={n.id} className="flex items-center gap-3 pl-4 pr-2 min-h-12 py-2 text-sm">
              <span className={cn("w-2 h-2 rounded-full shrink-0", n.readAt ? "bg-transparent" : "bg-card")} aria-hidden />
              <span className={cn("flex-1", n.readAt && "text-soft")}>{n.kind === "challenge_request" ? t("admin.notice.request") : t("admin.notice.status", { status: t(`admin.status.${n.payload.status ?? "open"}` as "admin.status.open") })}</span>
              {n.readAt ? <span className="text-[13px] text-muted pr-2">{t("admin.read")}</span> : <button className="btn-ghost" disabled={busy} onClick={() => action({ action: "read_notification", notificationId: n.id })}>{t("admin.markRead")}</button>}
            </li>))}</ul></Section>}

          {nothing && <EmptyState icon={Swords} title={t("admin.empty")} description={t("pub.intro")} action={<Link className="btn-secondary" href="/teams">{t("pub.title")}</Link>} />}
        </div>

        <Section title={t("admin.newChallenge")} className="lg:sticky lg:top-9">
          <form onSubmit={create} className="surface p-4 sm:p-5 grid grid-cols-2 gap-4">
            <Field label={t("fmt.label")}><select className="input-field" value={format} onChange={(e) => setFormat(e.target.value as GameFormat)}>
              {team.formats.map((x) => <option key={x} value={x}>{t(`fmt.${x}` as "fmt.11v11")}</option>)}
            </select></Field>
            <Field label={t("pub.challengeLevel")}><select className="input-field" value={level} onChange={(e) => setLevel(e.target.value)}>
              {(["any", "beginner", "recreational", "intermediate", "competitive", "elite"] as const).map((x) => <option key={x} value={x}>{t(`level.${x}` as "level.any")}</option>)}
            </select></Field>
            <div className="col-span-2"><Field label={t("pub.challengeTime")}><input className="input-field" type="datetime-local" value={when} onChange={(e) => setWhen(e.target.value)} /></Field></div>
            <div className="col-span-2"><Field label={t("pub.challengeLocation")}><input className="input-field" value={location} onChange={(e) => setLocation(e.target.value)} maxLength={120} /></Field></div>
            <div className="col-span-2"><Field label={t("pub.requestMessage")}><textarea className="input-field" rows={2} value={notes} onChange={(e) => setNotes(e.target.value)} maxLength={1000} /></Field></div>
            <button className="btn-primary col-span-2 !min-h-12" disabled={busy}>{busy ? t("c.wait") : t("admin.post")}</button>
          </form>
        </Section>
      </div>
    </div>
  );
}
