import { supabase } from "@/lib/supabase/client";
import { check, unwrap } from "./util";
import type { Lineup, LineupEntry, LineupRole } from "@/types";

interface EntryRow {
  player_id: string; role: LineupRole; slot_id: string | null; x: number | string | null; y: number | string | null; sort: number;
}

export async function getLineup(matchId: string): Promise<Lineup | null> {
  // One round trip instead of two: all three reads are independent.
  const [headResult, entryResult, matchResult] = await Promise.all([
    supabase().from("lineups").select("formation").eq("match_id", matchId).limit(1),
    supabase().from("lineup_entries").select("player_id, role, slot_id, x, y, sort").eq("match_id", matchId),
    supabase().from("matches").select("format").eq("id", matchId).limit(1),
  ]);
  const head = unwrap(headResult) as { formation: string }[];
  if (!head[0]) return null;
  const rows = unwrap(entryResult) as EntryRow[];
  const matchRows = unwrap(matchResult) as { format: Lineup["format"] }[];
  const entries: LineupEntry[] = rows.map((r) => ({
    playerId: r.player_id, role: r.role, slotId: r.slot_id,
    x: r.x == null ? null : Number(r.x), y: r.y == null ? null : Number(r.y), sort: r.sort,
  }));
  return { matchId, formation: head[0].formation, format: matchRows[0]?.format ?? "11v11", entries };
}

export async function saveLineup(matchId: string, formation: string, entries: LineupEntry[]): Promise<void> {
  check(await supabase().rpc("save_lineup", {
    p_match: matchId,
    p_formation: formation,
    p_entries: entries.map((e) => ({ player_id: e.playerId, role: e.role, slot_id: e.slotId, x: e.x, y: e.y, sort: e.sort })),
  }));
}

export interface LineupSource { matchId: string; opponent: string; kickoff: Date; formation: string; format: Lineup["format"] }

/**
 * Recent matches of the same format that have a saved lineup, for "duplicate a previous lineup".
 * Only the same format: an 11-a-side lineup cannot be saved on a 7-a-side match. The lookup is
 * bounded (latest 40 matches) so the request stays small however long the club's history is.
 */
export async function listLineupSources(teamId: string, excludeMatchId: string, format: Lineup["format"]): Promise<LineupSource[]> {
  const matches = unwrap(await supabase().from("matches").select("id, opponent, kickoff, format")
    .eq("team_id", teamId).eq("format", format).neq("id", excludeMatchId)
    .order("kickoff", { ascending: false }).limit(40)) as { id: string; opponent: string; kickoff: string; format: Lineup["format"] }[];
  if (matches.length === 0) return [];
  const heads = unwrap(await supabase().from("lineups").select("match_id, formation")
    .in("match_id", matches.map((m) => m.id))) as { match_id: string; formation: string }[];
  const formation = new Map(heads.map((h) => [h.match_id, h.formation]));
  return matches.filter((m) => formation.has(m.id)).slice(0, 10)
    .map((m) => ({ matchId: m.id, opponent: m.opponent, kickoff: new Date(m.kickoff), formation: formation.get(m.id)!, format: m.format }));
}
