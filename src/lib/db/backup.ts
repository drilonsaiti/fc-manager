import { supabase } from "@/lib/supabase/client";
import { unwrap } from "./util";

const TABLES = [
  "seasons", "players", "matches", "lineups", "lineup_entries", "match_events",
  "match_responses", "player_match_stats", "trainings", "training_responses",
] as const;

/** Everything the team owns, as plain JSON. The free Supabase plan has no automatic backups. */
export async function exportTeam(teamId: string): Promise<Record<string, unknown>> {
  const out: Record<string, unknown> = { exportedAt: new Date().toISOString(), teamId };
  // Eleven independent reads: fetch them in parallel rather than one round trip at a time.
  const [team, ...tables] = await Promise.all([
    supabase().from("teams").select("id, name, created_at").eq("id", teamId),
    ...TABLES.map((t) => supabase().from(t).select("*").eq("team_id", teamId)),
  ]);
  out.team = (unwrap(team) as unknown[])[0] ?? null;
  TABLES.forEach((t, i) => { out[t] = unwrap(tables[i]); });
  return out;
}
