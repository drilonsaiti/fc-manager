import type { ReactNode } from "react";

/** The big score: home side left, away side right, as on every scoreboard. */
export function Scoreboard({ label, home, away, homeScore, awayScore, meta }: {
  label: ReactNode; home: string; away: string; homeScore: number | string; awayScore: number | string; meta?: ReactNode;
}) {
  return (
    <div className="stripes border border-line rounded-2xl px-3 py-6 sm:py-8 text-center">
      <div className="text-sm font-semibold text-soft">{label}</div>
      <div className="mt-3 grid grid-cols-[minmax(0,1fr)_auto_minmax(0,1fr)] items-center gap-3 sm:gap-6">
        <p className="font-display font-medium text-base sm:text-2xl leading-tight text-right break-words hyphens-auto">{home}</p>
        <p className="font-display font-semibold text-5xl sm:text-7xl leading-none tabular-nums whitespace-nowrap">{homeScore}<span className="mx-1.5 sm:mx-3 text-muted">–</span>{awayScore}</p>
        <p className="font-display font-medium text-base sm:text-2xl leading-tight text-left break-words hyphens-auto">{away}</p>
      </div>
      {meta && <div className="mt-5 text-sm text-soft">{meta}</div>}
    </div>
  );
}
