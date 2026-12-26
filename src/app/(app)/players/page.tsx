"use client";
import { useMemo, useState } from "react";
import { Link2, ListPlus, Pencil, Plane, Plus, Users } from "lucide-react";
import { useAuth } from "@/contexts/AuthContext";
import { useAbsences, useInvalidate, usePlayers } from "@/hooks/data";
import { addAbsence, addPlayer, addPlayers, erasePlayer, removeAbsence, resetPlayerCodes, updatePlayer, type PlayerInput } from "@/lib/db/players";
import { useHash } from "@/hooks/useHash";
import { useNotice } from "@/hooks/useNotice";
import { friendlyError } from "@/lib/db/util";
import { PlayerForm } from "@/components/forms/PlayerForm";
import { AbsenceEditor } from "@/components/squad/AbsenceEditor";
import { AddSeveral } from "@/components/squad/AddSeveral";
import { PlayerPages } from "@/components/squad/PlayerPages";
import { ask } from "@/components/ui/Confirm";
import { Menu } from "@/components/ui/Menu";
import { Modal } from "@/components/ui/Modal";
import { PageHeader } from "@/components/ui/PageHeader";
import { Toast } from "@/components/ui/Toast";
import { EmptyState } from "@/components/ui/EmptyState";
import { ListSkeleton } from "@/components/ui/LoadingSpinner";
import { formatSpan } from "@/i18n/dates";
import { copyText } from "@/lib/utils/clipboard";
import { trDyn, useT } from "@/i18n";
import type { Absence, Player } from "@/types";

