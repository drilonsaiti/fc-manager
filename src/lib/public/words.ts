import { en, type MessageKey } from "@/i18n/en";
import { sq } from "@/i18n/sq";
import { mk } from "@/i18n/mk";
import { de } from "@/i18n/de";
import { it } from "@/i18n/it";
import { tr } from "@/i18n/tr";

/**
 * Texts for things the server writes itself: calendar entries and reminders. Server only: it holds
 * all six languages, which the browser must never download (it loads one, see i18n/index.ts).
 */
const DICT: Record<string, Record<string, string>> = { en, sq, mk, de, it, tr };
export const LOCALES: Record<string, string> = { en: "en-GB", sq: "sq-AL", mk: "mk-MK", de: "de-DE", it: "it-IT", tr: "tr-TR" };

export const serverLang = (lang: unknown): string => (typeof lang === "string" && lang in DICT ? lang : "en");

export function say(lang: string, key: MessageKey, params: Record<string, string | number> = {}): string {
  const text = DICT[lang]?.[key] ?? en[key] ?? key;
  return text.replace(/\{(\w+)\}/g, (all, k: string) => (k in params ? String(params[k]) : all));
}

/** "Training", or its focus when the coach set one. */
export function trainingName(lang: string, kind: string | null): string {
  const key = `kind.${kind}` as MessageKey;
  return kind && key in en ? `${say(lang, "tr.single")}: ${say(lang, key)}` : say(lang, "tr.single");
}
