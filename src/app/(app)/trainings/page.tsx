"use client";
import { useState } from "react";
import { ChevronDown, Dumbbell, Pencil, Plus, Repeat, Trash2 } from "lucide-react";
import { useAuth } from "@/contexts/AuthContext";
import { usePlayers, useTrainings } from "@/hooks/data";
import { useHash } from "@/hooks/useHash";
import { createTrainings, deleteTraining, deleteTrainings, updateTraining, updateTrainings } from "@/lib/db/trainings";
import { friendlyError } from "@/lib/db/util";
import { AvailabilityPanel } from "@/components/availability/AvailabilityPanel";
import { TrainingForm } from "@/components/forms/TrainingForm";
import { Modal } from "@/components/ui/Modal";
import { shiftDates } from "@/features/trainings/repeat";
import { announceChanges } from "@/lib/push/announce";
import { EmptyState } from "@/components/ui/EmptyState";
import { ListSkeleton } from "@/components/ui/LoadingSpinner";
import { ask } from "@/components/ui/Confirm";
import { DateTile } from "@/components/ui/DateTile";
import { PageHeader } from "@/components/ui/PageHeader";
import { Section } from "@/components/ui/Section";
import { formatTime } from "@/i18n/dates";
import { cn } from "@/lib/utils/cn";
import { trDyn, useT } from "@/i18n";
import type { Training } from "@/types";

