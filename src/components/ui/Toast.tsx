import { createPortal } from "react-dom";
import { CheckCircle2, CircleAlert } from "lucide-react";
import type { Notice } from "@/hooks/useNotice";

/** Says what just happened. Floats, so nothing on the page jumps when it comes or goes. */
export function Toast({ notice }: { notice: Notice | null }) {
  const Icon = notice?.error ? CircleAlert : CheckCircle2;
  if (typeof document === "undefined") return null;
  return createPortal(
    // The live region is always there: screen readers only announce changes inside a region they already know.
    <div role={notice?.error ? "alert" : "status"}
      className="fixed z-[60] inset-x-4 top-[calc(4.25rem+env(safe-area-inset-top))] md:inset-x-auto md:top-auto md:right-6 md:bottom-6 flex justify-center pointer-events-none print:hidden">
      {notice && (
        <p className="animate-slide-up flex items-start gap-2.5 max-w-md rounded-xl bg-chalk text-ink pl-3 pr-4 py-2.5 text-sm font-medium shadow-[0_12px_40px_rgba(0,0,0,.5)]">
          <Icon className={`w-5 h-5 shrink-0 ${notice.error ? "text-[#c22d1f]" : "text-[#15803d]"}`} aria-hidden />{notice.text}
        </p>
      )}
    </div>,
    document.body,
  );
}
