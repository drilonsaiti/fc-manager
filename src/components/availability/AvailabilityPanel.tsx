"use client";
import { useMemo } from "react";
import { Bell, Check, CheckCheck, ChevronDown, Copy, HelpCircle, Link2, Lock, MessageCircle, Plane, RefreshCw, Unlock, UserCheck, X } from "lucide-react";
import { useAuth } from "@/contexts/AuthContext";
import { useAvailability } from "@/hooks/data";
import { resetShareLink, setResponse, setAttended, setAttendedAll } from "@/lib/db/responses";
import { setResponsesOpen as setMatchOpen } from "@/lib/db/matches";
import { setTrainingResponsesOpen } from "@/lib/db/trainings";
import { friendlyError } from "@/lib/db/util";
import { buildInviteText, buildPersonalLinksText, buildPersonalUrl, buildReminderText, buildShareUrl, needsPrefix, whatsappUrl } from "@/features/availability/logic";
import { messageLabels } from "@/i18n/labels";
import { useT, type MessageKey } from "@/i18n";
import { copyText } from "@/lib/utils/clipboard";
import { cn } from "@/lib/utils/cn";
import { useNotice } from "@/hooks/useNotice";
import { ask } from "@/components/ui/Confirm";
import { SquadStrip } from "@/components/ui/SquadStrip";
import { Toast } from "@/components/ui/Toast";
import type { AvailabilityState, AvailabilityStatus, EventKind, Player, Response } from "@/types";

const META: Record<AvailabilityState, { label: MessageKey; dot: string }> = {
  yes: { label: "av.yes", dot: "bg-yes" },
  maybe: { label: "av.maybe", dot: "bg-maybe" },
  none: { label: "av.none", dot: "bg-muted" },
  no: { label: "av.no", dot: "bg-no" },
};
/** The chosen answer has its own colour; the other two stay quiet. */
const PICKED: Record<AvailabilityStatus, string> = { yes: "bg-yes text-ink border-yes", maybe: "bg-maybe text-ink border-maybe", no: "bg-no text-ink border-no" };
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
  /** The home page already shows the squad strip above this panel. */
  hideSummary?: boolean;
  /** Room for two columns of players on a desktop. */
  wide?: boolean;
}

