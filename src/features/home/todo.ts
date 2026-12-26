import type { Match, Training } from "@/types";

const HOUR = 3600_000, DAY = 24 * HOUR;

export interface TodoInput {
  now: number;
  matches: Match[];
  trainings: Training[];
  /** Active players only. */
  squad: { homeSeenAt: Date | null }[];
  /** Squad members without an answer for the next match; null while loading. */
  unanswered: number | null;
  /** Whether the next match has a lineup; null while loading. */
  hasLineup: boolean | null;
  /** The last training: who had said yes, and who was ticked off; null while loading. */
  lastTraining: { yes: number; attended: number } | null;
}

export type Todo =
  | { kind: "live" | "result" | "lineup"; match: Match }
  | { kind: "answers"; match: Match; n: number }
  | { kind: "attendance"; training: Training }
  | { kind: "pages" };

/** The next match to play. */
export const nextMatch = (matches: Match[], now: number): Match | undefined =>
  matches.filter((m) => m.status === "scheduled" && m.kickoff.getTime() > now).sort((a, b) => a.kickoff.getTime() - b.kickoff.getTime())[0];

/** The last training that is over, while people still remember who was there. */
export const lastTraining = (trainings: Training[], now: number): Training | undefined =>
  trainings.filter((t) => t.startsAt.getTime() < now - HOUR && t.startsAt.getTime() > now - 4 * DAY).sort((a, b) => b.startsAt.getTime() - a.startsAt.getTime())[0];

/** Whether it is time to ask about the lineup (and worth loading it). */
export const lineupDue = (m: Match | undefined, now: number): boolean => !!m && m.kickoff.getTime() - now < 2 * DAY;

/**
 * What a coach should not forget, the most pressing first. Each point disappears by itself once it
 * is done, so there is nothing to tick off.
 */
export function buildTodo(i: TodoInput): Todo[] {
  const out: Todo[] = [];
  const byDate = i.matches.slice().sort((a, b) => a.kickoff.getTime() - b.kickoff.getTime());
  for (const m of byDate) {
    const at = (m.startedAt ?? m.kickoff).getTime();
    if (m.status === "live" && at < i.now - (m.durationMinutes / 60 + 1.5) * HOUR) out.push({ kind: "live", match: m });
    if (m.status === "scheduled" && m.kickoff.getTime() < i.now - 3 * HOUR) out.push({ kind: "result", match: m });
  }
  const next = nextMatch(i.matches, i.now);
  if (next && next.responsesOpen && i.unanswered && next.kickoff.getTime() - i.now < 4 * DAY) out.push({ kind: "answers", match: next, n: i.unanswered });
  if (next && lineupDue(next, i.now) && i.hasLineup === false) out.push({ kind: "lineup", match: next });
  const last = lastTraining(i.trainings, i.now);
  if (last && i.lastTraining && i.lastTraining.yes > 0 && i.lastTraining.attended === 0) out.push({ kind: "attendance", training: last });
  // A new squad: nobody has opened their page yet, so probably nobody knows about it.
  if (i.squad.length > 0 && i.squad.every((p) => !p.homeSeenAt)) out.push({ kind: "pages" });
  return out.slice(0, 5);
}
