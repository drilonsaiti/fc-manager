import { supabase } from "@/lib/supabase/client";
import { check, toDate, unwrap } from "./util";
import type { Training, TrainingKind } from "@/types";

interface TrainingRow {
  id: string; team_id: string; season_id: string | null; starts_at: string; location: string;
  kind: TrainingKind | null; notes: string | null; share_token: string; responses_open: boolean; series_id?: string | null;
}

/** Not a list of columns: the app then also starts on a database without the newest migration. */
const COLUMNS = "*";

const toTraining = (r: TrainingRow): Training => ({
  id: r.id, teamId: r.team_id, seasonId: r.season_id, startsAt: toDate(r.starts_at), location: r.location,
  kind: r.kind, notes: r.notes, shareToken: r.share_token, responsesOpen: r.responses_open, seriesId: r.series_id ?? null,
});

export async function listTrainings(teamId: string, seasonId: string | null): Promise<Training[]> {
  let q = supabase().from("trainings").select(COLUMNS).eq("team_id", teamId);
  if (seasonId) q = q.eq("season_id", seasonId);
  const rows = unwrap(await q.order("starts_at", { ascending: false })) as TrainingRow[];
  return rows.map(toTraining);
}

export interface TrainingInput { startsAt: Date; location: string; kind: TrainingKind | null; notes: string | null }

const toRow = (i: TrainingInput) => ({
  starts_at: i.startsAt.toISOString(), location: i.location.trim(), kind: i.kind, notes: i.notes?.trim() || null,
});

export async function createTraining(teamId: string, seasonId: string | null, input: TrainingInput): Promise<void> {
  check(await supabase().from("trainings").insert({ team_id: teamId, season_id: seasonId, ...toRow(input) }));
}

/** One training per date, all with the same details. They stay linked, so they can be changed together. */
export async function createTrainings(teamId: string, seasonId: string | null, input: TrainingInput, dates: Date[]): Promise<void> {
  if (dates.length === 1) return createTraining(teamId, seasonId, { ...input, startsAt: dates[0] });
  const series = crypto.randomUUID();
  check(await supabase().from("trainings").insert(dates.map((startsAt) => ({ team_id: teamId, season_id: seasonId, series_id: series, ...toRow({ ...input, startsAt }) }))));
}

/** The same change for several trainings at once: all of them or none. `dates` are their new times, in the same order. */
export async function updateTrainings(ids: string[], dates: Date[], input: TrainingInput): Promise<void> {
  const row = toRow(input);
  check(await supabase().rpc("update_trainings", { p_ids: ids, p_starts: dates.map((d) => d.toISOString()), p_location: row.location, p_kind: row.kind, p_notes: row.notes }));
}

export async function deleteTrainings(ids: string[]): Promise<void> {
  check(await supabase().from("trainings").delete().in("id", ids));
}

export async function updateTraining(id: string, input: TrainingInput): Promise<void> {
  check(await supabase().from("trainings").update(toRow(input)).eq("id", id));
}

export async function deleteTraining(id: string): Promise<void> {
  check(await supabase().from("trainings").delete().eq("id", id));
}

export async function setTrainingResponsesOpen(id: string, open: boolean): Promise<void> {
  check(await supabase().from("trainings").update({ responses_open: open }).eq("id", id));
}
