"use client";
import { useSyncExternalStore } from "react";

const subscribe = (cb: () => void) => { window.addEventListener("hashchange", cb); return () => window.removeEventListener("hashchange", cb); };

/**
 * What comes after "#" in the address, without the "#". Read as an outside value and not once at the
 * start: when a link inside the app is followed, a page is drawn before the address has changed.
 */
export const useHash = (): string => useSyncExternalStore(subscribe, () => window.location.hash.slice(1), () => "");
