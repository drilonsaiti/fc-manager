"use client";
import { useState, type FormEvent } from "react";
import { useRouter } from "next/navigation";
import { ChevronDown, DoorOpen } from "lucide-react";
import { useAuth } from "@/contexts/AuthContext";
import { ask } from "@/components/ui/Confirm";
import { Field } from "@/components/ui/Field";
import { SettingsSection } from "@/components/ui/Section";
import { deleteAccount, leaveTeam } from "@/lib/db/teams";
import { friendlyError } from "@/lib/db/util";
import { useT } from "@/i18n";

/** Leaving this club (not for its only owner), and deleting one's own account. */
export function LeaveAndDelete({ canLeave, fail }: { canLeave: boolean; fail: (text: string) => void }) {
  const { t } = useT();
  const { team, email, reload, signOut } = useAuth();
  const router = useRouter();
  const [typed, setTyped] = useState("");
  const [busy, setBusy] = useState(false);
  const matches = !!email && typed.trim().toLowerCase() === email.toLowerCase();
  if (!team) return null;

  async function leave() {
    if (!team || !(await ask({ text: t("s.leaveAsk", { name: team.name }), action: t("s.leave"), danger: true }))) return;
    try { await leaveTeam(team.id); await reload(); router.replace("/dashboard"); } catch (e) { fail(friendlyError(e)); }
  }
  async function remove(e: FormEvent) {
    e.preventDefault();
    if (!matches || busy) return;
    setBusy(true);
    try { await deleteAccount(); await signOut(); router.replace("/"); } catch (err) { fail(friendlyError(err)); setBusy(false); }
  }

  return (
    <>
      {canLeave && (
        <SettingsSection title={t("s.leave")}>
          <button className="btn-secondary" onClick={leave}><DoorOpen className="w-4 h-4" aria-hidden />{t("s.leave")}</button>
        </SettingsSection>
      )}
      <SettingsSection title={t("s.deleteAccount")} help={t("s.deleteAccountHelp")}>
        <details className="surface group">
          <summary className="flex items-center justify-between gap-3 px-4 min-h-14 text-[15px] cursor-pointer list-none [&::-webkit-details-marker]:hidden">
            <span className="truncate text-soft">{email}</span><ChevronDown className="w-5 h-5 shrink-0 text-muted transition-transform group-open:rotate-180" aria-hidden />
          </summary>
          <form onSubmit={remove} className="border-t border-line p-4 space-y-4">
            <Field label={t("s.deleteAccountType")}>
              <input className="input-field" type="email" value={typed} onChange={(e) => setTyped(e.target.value)} autoComplete="off" spellCheck={false} placeholder={email ?? ""} />
            </Field>
            <button className="btn-danger" disabled={!matches || busy}>{busy ? t("c.wait") : t("s.deleteAccount")}</button>
          </form>
        </details>
      </SettingsSection>
    </>
  );
}
