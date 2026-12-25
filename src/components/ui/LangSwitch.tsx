"use client";
import { Languages } from "lucide-react";
import { LANGS, setLang, useT, type Lang } from "@/i18n";

/** Small language picker. Remembers the choice on this device. */
export function LangSwitch({ className = "" }: { className?: string }) {
  const { t, lang } = useT();
  return (
    <label className={`relative inline-flex min-w-0 items-center ${className}`}>
      <Languages className="w-4 h-4 opacity-70 pointer-events-none absolute left-3" aria-hidden />
      <span className="sr-only">{t("nav.language")}</span>
      <select value={lang} onChange={(e) => setLang(e.target.value as Lang)}
        className="select h-10 min-w-0 max-w-44 bg-chalk/[.06] hover:bg-chalk/10 border border-line rounded-[10px] pl-9 text-sm leading-none text-chalk cursor-pointer focus:outline-none focus-visible:ring-2 focus-visible:ring-card/60">
        {LANGS.map((l) => <option key={l.id} value={l.id} className="bg-panel text-chalk">{l.label}</option>)}
      </select>
    </label>
  );
}