export function AvailabilityPanel(p: Props) {
  const { t, locale } = useT();
  const { team, canManage } = useAuth();
  const { rows, summary, responses, mutate } = useAvailability(p.kind, p.eventId, p.players, !p.locked && p.responsesOpen && !p.showAttendance);
  const { notice, ok, fail } = useNotice(2500);
  const url = typeof window === "undefined" ? "" : buildShareUrl(window.location.origin, p.shareToken);
  const attended = useMemo(() => new Set(responses.filter((r) => r.attended).map((r) => r.playerId)), [responses]);
  const away = useMemo(() => new Set(responses.filter((r) => r.away).map((r) => r.playerId)), [responses]);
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
    return optimistic((l) => upsert(l, playerId, { status, away: false }), () => setResponse(p.kind, p.eventId, team.id, playerId, status));
  }

  function toggleAttended(playerId: string) {
    if (!team) return;
    const next = !attended.has(playerId);
    return optimistic((l) => upsert(l, playerId, { attended: next }), () => setAttended(p.eventId, team.id, playerId, next));
  }

  const cameLikely = p.showAttendance ? summary.yes.map((r) => r.player.id).filter((id) => !attended.has(id)) : [];
  function everyoneCame() {
    if (!team) return;
    return optimistic((l) => cameLikely.reduce((list, id) => upsert(list, id, { attended: true }), l), () => setAttendedAll(p.eventId, team.id, cameLikely));
  }

  async function toggleOpen() {
    try {
      if (p.kind === "match") await setMatchOpen(p.eventId, !p.responsesOpen);
      else await setTrainingResponsesOpen(p.eventId, !p.responsesOpen);
      p.onOpenChange();
    } catch (e) { fail(friendlyError(e)); }
  }

  async function replaceLink() {
    if (!(await ask({ text: t("av.confirmNewLink"), action: t("av.newLink") }))) return;
    try { await resetShareLink(p.kind, p.eventId); p.onOpenChange(); ok(t("av.newLinkDone")); } catch (e) { fail(friendlyError(e)); }
  }

  const missing = summary.none.map((r) => r.player);
  const closed = p.locked || !p.responsesOpen;
  const labels = messageLabels(t);
  const origin = typeof window === "undefined" ? "" : window.location.origin;
  const personalUrl = (x: Player) => buildPersonalUrl(origin, p.shareToken, x.accessCode);

  return (
    <section className="space-y-4" aria-label={t("tab.availability")}>
      <Toast notice={notice} />
      {!p.hideSummary && rows.length > 0 && <div className="surface p-4 sm:p-5"><SquadStrip rows={rows} /></div>}

      {/* Share */}
      {canManage && (
        <div className="flex flex-col min-[420px]:flex-row gap-2">
          <button className="btn-primary flex-1 !min-h-12"
            onClick={() => copy(buildInviteText({ kind: p.kind, title: p.title, date: p.startsAt, place: p.place, url, labels, locale }), t("av.copiedInvite"))}>
            <Link2 className="w-4 h-4" aria-hidden />{t("av.copyLink")}
          </button>
          <button className="btn-secondary flex-1 !min-h-12" disabled={missing.length === 0}
            onClick={() => copy(buildReminderText({ title: p.title, date: p.startsAt, url, missing, labels, locale }), t("av.copiedReminder", { n: missing.length }))}>
            <Bell className="w-4 h-4" aria-hidden />{t("av.copyReminder")}
          </button>
        </div>
      )}

      {canManage && cameLikely.length > 0 && (
        <button className="btn-secondary w-full" onClick={everyoneCame}><CheckCheck className="w-4 h-4" aria-hidden />{t("av.everyoneCame")}</button>
      )}

      {/* Per player */}
      {rows.length === 0 && <p className="surface p-4 text-sm text-soft">{t("av.addPlayers")}</p>}
      {rows.length > 0 && <ul className={cn("surface overflow-hidden divide-y divide-line", p.wide && "lg:columns-2 lg:gap-0 lg:[column-rule:1px_solid_rgba(239,234,220,.12)]")}>
        {sortedRows.map(({ player, status }) => (
            <li key={player.id} className="flex items-center gap-2.5 sm:gap-3 pl-2.5 pr-2 sm:px-4 py-2 break-inside-avoid">
              {/* The coloured button says the same; without buttons the dot does. */}
              {(!canManage || p.locked) && <span className={cn("w-2.5 h-2.5 rounded-full shrink-0", META[status].dot)} aria-hidden />}
              <span className="w-6 shrink-0 text-center font-display font-medium text-muted tabular-nums" aria-hidden>{player.number ?? ""}</span>
              <span className="flex-1 min-w-0 text-[15px] leading-snug [overflow-wrap:anywhere]">
                {player.name}
                <span className="sr-only"> — {t(META[status].label)}</span>
                {away.has(player.id) && <span className="ml-2 inline-flex items-center gap-1 text-[13px] text-soft align-baseline"><Plane className="w-3 h-3" aria-hidden />{t("av.away")}</span>}
              </span>
              {canManage && !p.locked && (
                <span className="flex gap-1.5 shrink-0">
                  {(["yes", "maybe", "no"] as const).map((s) => {
                    const Icon = s === "yes" ? Check : s === "maybe" ? HelpCircle : X;
                    return (
                      <button key={s} aria-label={t("av.mark", { name: player.name, status: t(META[s].label) })} aria-pressed={status === s} title={t(META[s].label)}
                        onClick={() => answer(player.id, s)}
                        className={cn("w-10 h-10 rounded-[10px] flex items-center justify-center border transition-[background-color,border-color,color,transform] active:scale-95",
                          status === s ? PICKED[s] : "border-line text-muted hover:text-chalk hover:border-chalk/35")}>
                        <Icon className="w-[18px] h-[18px]" strokeWidth={2.25} aria-hidden />
                      </button>
                    );
                  })}
                </span>
              )}
              {p.showAttendance && canManage && (
                <label className="flex items-center gap-2 min-h-10 text-[13px] text-soft pl-1 cursor-pointer">
                  <input type="checkbox" className="check" checked={attended.has(player.id)} onChange={() => toggleAttended(player.id)} />
                  {t("av.came")}
                </label>
              )}
            </li>
          ))}
      </ul>}

      {canManage && !p.locked && (
        <div className="flex flex-wrap gap-2">
          <button onClick={toggleOpen} className="btn-secondary">
            {closed ? <Unlock className="w-4 h-4" aria-hidden /> : <Lock className="w-4 h-4" aria-hidden />}
            {closed ? t("av.reopen") : t("av.close")}
          </button>
          <button className="btn-ghost" onClick={replaceLink}><RefreshCw className="w-4 h-4" aria-hidden />{t("av.newLink")}</button>
        </div>
      )}
      {canManage && !p.locked && activePlayers.length > 0 && (
        <details className="surface group">
          <summary className="flex items-center gap-2.5 px-4 min-h-12 text-sm font-semibold cursor-pointer list-none select-none [&::-webkit-details-marker]:hidden">
            <UserCheck className="w-4 h-4 text-muted" />
            <span className="flex-1">{t("av.personal")}</span>
            <ChevronDown className="w-4 h-4 text-muted transition-transform group-open:rotate-180" />
          </summary>
          <div className="px-4 pb-4 space-y-3 border-t border-line pt-4">
            <p className="text-sm text-soft">{t("av.personalHelp")}</p>
            <button className="btn-secondary w-full"
              onClick={() => copy(buildPersonalLinksText({
                title: p.title, date: p.startsAt, locale,
                entries: activePlayers.map((x) => ({ name: x.name, url: personalUrl(x) })),
              }), t("av.copiedPersonal", { n: activePlayers.length }))}>
              <Copy className="w-4 h-4" />{t("av.copyAllPersonal")}
            </button>
            {!team?.phonePrefix && activePlayers.some((x) => needsPrefix(x.phone)) && <p className="text-[13px] text-soft">{t("av.waPrefix")}</p>}
            <ul className="divide-y divide-line">
              {activePlayers.map((x) => {
                const text = buildInviteText({ kind: p.kind, title: p.title, date: p.startsAt, place: p.place, url: personalUrl(x), labels, locale });
                const wa = whatsappUrl(x.phone, text, team?.phonePrefix);
                return (
                  <li key={x.id} className="flex items-center gap-2 py-1.5">
                    <span className="flex-1 min-w-0 truncate text-sm">{x.name}</span>
                    {wa && (
                      <a href={wa} target="_blank" rel="noopener noreferrer" aria-label={t("av.whatsapp", { name: x.name })}
                        className="btn-icon border border-line">
                        <MessageCircle className="w-4 h-4" />
                      </a>
                    )}
                    <button aria-label={t("av.copyOne", { name: x.name })}
                      onClick={() => copy(text, t("av.copiedOne", { name: x.name }))}
                      className="btn-icon border border-line">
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
        <button className="flex items-start gap-2 text-[13px] text-muted hover:text-chalk break-all text-left" onClick={() => copy(url, t("c.copied"))}>
          <Copy className="w-3.5 h-3.5 mt-0.5 shrink-0" aria-hidden />{url}
        </button>
      )}
    </section>
  );
}
