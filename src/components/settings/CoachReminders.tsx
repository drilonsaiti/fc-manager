"use client";
import { useCallback } from "react";
import { ReminderSwitch, useReminderState } from "@/components/public/ReminderSwitch";
import { SettingsSection } from "@/components/ui/Section";
import { supabase } from "@/lib/supabase/client";
import { useT } from "@/i18n";

/** Tells a coach on this device when somebody drops out shortly before a match. */
export function CoachReminders({ teamId, userId, fail }: { teamId: string; userId: string; fail: (text: string) => void }) {
  const { t } = useT();
  const send = useCallback(async (body: Record<string, unknown>) => {
    try {
      const { data: { session } } = await supabase().auth.getSession();
      if (!session) return false;
      return (await fetch("/api/reminders", { method: "POST", headers: { "Content-Type": "application/json", Authorization: `Bearer ${session.access_token}` }, body: JSON.stringify({ ...body, teamId }) })).ok;
    } catch { return false; }
  }, [teamId]);
  const scope = `coach:${teamId}:${userId}`;
  const [state, setState] = useReminderState(scope, send);
  if (state === "none") return null;
  return (
    <SettingsSection title={t("me.rem")} help={t("s.remindersHelp")}>
      <ReminderSwitch scope={scope} state={state} setState={setState} send={send} onError={() => fail(t("f.errSave"))} />
    </SettingsSection>
  );
}
