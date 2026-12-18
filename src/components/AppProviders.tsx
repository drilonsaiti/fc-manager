"use client";
import { useEffect, type ReactNode } from "react";
import dynamic from "next/dynamic";
import { usePathname } from "next/navigation";
import { SWRConfig } from "swr";
import { useLang } from "@/i18n";

/**
 * The auth provider pulls in supabase-js (the largest client dependency). The public player
 * page (/a/<token>) — the page most people open, usually on a phone straight from a group chat —
 * never signs anyone in, so it is rendered without it and never downloads that code.
 */
const AuthProvider = dynamic(() => import("@/contexts/AuthContext").then((m) => m.AuthProvider));
const needsAuth = (path: string | null) => !path?.startsWith("/a/");

/** Keeps <html lang> in step with the chosen language. */
function HtmlLang() {
  const lang = useLang();
  useEffect(() => { document.documentElement.lang = lang; }, [lang]);
  return null;
}

export function AppProviders({ children }: { children: ReactNode }) {
  const path = usePathname();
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
      {needsAuth(path) ? <AuthProvider>{children}</AuthProvider> : children}
    </SWRConfig>
  );
}
