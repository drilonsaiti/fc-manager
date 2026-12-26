"use client";
import { useState } from "react";
import { Plane, X } from "lucide-react";
import { Field } from "@/components/ui/Field";
import { useT } from "@/i18n";
import { formatSpan } from "@/i18n/dates";
import { toDateInput, wholeDays } from "@/lib/utils/datetime";

export interface AbsenceItem { id: string; startsAt: Date; endsAt: Date; note: string }

/**
 * Dates away: the list, and the form to add some. Used on the player's own page and by the coach
 * inside the player form, so it is not a <form> itself (forms cannot be nested).
 * onAdd returns an error text, or null when the dates were saved.
 */
export function AbsenceEditor({ absences, onAdd, onRemove }: {
  absences: AbsenceItem[]; onAdd: (start: Date, end: Date, note: string) => Promise<string | null>; onRemove: (id: string) => Promise<void>;
}) {
  const { t, locale } = useT();
  const [form, setForm] = useState<{ from: string; to: string; note: string } | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const [today] = useState(() => toDateInput(new Date()));

  async function add() {
    if (!form || busy) return;
    const days = wholeDays(form.from, form.to);
    if (!days) return setError(t("me.absErr"));
    setBusy(true); setError("");
    const problem = await onAdd(days.start, days.end, form.note.trim());
    if (problem) setError(problem); else setForm(null);
    setBusy(false);
  }
  async function remove(id: string) {
    if (busy) return;
    setBusy(true); await onRemove(id); setBusy(false);
  }
  const enter = (e: React.KeyboardEvent) => { if (e.key === "Enter") { e.preventDefault(); void add(); } };

  return (
    <div className="space-y-3">
      {absences.length > 0 && (
        <ul className="surface divide-y divide-line">
          {absences.map((a) => {
            const dates = formatSpan(a.startsAt, a.endsAt, locale);
            return (
              <li key={a.id} className="flex items-center gap-3 pl-4 pr-1.5 min-h-14 py-1.5">
                <Plane className="w-4 h-4 shrink-0 text-muted" aria-hidden />
                <span className="flex-1 min-w-0"><span className="block text-[15px] font-medium">{dates}</span>{a.note && <span className="block text-[13px] text-soft [overflow-wrap:anywhere]">{a.note}</span>}</span>
                <button type="button" className="btn-icon" disabled={busy} aria-label={t("me.absRemove", { dates })} onClick={() => remove(a.id)}><X className="w-4 h-4" aria-hidden /></button>
              </li>
            );
          })}
        </ul>
      )}
      {form ? (
        <div role="group" aria-label={t("p.awayAdd")} className="surface p-4 space-y-4">
          <div className="grid grid-cols-1 min-[360px]:grid-cols-2 gap-3">
            <Field label={t("me.absFrom")}><input className="input-field" type="date" min={today} value={form.from} onKeyDown={enter}
              onChange={(e) => setForm({ ...form, from: e.target.value, to: form.to < e.target.value ? e.target.value : form.to })} /></Field>
            <Field label={t("me.absTo")}><input className="input-field" type="date" min={form.from || today} value={form.to} onKeyDown={enter} onChange={(e) => setForm({ ...form, to: e.target.value })} /></Field>
          </div>
          <Field label={t("me.absNote")}><input className="input-field" maxLength={80} value={form.note} onKeyDown={enter} onChange={(e) => setForm({ ...form, note: e.target.value })} /></Field>
          {error && <p role="alert" className="text-no text-sm">{error}</p>}
          <div className="flex flex-wrap justify-end gap-2">
            <button type="button" className="btn-ghost" onClick={() => { setForm(null); setError(""); }}>{t("c.cancel")}</button>
            <button type="button" className="btn-secondary" disabled={busy} onClick={add}>{busy ? t("c.saving") : t("me.absAdd")}</button>
          </div>
        </div>
      ) : (
        <button type="button" className="btn-secondary" onClick={() => setForm({ from: today, to: today, note: "" })}><Plane className="w-4 h-4" aria-hidden />{t("p.awayAdd")}</button>
      )}
    </div>
  );
}
