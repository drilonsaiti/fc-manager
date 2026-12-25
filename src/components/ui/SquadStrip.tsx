import type { AvailabilityState } from "@/types";
import { cn } from "@/lib/utils/cn";
import { useT, type MessageKey } from "@/i18n";

const ORDER: AvailabilityState[] = ["yes", "maybe", "none", "no"];
const LABEL: Record<AvailabilityState, MessageKey> = { yes: "av.yes", maybe: "av.maybe", none: "av.none", no: "av.no" };
const TILE: Record<AvailabilityState, string> = {
  yes: "bg-yes text-ink", maybe: "bg-maybe text-ink",
  none: "border border-dashed border-muted/60 text-soft", no: "bg-no/20 text-no line-through decoration-2",
};
const BAR: Record<AvailabilityState, string> = { yes: "border-yes", maybe: "border-maybe", none: "border-dashed border-muted", no: "border-no" };

export interface StripRow { player: { id: string; name: string; number?: number | null }; status: AvailabilityState }

/**
 * The whole squad at a glance: one shirt number per player, coloured by the answer.
 * A coach knows the numbers, so this says who is missing, not only how many.
 */
export function SquadStrip({ rows, className }: { rows: StripRow[]; className?: string }) {
  const { t } = useT();
  if (rows.length === 0) return null;
  const by = (s: AvailabilityState) => rows.filter((r) => r.status === s).sort((a, b) => (a.player.number ?? 999) - (b.player.number ?? 999));
  return (
    <div className={cn("space-y-4", className)}>
      <dl className="grid grid-cols-[1fr_.8fr_1fr_1.2fr] sm:grid-cols-4 gap-2">
        {ORDER.map((s) => (
          <div key={s} className={cn("min-w-0 flex flex-col-reverse justify-end border-t-[3px] pt-2.5", BAR[s])}>
            <dt className="mt-1 text-xs leading-tight text-soft [overflow-wrap:anywhere] hyphens-auto">{t(LABEL[s])}</dt>
            <dd className="font-display font-semibold text-3xl leading-none tabular-nums">{by(s).length}</dd>
          </div>
        ))}
      </dl>
      {/* The numbers repeat what the list below says in words, so screen readers skip them. */}
      <div className="flex flex-wrap gap-1.5" aria-hidden>
        {ORDER.flatMap((s) => by(s).map(({ player }) => (
          <span key={player.id} title={`${player.name}: ${t(LABEL[s])}`}
            className={cn("grid place-items-center w-8 h-8 rounded-lg font-display font-medium text-[15px] tabular-nums", TILE[s])}>
            {player.number ?? player.name.trim().charAt(0).toUpperCase()}
          </span>
        )))}
      </div>
    </div>
  );
}
