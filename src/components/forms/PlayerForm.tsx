"use client";
import { useState, type FormEvent, type ReactNode } from "react";
import { Field } from "@/components/ui/Field";
import { POSITIONS } from "@/constants/positions";
import type { PlayerInput } from "@/lib/db/players";
import { friendlyError } from "@/lib/db/util";
import { trDyn, useT } from "@/i18n";
import type { Player } from "@/types";

export function PlayerForm({ initial, onSubmit, onCancel, children }: {
  initial?: Player;
  onSubmit: (input: PlayerInput) => Promise<void>;
  onCancel: () => void;
  /** Other things that can be done with this player, above Cancel / Save. */
  children?: ReactNode;
}) {
  const { t } = useT();
  const [name, setName] = useState(initial?.name ?? "");
  const [number, setNumber] = useState(initial?.number != null ? String(initial.number) : "");
  const [position, setPosition] = useState(initial?.positions[0] ?? "");
  const [also, setAlso] = useState<string[]>(initial?.positions.slice(1) ?? []);
  const [phone, setPhone] = useState(initial?.phone ?? "");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");

  async function submit(e: FormEvent) {
    e.preventDefault();
    const n = number.trim() === "" ? null : Number(number);
    if (!name.trim()) return setError(t("pf.errName"));
    if (n !== null && (!Number.isInteger(n) || n < 0 || n > 99)) return setError(t("pf.errNumber"));
    setBusy(true);
    setError("");
    try {
      await onSubmit({ name, number: n, positions: position ? [position, ...also.filter((x) => x !== position)] : [], phone: phone || null });
    } catch (err) {
      setError(friendlyError(err, t("f.errSave")));
      setBusy(false);
    }
  }

  return (
    <form onSubmit={submit} className="space-y-4">
      <Field label={t("pf.name")}><input className="input-field" value={name} onChange={(e) => setName(e.target.value)} maxLength={60} autoFocus /></Field>
      <div className="grid grid-cols-2 gap-3">
        <Field label={t("pf.number")}><input className="input-field" inputMode="numeric" value={number} onChange={(e) => setNumber(e.target.value)} /></Field>
        <Field label={t("pf.position")}>
          <select className="input-field" value={position} onChange={(e) => setPosition(e.target.value)}>
            <option value="">—</option>
            {POSITIONS.map((p) => <option key={p} value={p}>{trDyn(`pos.${p}`, p)}</option>)}
          </select>
        </Field>
      </div>
      <fieldset>
        <legend className="text-[13px] font-medium text-soft mb-1.5">{t("pf.also")}</legend>
        <div className="flex flex-wrap gap-1.5">
          {POSITIONS.filter((p) => p !== position).map((p) => {
            const on = also.includes(p);
            return (
              <button type="button" key={p} aria-pressed={on}
                onClick={() => setAlso((list) => (on ? list.filter((x) => x !== p) : [...list, p]))}
                className="chip !text-[13px]">
                {trDyn(`pos.${p}`, p)}
              </button>
            );
          })}
        </div>
        <p className="text-xs text-muted mt-1.5">{t("pf.alsoHelp")}</p>
      </fieldset>
      <Field label={t("pf.phone")} hint={t("pf.phoneHint")}><input className="input-field" type="tel" value={phone} onChange={(e) => setPhone(e.target.value)} /></Field>
      {children}
      {error && <p role="alert" className="text-no text-sm">{error}</p>}
      <div className="modal-actions">
        <button type="button" className="btn-ghost" onClick={onCancel}>{t("c.cancel")}</button>
        <button className="btn-primary" disabled={busy}>{busy ? t("c.saving") : t("c.save")}</button>
      </div>
    </form>
  );
}
