import { supabase } from "@/lib/supabase/client";
import { DbError } from "./util";

/** Every table that belongs to a team, with the columns that give its rows a fixed order. */
const TABLES = [
  ["team_members", "user_id"], ["seasons", "id"], ["players", "id"], ["matches", "id"], ["lineups", "match_id"],
  ["lineup_entries", "match_id,player_id"], ["match_events", "id"], ["match_responses", "match_id,player_id"],
  ["player_match_stats", "match_id,player_id"], ["trainings", "id"], ["training_responses", "training_id,player_id"],
  ["player_absences", "id"],
] as const;

const PAGE = 1000;

/**
 * All rows of one table. The API returns at most 1000 rows per request, so a single read would
 * silently cut a busy club's answers or lineups short; this keeps reading until it has them all.
 */
async function fetchAll(table: string, teamId: string, order: string): Promise<unknown[]> {
  const rows: unknown[] = [];
  for (;;) {
    let q = supabase().from(table).select("*", { count: "exact" }).eq("team_id", teamId);
    for (const column of order.split(",")) q = q.order(column);
    const { data, error, count } = await q.range(rows.length, rows.length + PAGE - 1);
    if (error) throw new DbError(error.message, error.code);
    rows.push(...(data ?? []));
    if (!data?.length || rows.length >= (count ?? 0)) return rows;
  }
}

/** Everything the team owns, as plain JSON. The free Supabase plan has no automatic backups. */
export async function exportTeam(teamId: string): Promise<Record<string, unknown>> {
  const [team, ...tables] = await Promise.all([
    supabase().from("teams").select("*").eq("id", teamId),
    ...TABLES.map(([table, order]) => fetchAll(table, teamId, order)),
  ]);
  if (team.error) throw new DbError(team.error.message, team.error.code);
  const out: Record<string, unknown> = { exportedAt: new Date().toISOString(), teamId, team: team.data?.[0] ?? null };
  TABLES.forEach(([table], i) => { out[table] = tables[i]; });
  return out;
}
