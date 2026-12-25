"use client";
import { useState } from "react";
import { Pencil, Plus, Users } from "lucide-react";
import { useAuth } from "@/contexts/AuthContext";
import { usePlayers } from "@/hooks/data";
import { addPlayer, erasePlayer, resetPlayerCodes, updatePlayer, type PlayerInput } from "@/lib/db/players";
import { useNotice } from "@/hooks/useNotice";
import { friendlyError } from "@/lib/db/util";
import { PlayerForm } from "@/components/forms/PlayerForm";
import { ask } from "@/components/ui/Confirm";
import { Modal } from "@/components/ui/Modal";
import { PageHeader } from "@/components/ui/PageHeader";
import { Toast } from "@/components/ui/Toast";
import { EmptyState } from "@/components/ui/EmptyState";
import { ListSkeleton } from "@/components/ui/LoadingSpinner";
import { trDyn, useT } from "@/i18n";
import type { Player } from "@/types";

export default function PlayersPage() {
  const { t } = useT();
  const { team, canManage } = useAuth();
  const { players, loading, mutate } = usePlayers(team?.id);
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
        actions={canManage && <button className="btn-primary" onClick={() => setEditing("new")}><Plus className="w-4 h-4" aria-hidden />{t("p.add")}</button>} />

      {active.length === 0 && (
        <EmptyState icon={Users} title={t("p.empty")} description={t("p.emptyHelp")}
          action={canManage ? <button className="btn-primary" onClick={() => setEditing("new")}>{t("p.addFirst")}</button> : undefined} />
      )}

      <ul className="grid gap-2 sm:grid-cols-2 xl:grid-cols-3">
        {active.map((p) => {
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
            {editing !== "new" && (
              <div className="pt-4 border-t border-line flex flex-wrap gap-2">
                <button type="button" className="btn-secondary" onClick={() => newLink(editing)}>{t("p.newLink")}</button>
                <button type="button" className="btn-danger" onClick={async () => { await setActive(editing, false); setEditing(null); }}>{t("p.archive")}</button>
              </div>
            )}
          </PlayerForm>
        )}
      </Modal>
    </div>
  );
}
