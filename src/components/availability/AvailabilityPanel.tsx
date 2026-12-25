"use client";
import { useMemo } from "react";
import { Bell, Check, ChevronDown, Copy, HelpCircle, Link2, Lock, MessageCircle, Unlock, UserCheck, X } from "lucide-react";
import { useAuth } from "@/contexts/AuthContext";
import { useAvailability } from "@/hooks/data";
import { resetShareLink, setResponse, setAttended } from "@/lib/db/responses";
import { setResponsesOpen as setMatchOpen } from "@/lib/db/matches";
import { setTrainingResponsesOpen } from "@/lib/db/trainings";
import { friendlyError } from "@/lib/db/util";
import { buildInviteText, buildPersonalLinksText, buildPersonalUrl, buildReminderText, buildShareUrl, whatsappUrl } from "@/features/availability/logic";
import { messageLabels } from "@/i18n/labels";
import { useT, type MessageKey } from "@/i18n";
import { copyText } from "@/lib/utils/clipboard";
import { cn } from "@/lib/utils/cn";
import { noticeProps, useNotice } from "@/hooks/useNotice";
import type { AvailabilityState, AvailabilityStatus, EventKind, Player, Response } from "@/types";

const META: Record<AvailabilityState, { label: MessageKey; dot: string }> = {
  yes: { label: "av.yes", dot: "bg-green-500" },
  maybe: { label: "av.maybe", dot: "bg-amber-400" },
  none: { label: "av.none", dot: "bg-pitch-500" },
  no: { label: "av.no", dot: "bg-red-500" },
};
const ORDER: AvailabilityState[] = ["yes", "maybe", "none", "no"];

interface Props {
  kind: EventKind;
  eventId: string;
  title: string;
  startsAt: Date;
  place: string;
  shareToken: string;
  responsesOpen: boolean;
  /** Matches that are live/finished no longer take answers. */
  locked?: boolean;
  players: Player[];
  onOpenChange: () => void;
  /** Trainings: show "who came" toggles. */
  showAttendance?: boolean;
}

