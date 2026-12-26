"use client";
import { useEffect, useRef, useState } from "react";
import { Bell, BellRing } from "lucide-react";
import { getLang, useT } from "@/i18n";
import { currentSubscription, pushSupport, reminderScopes, setReminderScopes, subscribe } from "@/lib/push/client";

type State = "off" | "on" | "denied" | "install" | "none";
type Send = (body: Record<string, unknown>) => Promise<boolean>;

const details = (s: PushSubscription) => ({ subscription: s.toJSON(), lang: getLang(), timeZone: Intl.DateTimeFormat().resolvedOptions().timeZone });

/** What to show for this person on this device; "none" hides the whole section. */
export function useReminderState(scope: string | null, send: Send): [State, (s: State) => void] {
  const [state, setState] = useState<State>("none");
  const save = useRef(send);
  useEffect(() => { save.current = send; }, [send]);
  useEffect(() => {
    if (!scope) return;
    let stopped = false;
    void (async () => {
      const support = pushSupport();
      let next: State = support === "ready" ? (Notification.permission === "denied" ? "denied" : "off") : support;
      if (next === "off" && reminderScopes().includes(scope)) {
        const sub = await currentSubscription().catch(() => null);
        // Sent again on every visit: the browser may have changed the address, or the personal link is new.
        if (sub && await save.current({ action: "remind", ...details(sub) })) next = "on";
      }
      if (!stopped) setState(next);
    })();
    return () => { stopped = true; };
  }, [scope]);
  return [state, setState];
}

export function ReminderSwitch({ scope, state, setState, send, onError }: {
  scope: string; state: State; setState: (s: State) => void; send: Send; onError: () => void;
}) {
  const { t } = useT();
  const [busy, setBusy] = useState(false);

  async function on() {
    setBusy(true);
    try {
      const sub = await subscribe();
      if (!sub) setState(Notification.permission === "denied" ? "denied" : "off");
      else if (await send({ action: "remind", ...details(sub) })) { setReminderScopes([...reminderScopes(), scope]); setState("on"); }
      else onError();
    } catch { onError(); }
    setBusy(false);
  }

  /** Ends them for everybody on this device: a phone has one address for all of them. */
  async function off() {
    setBusy(true);
    try {
      const sub = await currentSubscription();
      if (sub) { await send({ action: "quiet", endpoint: sub.endpoint }); await sub.unsubscribe(); }
      setReminderScopes([]);
      setState("off");
    } catch { onError(); }
    setBusy(false);
  }

  if (state === "install" || state === "denied") return <p className="text-sm text-soft">{t(state === "install" ? "me.remIos" : "me.remDenied")}</p>;
  if (state === "on") {
    return (
      <div className="flex flex-wrap items-center justify-between gap-x-4 gap-y-2">
        <p role="status" className="flex items-center gap-2 text-sm"><BellRing className="w-4 h-4 text-yes" aria-hidden />{t("me.remIsOn")}</p>
        <button type="button" className="btn-secondary" disabled={busy} onClick={off}>{t("me.remOff")}</button>
      </div>
    );
  }
  return <button type="button" className="btn-secondary" disabled={busy} onClick={on}><Bell className="w-4 h-4" aria-hidden />{busy ? t("c.wait") : t("me.remOn")}</button>;
}
