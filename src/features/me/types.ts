import type { AvailabilityStatus, EventKind, TrainingKind } from "@/types";

export interface HomeEvent {
  event: EventKind; token: string; opponent: string | null; kind: TrainingKind | null; isHome: boolean | null;
  startsAt: string; place: string | null; cancelled: boolean; closed: boolean; answer: AvailabilityStatus | null;
  /** The answer comes from dates the player is away. */
  away: boolean;
}
export interface HomeResult {
  opponent: string; isHome: boolean; startsAt: string; ourScore: number | null; theirScore: number | null;
  minutes: number | null; goals: number; assists: number;
}
/** What a player's own page receives: this player's data and the club's dates, nobody else's. */
export interface PlayerHome {
  team: { id: string; name: string };
  me: { id: string; name: string; number: number | null };
  calendarToken: string;
  events: HomeEvent[];
  results: HomeResult[];
  stats: { appearances: number; minutes: number; goals: number; assists: number };
  training: { held: number; attended: number };
  absences: { id: string; startsAt: string; endsAt: string; note: string }[];
}

/** Still needs an answer: can be answered and has none. */
export const isOpen = (e: HomeEvent): boolean => !e.answer && !e.closed && !e.cancelled;
