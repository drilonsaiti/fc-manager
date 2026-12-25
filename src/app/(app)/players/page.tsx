"use client";
import { useState } from "react";
import { Pencil, Plus, Users } from "lucide-react";
import { useAuth } from "@/contexts/AuthContext";
import { usePlayers } from "@/hooks/data";
import { addPlayer, erasePlayer, resetPlayerCodes, updatePlayer, type PlayerInput } from "@/lib/db/players";
import { noticeProps, useNotice } from "@/hooks/useNotice";
import { friendlyError } from "@/lib/db/util";
import { PlayerForm } from "@/components/forms/PlayerForm";
import { Modal } from "@/components/ui/Modal";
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
  const [error, setError] = useState("");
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
    try { await updatePlayer(p.id, { active: activeNow }); await mutate(); } catch (e) { setError(friendlyError(e)); }
  }

  async function newLink(p: Player) {
    if (!team || !confirm(t("p.confirmNewLink", { name: p.name }))) return;
    try { await resetPlayerCodes(team.id, p.id); await mutate(); ok(t("p.newLinkDone")); } catch (e) { fail(friendlyError(e)); }
    setEditing(null);
  }

  async function erase(p: Player) {
    if (!team || !confirm(t("p.confirmErase", { name: p.name }))) return;
    try { await erasePlayer(team.id, p.id, t("p.erasedName")); await mutate(); ok(t("p.eraseDone")); } catch (e) { fail(friendlyError(e)); }
  }

  return (
    <div className="space-y-5">
      <div className="flex items-center justify-between">
        <h1 className="font-display text-3xl tracking-wide">{t("p.title")} <span className="text-pitch-500 text-xl">{active.length}</span></h1>
        {canManage && <button className="btn-primary flex items-center gap-1.5" onClick={() => setEditing("new")}><Plus className="w-4 h-4" />{t("p.add")}</button>}
      </div>
      <p className="text-xs text-pitch-500">{t("p.note")}</p>
      {error && <p role="alert" className="text-red-400 text-sm">{error}</p>}
      {notice && <p role={noticeProps(notice).role} className={`text-sm ${noticeProps(notice).className}`}>{notice.text}</p>}

      {active.length === 0 && (
        <EmptyState icon={Users} title={t("p.empty")} description={t("p.emptyHelp")}
          action={canManage ? <button className="btn-primary" onClick={() => setEditing("new")}>{t("p.addFirst")}</button> : undefined} />
      )}

      <ul className="surface divide-y divide-white/5">
        {active.map((p) => (
          <li key={p.id} className="flex items-center gap-3 px-4 py-3">
            <span className="w-7 text-center text-pitch-500 tabular-nums text-sm">{p.number ?? "–"}</span>
            <div className="flex-1 min-w-0">
              <p className="truncate text-sm font-medium">{p.name}</p>
              {p.positions[0] && (
                <p className="text-xs text-pitch-500 truncate">
                  {trDyn(`pos.${p.positions[0]}`, p.positions[0])}
                  {p.positions.length > 1 && <span className="text-pitch-600"> · {p.positions.slice(1).map((x) => trDyn(`pos.${x}`, x)).join(", ")}</span>}
                </p>
              )}
            </div>
            {canManage && (
              <button aria-label={t("p.editAria", { name: p.name })} className="p-2 text-pitch-400 hover:text-white" onClick={() => setEditing(p)}><Pencil className="w-4 h-4" /></button>
            )}
          </li>
        ))}
      </ul>

      {inactive.length > 0 && (
        <div>
          <button className="text-xs text-pitch-500 underline" onClick={() => setShowInactive((v) => !v)}>
            {showInactive ? t("p.hideArchived", { n: inactive.length }) : t("p.showArchived", { n: inactive.length })}
          </button>
          {showInactive && (
            <ul className="surface divide-y divide-white/5 mt-2">
              {inactive.map((p) => (
                <li key={p.id} className="flex items-center gap-3 px-4 py-3 text-pitch-400">
                  <span className="flex-1 text-sm truncate">{p.name}</span>
                  {canManage && <button className="btn-ghost" onClick={() => setActive(p, true)}>{t("c.restore")}</button>}
                  {canManage && (p.phone !== null || p.name !== t("p.erasedName")) && (
                    <button className="btn-ghost !text-red-400" onClick={() => erase(p)}>{t("p.erase")}</button>
                  )}
                </li>
              ))}
            </ul>
          )}
        </div>
      )}

      <Modal open={editing !== null} onClose={() => setEditing(null)} title={editing === "new" ? t("p.addTitle") : t("p.editTitle")}>
        {editing && (
          <>
            <PlayerForm initial={editing === "new" ? undefined : editing} onCancel={() => setEditing(null)} onSubmit={save} />
            {editing !== "new" && (
              <div className="mt-4 flex flex-wrap gap-x-5 gap-y-2">
                <button className="text-xs text-pitch-300 underline" onClick={() => newLink(editing)}>{t("p.newLink")}</button>
                <button className="text-xs text-red-400 underline" onClick={async () => { await setActive(editing, false); setEditing(null); }}>
                  {t("p.archive")}
                </button>
              </div>
            )}
          </>
        )}
      </Modal>
    </div>
  );
}