export default function PlayersPage() {
  const { t, locale } = useT();
  const { team, canManage } = useAuth();
  const { players, loading, mutate } = usePlayers(team?.id);
  const { absences, mutate: mutateAbsences } = useAbsences(team?.id);
  const invalidate = useInvalidate();
  // "#pages": the to-do list on Home leads straight to this dialog.
  const hash = useHash();
  const [opened, setDialog] = useState<"many" | "pages" | null>();
  const dialog = opened === undefined ? (hash === "pages" ? "pages" : null) : opened;
  const names = useMemo(() => players.map((p) => p.name), [players]);
  const [editing, setEditing] = useState<Player | "new" | null>(null);
  const [showInactive, setShowInactive] = useState(false);
  const { notice, ok, fail } = useNotice();

  if (loading) return <ListSkeleton />;
  const active = players.filter((p) => p.active).sort((a, b) => (a.number ?? 999) - (b.number ?? 999) || a.name.localeCompare(b.name));
  const inactive = players.filter((p) => !p.active);

  async function save(input: PlayerInput) {
    if (!team) return;
    if (editing === "new") await addPlayer(team.id, input);
    else if (editing) await updatePlayer(editing.id, input);
    await mutate();
    setEditing(null);
  }

  async function setActive(p: Player, activeNow: boolean) {
    try { await updatePlayer(p.id, { active: activeNow }); await mutate(); } catch (e) { fail(friendlyError(e)); }
  }

  /** Absences answer matches and trainings by themselves, so those lists are out of date as well. */
  const absencesChanged = async () => { await mutateAbsences(); await invalidate("responses"); };
  const awayNow = (p: Player): Absence | undefined => absences.find((a) => a.playerId === p.id);

  async function newLink(p: Player) {
    if (!team || !(await ask({ text: t("p.confirmNewLink", { name: p.name }), action: t("p.newLink") }))) return;
    try { await resetPlayerCodes(team.id, p.id); await mutate(); ok(t("p.newLinkDone")); } catch (e) { fail(friendlyError(e)); }
    setEditing(null);
  }

  async function erase(p: Player) {
    if (!team || !(await ask({ text: t("p.confirmErase", { name: p.name }), action: t("p.erase"), danger: true }))) return;
    try { await erasePlayer(team.id, p.id, t("p.erasedName")); await mutate(); ok(t("p.eraseDone")); } catch (e) { fail(friendlyError(e)); }
  }

  return (
    <div className="space-y-6">
      <Toast notice={notice} />
      <PageHeader title={t("p.title")} count={active.length} sub={t("p.note")}
        actions={canManage && (
          <>
            {active.length > 0 && <button className="btn-secondary max-md:hidden" onClick={() => setDialog("pages")}><Link2 className="w-4 h-4" aria-hidden />{t("p.pages")}</button>}
            {active.length > 0 && <button className="btn-secondary max-md:hidden" onClick={() => setDialog("many")}><ListPlus className="w-4 h-4" aria-hidden />{t("p.many")}</button>}
            <button className="btn-primary" onClick={() => setEditing("new")}><Plus className="w-4 h-4" aria-hidden />{t("p.add")}</button>
            {/* A phone has room for one button and the menu. */}
            {active.length > 0 && (
              <div className="md:hidden">
                <Menu label={t("c.more")} items={[
                  { label: t("p.pages"), icon: Link2, onSelect: () => setDialog("pages") },
                  { label: t("p.many"), icon: ListPlus, onSelect: () => setDialog("many") },
                ]} />
              </div>
            )}
          </>
        )} />

      {active.length === 0 && (
        <EmptyState icon={Users} title={t("p.empty")} description={t("p.emptyHelp")}
          action={canManage ? <button className="btn-secondary" onClick={() => setDialog("many")}><ListPlus className="w-4 h-4" aria-hidden />{t("p.many")}</button> : undefined} />
      )}

      <ul className="grid gap-2 sm:grid-cols-2 xl:grid-cols-3">
        {active.map((p) => {
          const away = awayNow(p);
          const body = (
            <>
              <span className="w-12 shrink-0 text-center font-display font-semibold text-[28px] leading-none tabular-nums text-chalk">{p.number ?? <span className="text-muted">–</span>}</span>
              <span className="flex-1 min-w-0">
                <span className="block font-semibold text-[15px] leading-snug [overflow-wrap:anywhere]">{p.name}</span>
                {p.positions[0] && (
                  <span className="block mt-0.5 text-[13px] leading-snug text-soft">
                    {trDyn(`pos.${p.positions[0]}`, p.positions[0])}
                    {p.positions.length > 1 && <span className="text-muted">, {p.positions.slice(1).map((x) => trDyn(`pos.${x}`, x)).join(", ")}</span>}
                  </span>
                )}
                {away && <span className="mt-0.5 text-[13px] leading-snug text-maybe flex items-center gap-1.5"><Plane className="w-3.5 h-3.5 shrink-0" aria-hidden />{t("p.away", { dates: formatSpan(away.startsAt, away.endsAt, locale) })}</span>}
              </span>
            </>
          );
          const box = "surface w-full h-full flex items-center gap-2 pr-3 py-3 min-h-[4.25rem] text-left";
          return (
            <li key={p.id}>
              {canManage ? (
                <button aria-label={t("p.editAria", { name: p.name })} onClick={() => setEditing(p)} className={`${box} group hover:border-chalk/30 transition-colors`}>
                  {body}<Pencil className="w-4 h-4 shrink-0 text-muted group-hover:text-chalk" aria-hidden />
                </button>
              ) : <div className={box}>{body}</div>}
            </li>
          );
        })}
      </ul>

      {inactive.length > 0 && (
        <div>
          <button className="btn-ghost -ml-4" aria-expanded={showInactive} onClick={() => setShowInactive((v) => !v)}>
            {showInactive ? t("p.hideArchived", { n: inactive.length }) : t("p.showArchived", { n: inactive.length })}
          </button>
          {showInactive && (
            <ul className="surface divide-y divide-line mt-2">
              {inactive.map((p) => (
                <li key={p.id} className="flex flex-wrap items-center gap-x-2 gap-y-1 pl-4 pr-2 py-2">
                  <span className="flex-1 min-w-40 text-sm text-soft">{p.name}</span>
                  {canManage && <button className="btn-ghost" onClick={() => setActive(p, true)}>{t("c.restore")}</button>}
                  {canManage && (p.phone !== null || p.name !== t("p.erasedName")) && (
                    <button className="btn-ghost !text-no" onClick={() => erase(p)}>{t("p.erase")}</button>
                  )}
                </li>
              ))}
            </ul>
          )}
        </div>
      )}

      <Modal open={editing !== null} onClose={() => setEditing(null)} title={editing === "new" ? t("p.addTitle") : t("p.editTitle")}>
        {editing && (
          <PlayerForm initial={editing === "new" ? undefined : editing} onCancel={() => setEditing(null)} onSubmit={save}>
            {editing !== "new" && team && (
              <div className="pt-4 border-t border-line space-y-2">
                <p className="text-[13px] font-medium text-soft">{t("me.away")}</p>
                <AbsenceEditor absences={absences.filter((a) => a.playerId === editing.id)}
                  onAdd={async (start, end, note) => { try { await addAbsence(team.id, editing.id, start, end, note); await absencesChanged(); return null; } catch (e) { return friendlyError(e, t("f.errSave")); } }}
                  onRemove={async (id) => { try { await removeAbsence(id); await absencesChanged(); } catch (e) { fail(friendlyError(e)); } }} />
              </div>
            )}
            {editing !== "new" && (
              <div className="pt-4 border-t border-line flex flex-wrap gap-2">
                <button type="button" className="btn-secondary" onClick={() => newLink(editing)}>{t("p.newLink")}</button>
                <button type="button" className="btn-danger" onClick={async () => { await setActive(editing, false); setEditing(null); }}>{t("p.archive")}</button>
              </div>
            )}
          </PlayerForm>
        )}
      </Modal>
      <Modal open={dialog === "many"} onClose={() => setDialog(null)} title={t("p.many")}>
        {team && <AddSeveral existing={names} onCancel={() => setDialog(null)} onSubmit={async (list) => {
          await addPlayers(team.id, list); await mutate(); setDialog(null); ok(t("p.manyDone", { n: list.length }));
        }} />}
      </Modal>
      <Modal open={dialog === "pages"} onClose={() => { setDialog(null); if (window.location.hash) window.history.replaceState(window.history.state, "", window.location.pathname); }} title={t("p.pages")}>
        {team && <PlayerPages team={team} players={active} onCopy={async (text, done) => { if (await copyText(text)) ok(done); else fail(t("c.copyFail")); }} />}
      </Modal>
    </div>
  );
}