export default function TrainingsPage() {
  const { t } = useT();
  const { team, season, canManage } = useAuth();
  const { trainings, loading, mutate } = useTrainings(team?.id, season?.id);
  const { players } = usePlayers(team?.id);
  const [editing, setEditing] = useState<Training | "new" | null>(null);
  const [deleting, setDeleting] = useState<Training | null>(null);
  // "#<id>": the to-do list on Home opens the training it is about, until something else is tapped.
  const hash = useHash();
  const [tapped, setOpenId] = useState<string | null>();
  const openId = tapped === undefined ? hash : tapped;
  const [error, setError] = useState("");
  const [now] = useState(() => Date.now());

  if (loading) return <ListSkeleton />;
  const sorted = trainings.slice().sort((a, b) => a.startsAt.getTime() - b.startsAt.getTime());
  const upcoming = sorted.filter((x) => x.startsAt.getTime() >= now - 3 * 3600_000);
  const past = sorted.filter((x) => x.startsAt.getTime() < now - 3 * 3600_000).reverse();

  /** The later trainings of the same weekly series. */
  const laterOf = (tr: Training) => (tr.seriesId ? sorted.filter((x) => x.seriesId === tr.seriesId && x.startsAt > tr.startsAt) : []);

  async function remove(tr: Training, later: Training[] = []) {
    setDeleting(null);
    const n = later.length + 1;
    if (!(await ask({ text: n > 1 ? t("tr.confirmDeleteAll", { n }) : t("tr.confirmDelete"), action: t("c.delete"), danger: true }))) return;
    try {
      if (n > 1) await deleteTrainings([tr.id, ...later.map((x) => x.id)]); else await deleteTraining(tr.id);
      setOpenId(null); await mutate(); announceChanges();
    } catch (e) { setError(friendlyError(e)); }
  }

  const renderItem = (tr: Training, past: boolean, next = false) => (
    <li key={tr.id}>
      <button className="w-full flex items-center gap-3 sm:gap-5 px-3 sm:px-5 py-3.5 text-left hover:bg-chalk/[.04] transition-colors" aria-expanded={openId === tr.id}
        onClick={() => setOpenId(openId === tr.id ? null : tr.id)}>
        <DateTile date={tr.startsAt} tone={next ? "next" : "quiet"} />
        <span className="flex-1 min-w-0">
          <span className="block font-semibold text-[15px] sm:text-base">{tr.kind ? trDyn(`kind.${tr.kind}`, tr.kind) : t("tr.single")}</span>
          <span className="block mt-0.5 text-[13px] text-soft leading-snug"><span>{formatTime(tr.startsAt)}</span><span className="text-muted"> {tr.location}</span>
            {!past && laterOf(tr).length > 0 && <Repeat className="inline w-3.5 h-3.5 ml-1.5 -mt-0.5 text-muted" role="img" aria-label={t("tr.series")} />}</span>
        </span>
        <ChevronDown className={cn("w-5 h-5 text-muted transition-transform", openId === tr.id && "rotate-180")} aria-hidden />
      </button>
      {openId === tr.id && (
        <div className="px-3 sm:px-5 pb-5 pt-1 space-y-4">
          <AvailabilityPanel kind="training" eventId={tr.id} title={t("tr.single")} startsAt={tr.startsAt} place={tr.location}
            shareToken={tr.shareToken} responsesOpen={tr.responsesOpen} players={players} onOpenChange={() => mutate()} showAttendance={past || tr.startsAt.getTime() < now} />
          {canManage && (
            <div className="flex gap-2 pt-4 border-t border-line">
              <button className="btn-secondary" onClick={() => setEditing(tr)}><Pencil className="w-4 h-4" aria-hidden />{t("c.edit")}</button>
              <button className="btn-danger" onClick={() => (laterOf(tr).length ? setDeleting(tr) : remove(tr))}><Trash2 className="w-4 h-4" aria-hidden />{t("c.delete")}</button>
            </div>
          )}
        </div>
      )}
    </li>
  );

  return (
    <div className="space-y-8">
      <PageHeader title={t("tr.title")} actions={canManage && <button className="btn-primary" onClick={() => setEditing("new")}><Plus className="w-4 h-4" aria-hidden />{t("tr.new")}</button>} />
      {error && <p role="alert" className="text-no text-sm">{error}</p>}
      {trainings.length === 0 && (
        <EmptyState icon={Dumbbell} title={t("tr.empty")} description={t("tr.emptyHelp")}
          action={canManage ? <button className="btn-primary" onClick={() => setEditing("new")}>{t("tr.addOne")}</button> : undefined} />
      )}
      <div className={upcoming.length > 0 && past.length > 0 ? "grid gap-8 xl:grid-cols-2 items-start" : ""}>
        {upcoming.length > 0 && <Section title={t("tr.upcoming")}><ul className="surface divide-y divide-line overflow-hidden">{upcoming.map((x, i) => renderItem(x, false, i === 0))}</ul></Section>}
        {past.length > 0 && <Section title={t("tr.past")}><ul className="surface divide-y divide-line overflow-hidden">{past.map((x) => renderItem(x, true))}</ul></Section>}
      </div>

      <Modal open={editing !== null} onClose={() => setEditing(null)} title={editing === "new" ? t("tr.newTitle") : t("tr.editTitle")}>
        {editing && (
          <TrainingForm initial={editing === "new" ? undefined : editing} laterInSeries={editing === "new" ? 0 : laterOf(editing).length} onCancel={() => setEditing(null)}
            onSubmit={async (input, { dates, all }) => {
              if (!team) return;
              if (editing === "new") await createTrainings(team.id, season?.id ?? null, input, dates);
              else if (all) {
                const list = [editing, ...laterOf(editing)];
                await updateTrainings(list.map((x) => x.id), shiftDates(editing.startsAt, input.startsAt, list.map((x) => x.startsAt)), input);
              } else await updateTraining(editing.id, input);
              await mutate();
              setEditing(null);
              announceChanges();
            }} />
        )}
      </Modal>
      <Modal open={deleting !== null} onClose={() => setDeleting(null)} title={t("c.delete")} size="sm">
        {deleting && (
          <div className="grid gap-2">
            <button className="btn-secondary" onClick={() => remove(deleting)}>{t("tr.deleteOne")}</button>
            <button className="btn-danger" onClick={() => remove(deleting, laterOf(deleting))}>{t("tr.deleteAll", { n: laterOf(deleting).length })}</button>
          </div>
        )}
      </Modal>
    </div>
  );
}
