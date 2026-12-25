"use client";
import { useCallback, useEffect, useRef, useState } from "react";

export interface Notice { text: string; error: boolean }

/**
 * A short message under a form or list that clears itself. Success and failure are told apart
 * (colour and screen-reader role), so an error never reads like "saved".
 */
export function useNotice(ms = 3000) {
  const [notice, setNotice] = useState<Notice | null>(null);
  const timer = useRef<ReturnType<typeof setTimeout> | null>(null);
  useEffect(() => () => { if (timer.current) clearTimeout(timer.current); }, []);

  const show = useCallback((text: string, error: boolean) => {
    if (timer.current) clearTimeout(timer.current);
    setNotice({ text, error });
    // Errors stay twice as long: they usually need to be read, not just noticed.
    timer.current = setTimeout(() => setNotice(null), error ? ms * 2 : ms);
  }, [ms]);

  const ok = useCallback((text: string) => show(text, false), [show]);
  const fail = useCallback((text: string) => show(text, true), [show]);
  return { notice, ok, fail };
}

/** Props for the element that shows a notice. */
export function noticeProps(notice: Notice | null) {
  return { role: notice?.error ? "alert" : "status", className: notice?.error ? "text-red-400" : "text-green-400" } as const;
}