export function AvailabilityPanel(p: Props) {
  const { t, locale } = useT();
  const { team, canManage } = useAuth();
  const { rows, summary, responses, mutate } = useAvailability(p.kind, p.eventId, p.players, !p.locked && p.responsesOpen && !p.showAttendance);
  const { notice, ok, fail } = useNotice(2500);
  const url = typeof window === "undefined" ? "" : buildShareUrl(window.location.origin, p.shareToken);
  const attended = useMemo(() => new Set(responses.filter((r) => r.attended).map((r) => r.playerId)), [responses]);
  const sortedRows = useMemo(
    () => [...rows].sort((a, b) => ORDER.indexOf(a.status) - ORDER.indexOf(b.status) || a.player.name.localeCompare(b.player.name)),
    [rows],
  );
  const activePlayers = useMemo(() => p.players.filter((x) => x.active), [p.players]);

  async function copy(text: string, done: string) {
    if (await copyText(text)) ok(done); else fail(t("c.copyFail"));
  }

  /** Updates the list immediately, then saves; rolls back if saving fails. */
  async function optimistic(change: (list: Response[]) => Response[], save: () => Promise<void>) {
    try {
      await mutate(async (current) => { await save(); return change(current ?? []); }, {
        optimisticData: (current) => change(current ?? []),
        rollbackOnError: true,
        revalidate: false,
      });
    } catch (e) { fail(friendlyError(e)); }
  }

  const upsert = (list: Response[], playerId: string, patch: Partial<Response>): Response[] => {
    const found = list.find((r) => r.playerId === playerId);
    if (found) return list.map((r) => (r.playerId === playerId ? { ...r, ...patch, updatedAt: new Date() } : r));
    return [...list, { playerId, status: null, attended: false, updatedAt: new Date(), ...patch }];
  };

  function answer(playerId: string, status: AvailabilityStatus) {
    if (!team) return;
    return optimistic((l) => upsert(l, playerId, { status }), () => setResponse(p.kind, p.eventId, team.id, playerId, status));
  }

  function toggleAttended(playerId: string) {
    if (!team) return;
    const next = !attended.has(playerId);
    return optimistic((l) => upsert(l, playerId, { attended: next }), () => setAttended(p.eventId, team.id, playerId, next));
  }

  async function toggleOpen() {
    try {
      if (p.kind === "match") await setMatchOpen(p.eventId, !p.responsesOpen);
      else await setTrainingResponsesOpen(p.eventId, !p.responsesOpen);
      p.onOpenChange();
    } catch (e) { fail(friendlyError(e)); }
  }

  async function replaceLink() {
    if (!confirm(t("av.confirmNewLink"))) return;
    try { await resetShareLink(p.kind, p.eventId); p.onOpenChange(); ok(t("av.newLinkDone")); } catch (e) { fail(friendlyError(e)); }
  }

  const missing = summary.none.map((r) => r.player);
  const closed = p.locked || !p.responsesOpen;
  const labels = messageLabels(t);
  const origin = typeof window === "undefined" ? "" : window.location.origin;
  const personalUrl = (x: Player) => buildPersonalUrl(origin, p.shareToken, x.accessCode);

  return (
    <section className="space-y-4" aria-label={t("tab.availability")}>
      {/* Counts */}
      <div className="grid grid-cols-2 gap-2 sm:grid-cols-4">
        {ORDER.map((s) => (
          <div key={s} className="surface-2 min-w-0 p-3 text-center">
            <p className="text-2xl font-semibold tabular-nums">{summary[s].length}</p>
            <p className="text-[11px] text-pitch-400 leading-tight break-words hyphens-auto">{t(META[s].label)}</p>
          </div>
        ))}
      </div>

      {/* Share */}
      {canManage && (
        <div className="grid grid-cols-2 gap-2">
          <button className="btn-primary flex items-center justify-center gap-2 py-3"
            onClick={() => copy(buildInviteText({ kind: p.kind, title: p.title, date: p.startsAt, place: p.place, url, labels, locale }), t("av.copiedInvite"))}>
            <Link2 className="w-4 h-4" />{t("av.copyLink")}
          </button>
          <button className="surface-2 flex items-center justify-center gap-2 py-3 text-sm font-medium disabled:opacity-40"
            disabled={missing.length === 0}
            onClick={() => copy(buildReminderText({ title: p.title, date: p.startsAt, url, missing, labels, locale }), t("av.copiedReminder", { n: missing.length }))}>
            <Bell className="w-4 h-4" />{t("av.copyReminder")}
          </button>
        </div>
      )}
      <p role={noticeProps(notice).role} className={cn("text-xs min-h-4", noticeProps(notice).className)}>{notice?.text}</p>

      {/* Per player */}
      <ul className="surface divide-y divide-white/5">
        {rows.length === 0 && <li className="p-4 text-sm text-pitch-400">{t("av.addPlayers")}</li>}
        {sortedRows.map(({ player, status }) => (
            <li key={player.id} className="flex items-center gap-3 px-4 py-2.5">
              <span className={cn("w-2.5 h-2.5 rounded-full shrink-0", META[status].dot)} aria-hidden />
              <span className="flex-1 min-w-0 truncate text-sm">
                {player.name}
                <span className="sr-only"> — {t(META[status].label)}</span>
              </span>
              {canManage && !p.locked && (
                <span className="flex gap-1">
                  {(["yes", "maybe", "no"] as const).map((s) => {
                    const Icon = s === "yes" ? Check : s === "maybe" ? HelpCircle : X;
                    return (
                      <button key={s} aria-label={t("av.mark", { name: player.name, status: t(META[s].label) })} aria-pressed={status === s}
                        onClick={() => answer(player.id, s)}
                        className={cn("w-10 h-10 rounded-lg flex items-center justify-center border transition-colors active:scale-95",
                          status === s ? "bg-white text-black border-white" : "border-white/10 text-pitch-400 hover:text-white")}>
                        <Icon className="w-4 h-4" />
                      </button>
                    );
                  })}
                </span>
              )}
              {p.showAttendance && canManage && (
                <label className="flex items-center gap-1.5 text-xs text-pitch-400 pl-2">
                  <input type="checkbox" className="w-4 h-4 accent-white" checked={attended.has(player.id)} onChange={() => toggleAttended(player.id)} />
                  {t("av.came")}
                </label>
              )}
            </li>
          ))}
      </ul>

      {canManage && !p.locked && (
        <button onClick={toggleOpen} className="btn-ghost flex items-center gap-2">
          {closed ? <Unlock className="w-4 h-4" /> : <Lock className="w-4 h-4" />}
          {closed ? t("av.reopen") : t("av.close")}
        </button>
      )}
      {canManage && !p.locked && activePlayers.length > 0 && (
        <details className="surface group">
          <summary className="flex items-center gap-2 px-4 py-3 text-sm cursor-pointer list-none select-none">
            <UserCheck className="w-4 h-4 text-pitch-400" />
            <span className="flex-1">{t("av.personal")}</span>
            <ChevronDown className="w-4 h-4 text-pitch-500 transition-transform group-open:rotate-180" />
          </summary>
          <div className="px-4 pb-4 space-y-3 border-t border-white/5 pt-3">
            <p className="text-xs text-pitch-400">{t("av.personalHelp")}</p>
            <button className="btn-primary w-full py-2.5 text-sm flex items-center justify-center gap-2"
              onClick={() => copy(buildPersonalLinksText({
                title: p.title, date: p.startsAt, locale,
                entries: activePlayers.map((x) => ({ name: x.name, url: personalUrl(x) })),
              }), t("av.copiedPersonal", { n: activePlayers.length }))}>
              <Copy className="w-4 h-4" />{t("av.copyAllPersonal")}
            </button>
            <ul className="divide-y divide-white/5">
              {activePlayers.map((x) => {
                const text = buildInviteText({ kind: p.kind, title: p.title, date: p.startsAt, place: p.place, url: personalUrl(x), labels, locale });
                const wa = whatsappUrl(x.phone, text);
                return (
                  <li key={x.id} className="flex items-center gap-2 py-1.5">
                    <span className="flex-1 min-w-0 truncate text-sm">{x.name}</span>
                    {wa && (
                      <a href={wa} target="_blank" rel="noopener noreferrer" aria-label={t("av.whatsapp", { name: x.name })}
                        className="w-10 h-10 rounded-lg border border-white/10 flex items-center justify-center text-pitch-300 hover:text-white">
                        <MessageCircle className="w-4 h-4" />
                      </a>
                    )}
                    <button aria-label={t("av.copyOne", { name: x.name })}
                      onClick={() => copy(text, t("av.copiedOne", { name: x.name }))}
                      className="w-10 h-10 rounded-lg border border-white/10 flex items-center justify-center text-pitch-300 hover:text-white">
                      <Link2 className="w-4 h-4" />
                    </button>
                  </li>
                );
              })}
            </ul>
          </div>
        </details>
      )}
      {url && (
        <button className="text-xs text-pitch-500 flex items-center gap-1.5 break-all text-left" onClick={() => copy(url, t("c.copied"))}>
          <Copy className="w-3 h-3 shrink-0" />{url}
        </button>
      )}
      {canManage && !p.locked && (
        <button className="text-xs text-pitch-500 underline" onClick={replaceLink}>{t("av.newLink")}</button>
      )}
    </section>
  );
}
