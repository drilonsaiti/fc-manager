import { supabase } from "@/lib/supabase/client";
import { check, toDate, toDateOrNull, unwrap } from "./util";
import type { Absence, Player } from "@/types";

interface PlayerRow {
  id: string; team_id: string; name: string; shirt_number: number | null;
  positions: string[]; phone: string | null; active: boolean; access_code: string; home_seen_at?: string | null;
}

export const toPlayer = (r: PlayerRow): Player => ({
  id: r.id, teamId: r.team_id, name: r.name, number: r.shirt_number,
  positions: r.positions ?? [], phone: r.phone, active: r.active, accessCode: r.access_code,
  homeSeenAt: toDateOrNull(r.home_seen_at ?? null),
});

// "*" and not a list of columns: the app then also starts on a database without the newest migration.
export async function listPlayers(teamId: string): Promise<Player[]> {
  const rows = unwrap(await supabase().from("players")
    .select("*").eq("team_id", teamId).order("name")) as PlayerRow[];
  return rows.map(toPlayer);
}

export interface PlayerInput { name: string; number: number | null; positions: string[]; phone: string | null }

export async function addPlayer(teamId: string, input: PlayerInput): Promise<void> {
  check(await supabase().from("players").insert({
    team_id: teamId, name: input.name.trim(), shirt_number: input.number,
    positions: input.positions, phone: input.phone?.trim() || null,
  }));
}

/** A pasted squad list, in one request: either everyone is added or no one. */
export async function addPlayers(teamId: string, list: { name: string; number: number | null; phone: string | null }[]): Promise<void> {
  check(await supabase().from("players").insert(list.map((p) => ({ team_id: teamId, name: p.name, shirt_number: p.number, phone: p.phone, positions: [] }))));
}

export async function updatePlayer(id: string, patch: Partial<PlayerInput> & { active?: boolean }): Promise<void> {
  const row: Record<string, unknown> = {};
  if (patch.name !== undefined) row.name = patch.name.trim();
  if (patch.number !== undefined) row.shirt_number = patch.number;
  if (patch.positions !== undefined) row.positions = patch.positions;
  if (patch.phone !== undefined) row.phone = patch.phone?.trim() || null;
  if (patch.active !== undefined) row.active = patch.active;
  check(await supabase().from("players").update(row).eq("id", id));
}

/** New private code for one player, or for the whole squad: links sent before stop identifying them. */
export async function resetPlayerCodes(teamId: string, playerId: string | null = null): Promise<number> {
  return unwrap(await supabase().rpc("reset_player_codes", { p_team: teamId, p_player: playerId })) as number;
}

/**
 * Removes what identifies a former player (name, number, phone, positions, private link) and keeps
 * the bare numbers, so old match reports and season totals still add up. Dates away and their notes
 * go too. There is no undo.
 */
export async function erasePlayer(teamId: string, id: string, placeholder: string): Promise<void> {
  await updatePlayer(id, { name: placeholder, number: null, positions: [], phone: null, active: false });
  await resetPlayerCodes(teamId, id);
  check(await supabase().from("player_absences").delete().eq("player_id", id));
}

/** Who is away now or later. */
export async function listAbsences(teamId: string): Promise<Absence[]> {
  const rows = unwrap(await supabase().from("player_absences").select("id, player_id, starts_at, ends_at, note")
    .eq("team_id", teamId).gt("ends_at", new Date().toISOString()).order("starts_at")) as { id: string; player_id: string; starts_at: string; ends_at: string; note: string }[];
  return rows.map((r) => ({ id: r.id, playerId: r.player_id, startsAt: toDate(r.starts_at), endsAt: toDate(r.ends_at), note: r.note }));
}

export async function addAbsence(teamId: string, playerId: string, from: Date, to: Date, note: string): Promise<void> {
  check(await supabase().from("player_absences").insert({ team_id: teamId, player_id: playerId, starts_at: from.toISOString(), ends_at: to.toISOString(), note: note.trim() }));
}

export async function removeAbsence(id: string): Promise<void> {
  check(await supabase().from("player_absences").delete().eq("id", id));
}
