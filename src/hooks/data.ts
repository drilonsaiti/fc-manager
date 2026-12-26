"use client";
import useSWR, { useSWRConfig } from "swr";
import { useCallback, useMemo } from "react";
import { listAbsences, listPlayers } from "@/lib/db/players";
import { getMatch, listMatches } from "@/lib/db/matches";
import { listTrainings } from "@/lib/db/trainings";
import { listResponses } from "@/lib/db/responses";
import { getLineup } from "@/lib/db/lineup";
import { listEvents } from "@/lib/db/events";
import { fetchSeasonStats, fetchTrainingAttendance } from "@/lib/db/stats";
import { buildRows, summarize } from "@/features/availability/logic";
import { useAuth } from "@/contexts/AuthContext";
import type { EventKind } from "@/types";

// Authenticated rows stay in the browser and are scoped by user in every SWR key.
// Avoid refetching every dataset whenever a coach changes tabs or returns to the app.
const opts = { revalidateOnFocus: false, dedupingInterval: 10_000 } as const;

/**
 * Marks cached lists as out of date (by the first part of their key: "matches", "season-stats" …)
 * so the next screen that shows them loads fresh data instead of what it remembered.
 */
export function useInvalidate() {
  const { mutate } = useSWRConfig();
  return useCallback(
    (...kinds: string[]) => mutate((key) => Array.isArray(key) && typeof key[0] === "string" && kinds.includes(key[0])),
    [mutate],
  );
}

export function usePlayers(teamId: string | undefined) {
  const { userId } = useAuth();
  const r = useSWR(userId && teamId ? ["players", userId, teamId] : null, () => listPlayers(teamId!), opts);
  return { players: r.data ?? [], loading: !r.data && !r.error, error: r.error, mutate: r.mutate };
}

/** Dates away, now and later. */
export function useAbsences(teamId: string | undefined) {
  const { userId } = useAuth();
  const r = useSWR(userId && teamId ? ["absences", userId, teamId] : null, () => listAbsences(teamId!), opts);
  return { absences: r.data ?? [], mutate: r.mutate };
}

export function useMatches(teamId: string | undefined, seasonId: string | undefined) {
  const { userId } = useAuth();
  const r = useSWR(userId && teamId && seasonId ? ["matches", userId, teamId, seasonId] : null, () => listMatches(teamId!, seasonId!), opts);
  return { matches: r.data ?? [], loading: !r.data && !r.error, error: r.error, mutate: r.mutate };
}

export function useMatch(id: string | undefined) {
  const { userId } = useAuth();
  const r = useSWR(userId && id ? ["match", userId, id] : null, () => getMatch(id!), opts);
  return { match: r.data ?? null, loading: r.data === undefined && !r.error, error: r.error, mutate: r.mutate };
}

export function useTrainings(teamId: string | undefined, seasonId: string | undefined) {
  const { userId } = useAuth();
  const r = useSWR(userId && teamId && seasonId ? ["trainings", userId, teamId, seasonId] : null, () => listTrainings(teamId!, seasonId!), opts);
  return { trainings: r.data ?? [], loading: !r.data && !r.error, error: r.error, mutate: r.mutate };
}

export function useLineup(matchId: string | undefined) {
  const { userId } = useAuth();
  const r = useSWR(userId && matchId ? ["lineup", userId, matchId] : null, () => getLineup(matchId!), opts);
  return { lineup: r.data ?? null, loading: r.data === undefined && !r.error, mutate: r.mutate };
}

/** While a match is live, poll so a second coach's phone shows the same timeline and score. */
export function useEvents(matchId: string | undefined, live = false) {
  const { userId } = useAuth();
  const r = useSWR(userId && matchId ? ["events", userId, matchId] : null, () => listEvents(matchId!),
    live ? { ...opts, refreshInterval: 15_000, refreshWhenHidden: false, revalidateOnFocus: true } : opts);
  return { events: r.data ?? [], loading: !r.data && !r.error, mutate: r.mutate };
}

/**
 * Squad × responses for one match or training. While answers can still come in (`live`) it polls,
 * so they appear as the coach watches; a finished match or past training is read once.
 */
export function useAvailability(
  kind: EventKind,
  eventId: string | undefined,
  players: { id: string; name: string; number: number | null; active: boolean }[],
  live = true,
) {
  const { userId } = useAuth();
  const r = useSWR(userId && eventId ? ["responses", userId, kind, eventId] : null, () => listResponses(kind, eventId!), {
    ...opts, revalidateOnFocus: live, refreshInterval: live ? 30_000 : 0, refreshWhenHidden: false,
  });
  const responses = r.data;
  const rows = useMemo(
    () => buildRows(players.filter((p) => p.active).map((p) => ({ id: p.id, name: p.name, number: p.number })), responses ?? []),
    [players, responses],
  );
  const summary = useMemo(() => summarize(rows), [rows]);
  return { responses: responses ?? [], rows, summary, loading: !responses && !r.error, mutate: r.mutate };
}

export function useSeasonStats(teamId: string | undefined, seasonId: string | undefined) {
  const { userId } = useAuth();
  const r = useSWR(userId && teamId && seasonId ? ["season-stats", userId, teamId, seasonId] : null, async () => {
    const [stats, training] = await Promise.all([fetchSeasonStats(teamId!, seasonId!), fetchTrainingAttendance(teamId!, seasonId!)]);
    return { stats, training };
  }, opts);
  return { data: r.data ?? null, loading: !r.data && !r.error, error: r.error };
}
