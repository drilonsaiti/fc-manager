import { ArrowLeftRight } from "lucide-react";
import type { EventType } from "@/types";
import { cn } from "@/lib/utils/cn";

/** Goal, card or substitution, drawn the same on every device (emoji look different on each phone). */
export function EventIcon({ type, className }: { type: EventType; className?: string }) {
  if (type === "yellow" || type === "red") return <CardIcon color={type} className={className} />;
  if (type === "sub") return <ArrowLeftRight className={cn("w-4 h-4 shrink-0", className)} aria-hidden />;
  return (
    <svg viewBox="0 0 24 24" className={cn("w-[18px] h-[18px] shrink-0", type === "own_goal" && "text-no", className)} fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinejoin="round" aria-hidden>
      <circle cx="12" cy="12" r="9.5" /><path d="m12 7.5 4.1 3-1.6 4.8h-5l-1.6-4.8 4.1-3Z" fill="currentColor" />
      <path d="M12 7.5v-5M16.1 10.5l4.9-1.6M14.5 15.3l3 4.1M9.5 15.3l-3 4.1M7.9 10.5 3 8.9" />
    </svg>
  );
}

export function CardIcon({ color, className }: { color: "yellow" | "red"; className?: string }) {
  return <span aria-hidden className={cn("inline-block w-3 h-4 rounded-[3px] shrink-0", color === "yellow" ? "bg-card" : "bg-[#f04438]", className)} />;
}
