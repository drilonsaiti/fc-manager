"use client";
import { useEffect, useState } from "react";
import { useT } from "@/i18n";
import { Modal } from "./Modal";

interface Question {
  text: string;
  /** What the button does: "Delete", "Archive" … */
  action: string;
  danger?: boolean;
}

let host: ((q: Question & { answer: (yes: boolean) => void }) => void) | null = null;

/** Asks before something that cannot be undone. Resolves to true only when the person presses the action. */
export function ask(question: Question): Promise<boolean> {
  return new Promise((answer) => (host ? host({ ...question, answer }) : answer(window.confirm(question.text))));
}

/** Shows the questions from ask(). One per screen: the app shell and the public search each have it. */
export function ConfirmHost() {
  const { t } = useT();
  const [q, setQ] = useState<(Question & { answer: (yes: boolean) => void }) | null>(null);
  useEffect(() => { host = setQ; return () => { host = null; }; }, []);
  if (!q) return null;
  const done = (yes: boolean) => { q.answer(yes); setQ(null); };
  return (
    <Modal open onClose={() => done(false)} title={q.action} size="sm" role="alertdialog">
      <p className="text-[15px] leading-relaxed text-soft">{q.text}</p>
      <div className="mt-6 flex flex-col-reverse sm:flex-row sm:justify-end gap-2">
        <button type="button" autoFocus={q.danger} className="btn-ghost" onClick={() => done(false)}>{t("c.cancel")}</button>
        <button type="button" autoFocus={!q.danger} className={q.danger ? "btn bg-no text-ink hover:brightness-110" : "btn-primary"} onClick={() => done(true)}>{q.action}</button>
      </div>
    </Modal>
  );
}
