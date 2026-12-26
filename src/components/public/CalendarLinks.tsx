"use client";
import { useSyncExternalStore } from "react";
import { CalendarPlus, Copy } from "lucide-react";
import { useT } from "@/i18n";
import { copyText } from "@/lib/utils/clipboard";

const noop = () => () => {};

/** Subscribe with one tap (webcal: opens the phone's calendar), or copy the address for Google Calendar. */
export function CalendarLinks({ token, onCopied, children }: { token: string; onCopied: (ok: boolean) => void; children?: React.ReactNode }) {
  const { t, lang } = useT();
  const host = useSyncExternalStore(noop, () => window.location.host, () => "");
  const secure = useSyncExternalStore(noop, () => window.location.protocol, () => "https:");
  const path = `${host}/api/calendar/${token}.ics?lang=${lang}`;
  return (
    <>
      <div className="flex flex-wrap gap-2">
        <a className="btn-secondary" href={`webcal://${path}`}><CalendarPlus className="w-4 h-4" aria-hidden />{t("me.calAdd")}</a>
        <button type="button" className="btn-ghost" onClick={async () => onCopied(await copyText(`${secure}//${path}`))}><Copy className="w-4 h-4" aria-hidden />{t("me.calCopy")}</button>
        {children}
      </div>
      <p className="text-[13px] text-muted">{t("me.calGoogle")}</p>
    </>
  );
}
