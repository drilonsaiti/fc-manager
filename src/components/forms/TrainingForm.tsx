"use client";
import { useMemo, useState, type FormEvent } from "react";
import { Field } from "@/components/ui/Field";
import { defaultKickoff, fromLocalInput, toDateInput, toLocalInput } from "@/lib/utils/datetime";
import type { TrainingInput } from "@/lib/db/trainings";
import { friendlyError } from "@/lib/db/util";
import { weekdayShort } from "@/i18n/dates";
import { MAX_REPEAT, repeatDates } from "@/features/trainings/repeat";
import { useT, type MessageKey } from "@/i18n";
import type { Training, TrainingKind } from "@/types";

const KINDS: { id: TrainingKind; label: MessageKey }[] = [
  { id: "fitness", label: "kind.fitness" }, { id: "technical", label: "kind.technical" }, { id: "tactical", label: "kind.tactical" },
  { id: "match_practice", label: "kind.match_practice" }, { id: "other", label: "kind.other" },
];

/** Monday first, as calendars here are printed. */
const WEEK = [1, 2, 3, 4, 5, 6, 0];

export function TrainingForm({ initial, laterInSeries = 0, onSubmit, onCancel }: {
  initial?: Training;
  /** How many trainings of the same weekly series come after this one. */
  laterInSeries?: number;
  /** `dates`: every training to create (new ones). `all`: change the later ones of the series too. */
  onSubmit: (input: TrainingInput, more: { dates: Date[]; all: boolean }) => Promise<void>;
  onCancel: () => void;
}) {
  const { t, locale } = useT();
  const [when, setWhen] = useState(toLocalInput(initial?.startsAt ?? defaultKickoff()));
  const [location, setLocation] = useState(initial?.location ?? "");
  const [kind, setKind] = useState<TrainingKind | "">(initial?.kind ?? "");
  const [notes, setNotes] = useState(initial?.notes ?? "");
  const [weekly, setWeekly] = useState(false);
  const [days, setDays] = useState<number[]>([]);
  const [until, setUntil] = useState("");
  const [all, setAll] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");

  const first = useMemo(() => fromLocalInput(when), [when]);
  const dates = useMemo(() => {
    if (!first) return [];
    const last = weekly ? fromLocalInput(`${until}T00:00`) : null;
    // One more than the limit, to be able to say that something was left out.
    return last ? repeatDates(first, days, last, MAX_REPEAT + 1) : [first];
  }, [first, weekly, days, until]);
  const count = Math.min(dates.length, MAX_REPEAT);

  function repeat(on: boolean) {
    setWeekly(on);
    if (!on || !first) return;
    // A sensible start: the weekday of the first training, for the next three months.
    if (days.length === 0) setDays([first.getDay()]);
    if (!until) setUntil(toDateInput(new Date(first.getFullYear(), first.getMonth() + 3, first.getDate())));
  }

  async function submit(e: FormEvent) {
    e.preventDefault();
    const startsAt = fromLocalInput(when);
    if (!startsAt) return setError(t("f.errDate"));
    setBusy(true);
    setError("");
    try {
      await onSubmit({ startsAt, location, kind: kind || null, notes: notes || null }, { dates: dates.slice(0, MAX_REPEAT), all });
    } catch (err) {
      setError(friendlyError(err, t("f.errSave")));
      setBusy(false);
    }
  }

  return (
    <form onSubmit={submit} className="space-y-4">
      <Field label={t("tf.when")}><input className="input-field" type="datetime-local" value={when} onChange={(e) => setWhen(e.target.value)} autoFocus /></Field>
      {!initial && (
        <fieldset>
          <legend className="text-[13px] font-medium text-soft mb-1.5">{t("tf.repeat")}</legend>
          <div className="seg grid-cols-2" role="radiogroup" aria-label={t("tf.repeat")}>
            <button type="button" role="radio" aria-checked={!weekly} onClick={() => repeat(false)}>{t("tf.once")}</button>
            <button type="button" role="radio" aria-checked={weekly} onClick={() => repeat(true)}>{t("tf.weekly")}</button>
          </div>
          {weekly && (
            <div className="mt-4 space-y-4">
              <div role="group" aria-label={t("tf.days")}>
                <span className="block text-[13px] font-medium text-soft mb-1.5">{t("tf.days")}</span>
                <div className="grid grid-cols-7 gap-1">
                  {WEEK.map((d) => (
                    <button key={d} type="button" aria-pressed={days.includes(d)} className="chip !px-0 justify-center min-w-0 !text-[13px]"
                      onClick={() => setDays((list) => (list.includes(d) ? list.filter((x) => x !== d) : [...list, d]))}>{weekdayShort(d, locale)}</button>
                  ))}
                </div>
              </div>
              <Field label={t("tf.until")}><input className="input-field" type="date" required min={when.slice(0, 10)} value={until} onChange={(e) => setUntil(e.target.value)} /></Field>
              <p role="status" className="text-sm text-soft">{dates.length > MAX_REPEAT ? t("tf.countMax", { n: MAX_REPEAT }) : t("tf.count", { n: count })}</p>
            </div>
          )}
        </fieldset>
      )}
      <Field label={t("tf.where")}><input className="input-field" value={location} onChange={(e) => setLocation(e.target.value)} maxLength={80} /></Field>
      <Field label={t("tf.focus")}>
        <select className="input-field" value={kind} onChange={(e) => setKind(e.target.value as TrainingKind | "")}>
          <option value="">—</option>
          {KINDS.map((k) => <option key={k.id} value={k.id}>{t(k.label)}</option>)}
        </select>
      </Field>
      <Field label={t("f.notes")}><textarea className="input-field" rows={2} value={notes} onChange={(e) => setNotes(e.target.value)} maxLength={500} /></Field>
      {initial && laterInSeries > 0 && (
        <fieldset>
          <legend className="text-[13px] font-medium text-soft mb-1.5">{t("tf.scope")}</legend>
          <div className="seg grid-cols-2" role="radiogroup" aria-label={t("tf.scope")}>
            <button type="button" role="radio" aria-checked={!all} onClick={() => setAll(false)}>{t("tf.scopeOne")}</button>
            <button type="button" role="radio" aria-checked={all} onClick={() => setAll(true)}>{t("tf.scopeAll", { n: laterInSeries })}</button>
          </div>
        </fieldset>
      )}
      {error && <p role="alert" className="text-no text-sm">{error}</p>}
      <div className="modal-actions">
        <button type="button" className="btn-ghost" onClick={onCancel}>{t("c.cancel")}</button>
        <button className="btn-primary" disabled={busy}>{busy ? t("c.saving") : t("c.save")}</button>
      </div>
    </form>
  );
}
