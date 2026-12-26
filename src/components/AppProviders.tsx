"use client";
import { useEffect, useSyncExternalStore, type ReactNode } from "react";
import dynamic from "next/dynamic";
import { usePathname } from "next/navigation";
import { SWRConfig } from "swr";
import { useLang } from "@/i18n";

/**
 * The auth provider pulls in supabase-js (the largest client dependency). Some pages never sign
 * anyone in, so they are rendered without it and never download that code: the players' pages
 * (/a/<token> and /me), which most people open on a phone straight from a group chat, and the
 * landing page. The exception is an email link from Supabase that falls back to the landing page
 * with a session in the address: that still has to be picked up.
 */
const AuthProvider = dynamic(() => import("@/contexts/AuthContext").then((m) => m.AuthProvider));
const needsAuth = (path: string | null) => path !== "/" && path !== "/me" && !path?.startsWith("/a/");
const noop = () => () => {};
const sessionInUrl = () => /[#&](access_token|error_description)=/.test(window.location.hash);

/** Keeps <html lang> in step with the chosen language. */
function HtmlLang() {
  const lang = useLang();
  useEffect(() => { document.documentElement.lang = lang; }, [lang]);
  return null;
}

export function AppProviders({ children }: { children: ReactNode }) {
  const path = usePathname();
  const fromEmail = useSyncExternalStore(noop, sessionInUrl, () => false);
  return (
    <SWRConfig value={{
      dedupingInterval: 3000,
      focusThrottleInterval: 10_000,
      keepPreviousData: true,
      errorRetryCount: 2,
      revalidateOnFocus: false,
      revalidateOnReconnect: false,
    }}>
      <HtmlLang />
      {needsAuth(path) || fromEmail ? <AuthProvider>{children}</AuthProvider> : children}
    </SWRConfig>
  );
}
