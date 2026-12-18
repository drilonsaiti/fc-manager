"use client";
import { useEffect, useRef } from "react";

/**
 * Optional Cloudflare Turnstile check for sign-in and sign-up.
 * Turned on by setting NEXT_PUBLIC_TURNSTILE_SITE_KEY *and* enabling CAPTCHA (Turnstile, with the
 * matching secret key) in Supabase → Authentication → Attack Protection. Supabase then refuses
 * any sign-in or sign-up that does not carry a fresh token from this widget.
 */
const SITE_KEY = process.env.NEXT_PUBLIC_TURNSTILE_SITE_KEY ?? "";
export const CAPTCHA_ENABLED = SITE_KEY !== "";

interface TurnstileApi {
  render(el: HTMLElement, options: {
    sitekey: string; theme?: "dark" | "light" | "auto"; action?: string;
    callback: (token: string) => void; "expired-callback": () => void; "error-callback": () => void;
  }): string;
  reset(id: string): void;
  remove(id: string): void;
}
declare global { interface Window { turnstile?: TurnstileApi } }

const SRC = "https://challenges.cloudflare.com/turnstile/v0/api.js?render=explicit";
let loading: Promise<TurnstileApi> | null = null;

function loadTurnstile(): Promise<TurnstileApi> {
  if (window.turnstile) return Promise.resolve(window.turnstile);
  loading ??= new Promise<TurnstileApi>((resolve, reject) => {
    const script = document.createElement("script");
    script.src = SRC;
    script.async = true;
    script.onload = () => (window.turnstile ? resolve(window.turnstile) : reject(new Error("turnstile")));
    script.onerror = () => { loading = null; reject(new Error("turnstile")); };
    document.head.appendChild(script);
  });
  return loading;
}

/**
 * Renders the check and reports its token (null when expired or failed). A token is good for one
 * attempt only, so bump `resetKey` after every sign-in/sign-up attempt to get a fresh one.
 */
export function Turnstile({ onToken, resetKey, action }: { onToken: (token: string | null) => void; resetKey: number; action?: string }) {
  const box = useRef<HTMLDivElement>(null);
  const widget = useRef<string | null>(null);
  const report = useRef(onToken);
  useEffect(() => { report.current = onToken; }, [onToken]);

  useEffect(() => {
    if (!CAPTCHA_ENABLED || !box.current) return;
    let cancelled = false;
    loadTurnstile().then((api) => {
      if (cancelled || !box.current) return;
      widget.current = api.render(box.current, {
        sitekey: SITE_KEY, theme: "dark", action,
        callback: (token) => report.current(token),
        "expired-callback": () => report.current(null),
        "error-callback": () => report.current(null),
      });
    }).catch(() => report.current(null));
    return () => {
      cancelled = true;
      if (widget.current) { window.turnstile?.remove(widget.current); widget.current = null; }
    };
  }, [action]);

  useEffect(() => {
    if (resetKey === 0 || !widget.current) return;
    report.current(null);
    window.turnstile?.reset(widget.current);
  }, [resetKey]);

  if (!CAPTCHA_ENABLED) return null;
  return <div ref={box} className="flex justify-center min-h-[65px]" />;
}
