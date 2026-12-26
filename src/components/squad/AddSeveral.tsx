"use client";
import { useMemo, useState, type FormEvent } from "react";
import { Field } from "@/components/ui/Field";
import { newInSquad, parseSquad, type SquadLine } from "@/features/squad/parse";
import { friendlyError } from "@/lib/db/util";
import { useT } from "@/i18n";

/** Paste a whole squad. What will be added is shown before anything is saved. */
export function AddSeveral({ existing, onSubmit, onCancel }: { existing: string[]; onSubmit: (list: SquadLine[]) => Promise<void>; onCancel: () => void }) {
  const { t } = useT();
  const [text, setText] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const { fresh, known } = useMemo(() => newInSquad(parseSquad(text), existing), [text, existing]);

  async function submit(e: FormEvent) {
    e.preventDefault();
    if (!fresh.length || busy) return;
    setBusy(true); setError("");
    try { await onSubmit(fresh); } catch (err) { setError(friendlyError(err, t("f.errSave"))); setBusy(false); }
  }

  return (
    <form onSubmit={submit} className="space-y-4">
      <p className="text-sm text-soft">{t("p.manyHelp")}</p>
      <Field label={t("p.manyLabel")}>
        <textarea className="input-field" rows={7} value={text} onChange={(e) => setText(e.target.value)} maxLength={6000} autoFocus spellCheck={false}
          placeholder={"1 Stefan Dimitrievski\n10 Enis Bardhi, 070 123 456\nLuan Selimi"} />
      </Field>
      {fresh.length > 0 && (
        <ul className="surface-2 divide-y divide-line max-h-60 overflow-y-auto" aria-live="polite">
          {fresh.map((p) => (
            <li key={p.name} className="flex items-center gap-3 px-3 py-2 text-sm">
              <span className="w-7 shrink-0 text-center font-display font-semibold text-lg leading-none tabular-nums">{p.number ?? <span className="text-muted">–</span>}</span>
              <span className="flex-1 min-w-0 [overflow-wrap:anywhere]">{p.name}</span>
              {p.phone && <span className="text-[13px] text-muted whitespace-nowrap">{p.phone}</span>}
            </li>
          ))}
        </ul>
      )}
      {known.length > 0 && <p className="text-[13px] text-soft [overflow-wrap:anywhere]">{t("p.manySkip", { names: known.join(", ") })}</p>}
      {error && <p role="alert" className="text-no text-sm">{error}</p>}
      <div className="modal-actions">
        <button type="button" className="btn-ghost" onClick={onCancel}>{t("c.cancel")}</button>
        <button className="btn-primary" disabled={busy || fresh.length === 0}>{busy ? t("c.saving") : t("p.manyAdd", { n: fresh.length })}</button>
      </div>
    </form>
  );
}
