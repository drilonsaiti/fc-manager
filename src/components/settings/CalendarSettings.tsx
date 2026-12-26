"use client";
import { RefreshCw } from "lucide-react";
import { CalendarLinks } from "@/components/public/CalendarLinks";
import { ask } from "@/components/ui/Confirm";
import { SettingsSection } from "@/components/ui/Section";
import { resetCalendar } from "@/lib/db/teams";
import { friendlyError } from "@/lib/db/util";
import { useT } from "@/i18n";
import type { Team } from "@/types";

/** The club's matches and trainings in the coach's own calendar. */
export function CalendarSettings({ team, reload, ok, fail }: { team: Team; reload: () => Promise<void>; ok: (text: string) => void; fail: (text: string) => void }) {
  const { t } = useT();
  if (!team.calendarToken) return null;
  async function renew() {
    if (!(await ask({ text: t("s.calendarResetAsk"), action: t("s.calendarReset") }))) return;
    try { await resetCalendar(team.id); await reload(); ok(t("s.calendarResetDone")); } catch (e) { fail(friendlyError(e)); }
  }
  return (
    <SettingsSection title={t("s.calendar")} help={t("s.calendarHelp")}>
      <CalendarLinks token={team.calendarToken} onCopied={(done) => (done ? ok(t("c.copied")) : fail(t("c.copyFail")))}>
        <button type="button" className="btn-ghost" onClick={renew}><RefreshCw className="w-4 h-4" aria-hidden />{t("s.calendarReset")}</button>
      </CalendarLinks>
    </SettingsSection>
  );
}
