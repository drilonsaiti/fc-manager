import { dayParts } from "@/i18n/dates";
import { useT } from "@/i18n";
import { cn } from "@/lib/utils/cn";

/** Day and month as a calendar leaf, so a list of dates can be scanned down the left edge. */
export function DateTile({ date, tone = "quiet" }: { date: Date; tone?: "quiet" | "next" | "off" }) {
  const { locale } = useT();
  const { day, month, weekday } = dayParts(date, locale);
  return (
    <span className={cn("w-12 shrink-0 text-center leading-none", { next: "text-card", quiet: "text-chalk", off: "text-muted" }[tone])}>
      <span className="block text-[11px] text-muted">{weekday}</span>
      <span className="block mt-1 font-display font-semibold text-2xl leading-none tabular-nums">{day}</span>
      <span className="block mt-1 text-[11px] text-soft">{month}</span>
    </span>
  );
}
