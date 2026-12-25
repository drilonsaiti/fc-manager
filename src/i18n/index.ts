"use client";
import { useCallback, useSyncExternalStore } from "react";
import { en, type MessageKey } from "./en";

export type Lang = "en" | "sq" | "mk" | "de" | "it" | "tr";
export type { MessageKey };

export const LANGS: { id: Lang; label: string; locale: string }[] = [
  { id: "en", label: "English", locale: "en-GB" },
  { id: "sq", label: "Shqip", locale: "sq-AL" },
  { id: "mk", label: "Македонски", locale: "mk-MK" },
  { id: "de", label: "Deutsch", locale: "de-DE" },
  { id: "it", label: "Italiano", locale: "it-IT" },
  { id: "tr", label: "Türkçe", locale: "tr-TR" },
];

type Dictionary = Record<string, string>;

/**
 * English ships with the app (it is also the fallback). Every other language is a separate file
 * that is downloaded only by people who use it; all six used to be part of every page.
 */
const DICT: Partial<Record<Lang, Dictionary>> = { en };
const LOADERS: Record<Exclude<Lang, "en">, () => Promise<Dictionary>> = {
  sq: () => import("./sq").then((m) => m.sq),
  mk: () => import("./mk").then((m) => m.mk),
  de: () => import("./de").then((m) => m.de),
  it: () => import("./it").then((m) => m.it),
  tr: () => import("./tr").then((m) => m.tr),
};
const pending: Partial<Record<Lang, Promise<void>>> = {};

/** Makes a language ready for trIn()/setLang(). Rejects when its file cannot be downloaded. */
export function loadLang(lang: Lang): Promise<void> {
  if (lang === "en" || DICT[lang]) return Promise.resolve();
  return (pending[lang] ??= LOADERS[lang]()
    .then((dictionary) => { DICT[lang] = dictionary; })
    .finally(() => { delete pending[lang]; }));
}

const STORAGE_KEY = "fcm:lang";

const isLang = (v: unknown): v is Lang => v === "en" || v === "sq" || v === "mk" || v === "de" || v === "it" || v === "tr";

/** Saved choice first, then the phone's language, then English. */
export function detectLang(): Lang {
  try {
    const saved = localStorage.getItem(STORAGE_KEY);
    if (isLang(saved)) return saved;
  } catch { /* storage may be blocked */ }
  for (const l of typeof navigator === "undefined" ? [] : navigator.languages ?? [navigator.language]) {
    const base = l.toLowerCase().split("-")[0];
    if (base === "sq") return "sq";
    if (base === "mk") return "mk";
    if (base === "de") return "de";
    if (base === "it") return "it";
    if (base === "tr") return "tr";
    if (base === "en") return "en";
  }
  return "en";
}

/** The language on screen. It changes only once that language's texts are here. */
let current: Lang = "en";
/** The language asked for last; an older download that finishes later must not win. */
let wanted: Lang = "en";
const listeners = new Set<() => void>();

function show(lang: Lang): Promise<void> {
  wanted = lang;
  return loadLang(lang).then(() => {
    if (wanted !== lang || current === lang) return;
    current = lang;
    if (typeof document !== "undefined") document.documentElement.lang = lang;
    listeners.forEach((l) => l());
  }, () => { /* offline: stay in the current language */ });
}

// Start the download as early as possible, while React is still starting up.
if (typeof window !== "undefined") void show(detectLang());

export const getLang = (): Lang => current;

export function setLang(lang: Lang): Promise<void> {
  try { localStorage.setItem(STORAGE_KEY, lang); } catch { /* ignore */ }
  return show(lang);
}

const subscribe = (cb: () => void) => { listeners.add(cb); return () => { listeners.delete(cb); }; };

export const getLocale = (): string => LANGS.find((l) => l.id === getLang())!.locale;

export type Params = Record<string, string | number>;

/** Translate. Works anywhere; components should call useT() so they re-render when the language changes. */
export function tr(key: MessageKey, params?: Params): string {
  return fill(DICT[current]?.[key] ?? en[key] ?? key, params);
}

/** Translate into a specific language (e.g. a post written in Albanian while the app is in English). Call loadLang() first. */
export function trIn(lang: Lang, key: MessageKey, params?: Params): string {
  return fill(DICT[lang]?.[key] ?? en[key] ?? key, params);
}

/** Like tr() for keys built at runtime (e.g. "pos.Striker"); falls back to the given text. */
export function trDyn(key: string, fallback: string): string {
  return DICT[current]?.[key] ?? (en as Record<string, string>)[key] ?? fallback;
}

export function fill(text: string, params?: Params): string {
  if (!params) return text;
  return text.replace(/\{(\w+)\}/g, (_, k: string) => (k in params ? String(params[k]) : `{${k}}`));
}

export const localeOf = (lang: Lang): string => LANGS.find((l) => l.id === lang)!.locale;

export function useLang(): Lang {
  return useSyncExternalStore(subscribe, getLang, () => "en" as Lang);
}

export function useT() {
  const lang = useLang();
  const t = useCallback((key: MessageKey, params?: Params) => fill(DICT[lang]?.[key] ?? en[key] ?? key, params), [lang]);
  return { t, lang, locale: LANGS.find((l) => l.id === lang)!.locale };
}
