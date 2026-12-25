"use client";
import { useEffect, useRef, type ReactNode } from "react";
import { createPortal } from "react-dom";
import { X } from "lucide-react";
import { cn } from "@/lib/utils/cn";
import { useT } from "@/i18n";

const FOCUSABLE = 'a[href], button:not([disabled]), input:not([disabled]), select:not([disabled]), textarea:not([disabled]), [tabindex]:not([tabindex="-1"])';

/**
 * What had the focus before the current element. A field with autoFocus takes the focus while its
 * dialog is being put on the page, before any effect runs, so by then it is too late to ask.
 */
let focused: HTMLElement | null = null, focusedBefore: HTMLElement | null = null;
if (typeof document !== "undefined") {
  document.addEventListener("focusin", (e) => { focusedBefore = focused; focused = e.target as HTMLElement; });
}

/** Open dialogs, the topmost last: a question can appear on top of a form, and only it reacts to the keyboard. */
const stack: symbol[] = [];

export function Modal({ open, onClose, title, children, size = "md", role = "dialog" }: {
  open: boolean; onClose: () => void; title: string; children: ReactNode; size?: "sm" | "md" | "lg"; role?: "dialog" | "alertdialog";
}) {
  const { t } = useT();
  const panel = useRef<HTMLDivElement>(null);
  // Keep the latest onClose without re-running the effect (callers often pass an inline arrow).
  const close = useRef(onClose);
  useEffect(() => { close.current = onClose; }, [onClose]);

  useEffect(() => {
    if (!open) return;
    const id = Symbol("dialog");
    stack.push(id);
    const previousOverflow = document.body.style.overflow;
    document.body.style.overflow = "hidden";

    // Move focus into the dialog (keyboard and screen-reader users land on it, not behind it).
    const node = panel.current;
    const opener = node?.contains(document.activeElement) ? focusedBefore : (document.activeElement as HTMLElement | null);
    if (node && !node.contains(document.activeElement)) node.focus();

    const onKey = (e: KeyboardEvent) => {
      if (stack[stack.length - 1] !== id) return;
      if (e.key === "Escape") { close.current(); return; }
      if (e.key !== "Tab" || !node) return;
      // Keep Tab inside the dialog.
      const items = Array.from(node.querySelectorAll<HTMLElement>(FOCUSABLE)).filter((el) => el.offsetParent !== null);
      if (items.length === 0) { e.preventDefault(); return; }
      const first = items[0], last = items[items.length - 1];
      if (e.shiftKey && (document.activeElement === first || document.activeElement === node)) { e.preventDefault(); last.focus(); }
      else if (!e.shiftKey && document.activeElement === last) { e.preventDefault(); first.focus(); }
    };
    window.addEventListener("keydown", onKey);
    return () => {
      stack.splice(stack.indexOf(id), 1);
      document.body.style.overflow = previousOverflow;
      window.removeEventListener("keydown", onKey);
      // Return focus to whatever opened the dialog.
      if (opener && document.contains(opener)) opener.focus();
    };
  }, [open]);

  if (!open) return null;
  const sizeClass = { sm: "max-w-sm", md: "max-w-lg", lg: "max-w-2xl" }[size];

  // Rendered at the end of the page: inside a blurred or animated parent, "fixed" would mean "fixed to that parent".
  return createPortal(
    <div className="fixed inset-0 z-50 flex items-end sm:items-center justify-center sm:p-4">
      <div className="absolute inset-0 bg-black/65 animate-fade-in" onClick={onClose} aria-hidden />
      <div ref={panel} tabIndex={-1} role={role} aria-modal="true" aria-label={title}
        className={cn("relative w-full flex flex-col max-h-[92dvh] bg-panel border border-line rounded-t-3xl sm:rounded-2xl overflow-hidden animate-slide-up outline-none shadow-[0_24px_80px_rgba(0,0,0,.6)]", sizeClass)}>
        <div className="flex items-center justify-between gap-3 pl-5 pr-3 py-3 border-b border-line">
          <h2 className="font-semibold text-[17px]">{title}</h2>
          <button type="button" onClick={onClose} aria-label={t("c.close")} className="btn-icon"><X className="w-5 h-5" aria-hidden /></button>
        </div>
        <div className="p-5 overflow-y-auto overscroll-contain pb-[max(1.25rem,env(safe-area-inset-bottom))]">{children}</div>
      </div>
    </div>,
    document.body,
  );
}
