"use client";
import { useSyncExternalStore } from "react";

const subscribe = (cb: () => void) => { window.addEventListener("storage", cb); return () => window.removeEventListener("storage", cb); };

/**
 * Whether this browser holds a Supabase session, without loading supabase-js. Only good enough to
 * choose between "Sign in" and "Open app" on the landing page; the app itself checks for real.
 */
function hasStoredSession(): boolean {
  try {
    return Object.keys(localStorage).some((k) => /^sb-.+-auth-token$/.test(k) && localStorage.getItem(k) !== null);
  } catch { return false; }
}

export const useSignedInHint = (): boolean => useSyncExternalStore(subscribe, hasStoredSession, () => false);
