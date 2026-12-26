// Domain types. Database rows are snake_case; repositories in lib/db map them to these.

export type Role = "owner" | "coach" | "staff";
import type { GameFormat } from "@/features/formats/config";

export interface Team {
  id: string; name: string; strictLinks: boolean; defaultFormat: GameFormat;
  isPublic: boolean; slug: string | null; logoUrl: string | null; city: string; formats: GameFormat[];
  level: string; bio: string; contactPreference: "in_app" | "email" | "phone";
  publicSchedule: boolean; publicRosterCount: boolean; publicContact: boolean;
  /** The user who created the club. Other owners cannot demote or remove them. */
  createdBy: string | null;
  /** Country code for WhatsApp ("389"); empty until an owner sets it. */
  phonePrefix: string;
  /** Opens the club's calendar (dates and places only). Null until migration 0010 has run. */
  calendarToken: string | null;
}

export interface Member {
  userId: string;
  teamId: string;
  role: Role;
  displayName: string;
}

export interface Season { id: string; teamId: string; name: string; isActive: boolean }

/** A squad member. Does not need an account. */
export interface Player {
  id: string;
  teamId: string;
  name: string;
  number: number | null;
  /** First entry is the primary position. */
  positions: string[];
  phone: string | null;
  active: boolean;
  /** Private code that turns an event link into this player's personal link. Coaches only. */
  accessCode: string;
  /** When the player last opened their own page; null = never. */
  homeSeenAt: Date | null;
}

/** Dates on which a player is away. Matches and trainings in that time are answered "no" by the database. */
export interface Absence { id: string; playerId: string; startsAt: Date; endsAt: Date; note: string }

export type MatchStatus = "scheduled" | "live" | "final" | "cancelled";
export type Competition = "league" | "cup" | "friendly" | "tournament";

export interface Match {
  id: string;
  teamId: string;
  seasonId: string | null;
  opponent: string;
  kickoff: Date;
  venue: string;
  competition: Competition;
  isHome: boolean;
  status: MatchStatus;
  durationMinutes: number;
  format: GameFormat;
  isPublic: boolean;
  startedAt: Date | null;
  ourScore: number | null;
  theirScore: number | null;
  notes: string | null;
  shareToken: string;
  responsesOpen: boolean;
}

export type AvailabilityStatus = "yes" | "maybe" | "no";
/** What the coach sees per player: an answer, or nothing yet. */
export type AvailabilityState = AvailabilityStatus | "none";

export type EventKind = "match" | "training";

export interface Training {
  id: string;
  teamId: string;
  seasonId: string | null;
  startsAt: Date;
  location: string;
  kind: TrainingKind | null;
  notes: string | null;
  shareToken: string;
  responsesOpen: boolean;
  /** Trainings created together as a weekly series share this id. */
  seriesId: string | null;
}
export type TrainingKind = "fitness" | "technical" | "tactical" | "match_practice" | "other";

export interface Response {
  playerId: string;
  status: AvailabilityStatus | null;
  attended: boolean;
  updatedAt: Date;
  /** The "no" comes from an absence, not from the player. */
  away?: boolean;
}

export type LineupRole = "starter" | "bench";

export interface LineupEntry {
  playerId: string;
  role: LineupRole;
  slotId: string | null;
  x: number | null;
  y: number | null;
  sort: number;
}

export interface Lineup { matchId: string; formation: string; format?: GameFormat; entries: LineupEntry[] }

export type EventType = "goal" | "own_goal" | "yellow" | "red" | "sub";
export type Side = "us" | "them";

export interface MatchEvent {
  id: string;
  matchId: string;
  type: EventType;
  side: Side;
  minute: number;
  playerId: string | null;
  /** Assist (for a goal) or the player coming on (for a substitution). */
  relatedPlayerId: string | null;
  createdAt: Date;
}

export interface PlayerMatchStat {
  playerId: string;
  started: boolean;
  minutes: number;
  goals: number;
  assists: number;
  yellow: number;
  red: number;
  ownGoals: number;
}

export interface SeasonPlayerStat {
  playerId: string;
  appearances: number;
  starts: number;
  subAppearances: number;
  minutes: number;
  goals: number;
  assists: number;
  yellow: number;
  red: number;
  ownGoals: number;
  wins: number;
  draws: number;
  losses: number;
}

/** What the public availability page receives (no private data). */
export interface PublicEvent {
  kind: EventKind;
  title: string;
  startsAt: string;
  place: string;
  team: string;
  closed: boolean;
  teamId: string;
  /** Club only accepts personal links; the shared link lists no names. */
  strict: boolean;
  /** Set when the link carried a valid personal code. */
  me: { id: string; name: string; number: number | null } | null;
  /** The answer this player already gave. Only sent with a valid personal code. */
  myStatus?: AvailabilityStatus | null;
  roster: { id: string; name: string; number: number | null }[];
}
