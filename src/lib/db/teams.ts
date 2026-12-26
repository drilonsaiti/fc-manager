import { supabase } from "@/lib/supabase/client";
import { DbError, check, unwrap } from "./util";
import type { Member, Role, Season, Team } from "@/types";
import { isGameFormat } from "@/features/formats/config";

interface MemberRow { team_id: string; user_id: string; role: Role; display_name: string }
interface SeasonRow { id: string; team_id: string; name: string; is_active: boolean }

const toMember = (r: MemberRow): Member => ({ userId: r.user_id, teamId: r.team_id, role: r.role, displayName: r.display_name });
const toSeason = (r: SeasonRow): Season => ({ id: r.id, teamId: r.team_id, name: r.name, isActive: r.is_active });

export async function fetchMembership(userId: string): Promise<Member | null> {
  const rows = unwrap(await supabase().from("team_members").select("team_id, user_id, role, display_name")
    .eq("user_id", userId).order("created_at").limit(1)) as MemberRow[];
  return rows[0] ? toMember(rows[0]) : null;
}

export interface Membership { member: Member; team: Team }
export interface Club { memberships: Membership[]; seasons: Season[] }

type TeamRow = {
  id: string; name: string; strict_links: boolean; default_format?: string; is_public?: boolean;
  slug?: string | null; logo_url?: string | null; city?: string; formats?: string[]; level?: string; bio?: string;
  contact_preference?: Team["contactPreference"]; public_schedule?: boolean; public_roster_count?: boolean; public_contact?: boolean;
  created_by?: string | null; phone_prefix?: string; calendar_token?: string | null;
};
const toTeam = (r: TeamRow | undefined, fallbackId: string): Team => {
  const formats = (r?.formats ?? ["11v11"]).filter(isGameFormat);
  const defaultFormat = isGameFormat(r?.default_format) ? r.default_format : "11v11";
  return {
    id: r?.id ?? fallbackId, name: r?.name ?? "", strictLinks: r?.strict_links ?? false,
    defaultFormat, isPublic: r?.is_public ?? false, slug: r?.slug ?? null, logoUrl: r?.logo_url ?? null,
    city: r?.city ?? "", formats: formats.length ? formats : ["11v11"], level: r?.level ?? "any", bio: r?.bio ?? "",
    contactPreference: r?.contact_preference ?? "in_app", publicSchedule: r?.public_schedule ?? false,
    publicRosterCount: r?.public_roster_count ?? false, publicContact: r?.public_contact ?? false,
    createdBy: r?.created_by ?? null, phonePrefix: r?.phone_prefix ?? "", calendarToken: r?.calendar_token ?? null,
  };
};
/** Not a list of columns: the app then also starts on a database without the newest migration. */
const TEAM_COLUMNS = "*";

/**
 * Every team the user belongs to (U19, U17 ...) plus their seasons, in one round trip
 * (two requests in parallel). Row Level Security already limits both to the user's teams.
 */
export async function fetchClub(userId: string): Promise<Club | null> {
  const [mem, sea] = await Promise.all([
    supabase().from("team_members").select(`team_id, user_id, role, display_name, teams(${TEAM_COLUMNS})`)
      .eq("user_id", userId).order("created_at"),
    supabase().from("seasons").select("id, team_id, name, is_active").order("created_at", { ascending: false }),
  ]);
  const rows = unwrap(mem) as unknown as (MemberRow & { teams: TeamRow | TeamRow[] | null })[];
  if (rows.length === 0) return null;
  const memberships = rows.map((row) => {
    const embedded = Array.isArray(row.teams) ? row.teams[0] : row.teams;
    return { member: toMember(row), team: toTeam(embedded ?? undefined, row.team_id) };
  });
  return { memberships, seasons: (unwrap(sea) as SeasonRow[]).map(toSeason) };
}

export async function fetchTeam(teamId: string): Promise<Team | null> {
  const rows = unwrap(await supabase().from("teams").select(TEAM_COLUMNS).eq("id", teamId).limit(1)) as TeamRow[];
  return rows[0] ? toTeam(rows[0], teamId) : null;
}

export async function fetchSeasons(teamId: string): Promise<Season[]> {
  const rows = unwrap(await supabase().from("seasons").select("id, team_id, name, is_active")
    .eq("team_id", teamId).order("created_at", { ascending: false })) as SeasonRow[];
  return rows.map(toSeason);
}

export async function createTeam(name: string, displayName: string): Promise<{ teamId: string; seasonId: string }> {
  const res = unwrap(await supabase().rpc("create_team", { p_name: name, p_display_name: displayName })) as { team_id: string; season_id: string };
  return { teamId: res.team_id, seasonId: res.season_id };
}

export async function joinTeam(code: string, displayName: string): Promise<string> {
  const teamId = unwrap(await supabase().rpc("join_team", { p_code: code, p_display_name: displayName })) as string | null;
  // The database answers "no such code" with null (not an error) so that wrong guesses are counted.
  if (!teamId) throw new DbError("invalid or expired code", "P0002");
  return teamId;
}

/** Removes the club and everything it owns. Founder only; there is no undo. */
export async function deleteTeam(teamId: string): Promise<void> {
  check(await supabase().rpc("delete_team", { p_team: teamId }));
}

export async function startSeason(teamId: string, name: string): Promise<string> {
  return unwrap(await supabase().rpc("start_new_season", { p_team: teamId, p_name: name })) as string;
}

export async function renameTeam(teamId: string, name: string): Promise<void> {
  check(await supabase().from("teams").update({ name: name.trim() }).eq("id", teamId));
}

export async function updatePublicProfile(teamId: string, input: {
  isPublic: boolean; slug: string | null; defaultFormat: Team["defaultFormat"]; formats: Team["formats"];
  logoUrl: string | null; city: string; level: string; bio: string;
  contactPreference: Team["contactPreference"]; publicSchedule: boolean;
  publicRosterCount: boolean; publicContact: boolean;
}): Promise<void> {
  check(await supabase().from("teams").update({
    is_public: input.isPublic, slug: input.slug, default_format: input.defaultFormat, formats: input.formats,
    logo_url: input.logoUrl, city: input.city.trim(), level: input.level, bio: input.bio.trim(),
    contact_preference: input.contactPreference, public_schedule: input.publicSchedule,
    public_roster_count: input.publicRosterCount, public_contact: input.publicContact,
  }).eq("id", teamId));
}

export async function setStrictLinks(teamId: string, strict: boolean): Promise<void> {
  check(await supabase().from("teams").update({ strict_links: strict }).eq("id", teamId));
}

/** Digits of the country code, without + or 00. Owners only. */
export async function setPhonePrefix(teamId: string, prefix: string): Promise<void> {
  check(await supabase().from("teams").update({ phone_prefix: prefix }).eq("id", teamId));
}

/** A new calendar address for the club; calendars that use the old one stop updating. */
export async function resetCalendar(teamId: string): Promise<void> {
  check(await supabase().rpc("reset_calendar", { p_team: teamId }));
}

/** Takes the signed-in person out of a club. Refused for its only owner. */
export async function leaveTeam(teamId: string): Promise<void> {
  check(await supabase().rpc("leave_team", { p_team: teamId }));
}

/** Deletes the signed-in person's account. Refused while they are the only owner of a club. There is no undo. */
export async function deleteAccount(): Promise<void> {
  check(await supabase().rpc("delete_account"));
}

export async function listMembers(teamId: string): Promise<Member[]> {
  const rows = unwrap(await supabase().from("team_members").select("team_id, user_id, role, display_name")
    .eq("team_id", teamId).order("created_at")) as MemberRow[];
  return rows.map(toMember);
}

export async function setMemberRole(teamId: string, userId: string, role: Role): Promise<void> {
  check(await supabase().from("team_members").update({ role }).eq("team_id", teamId).eq("user_id", userId));
}

export async function removeMember(teamId: string, userId: string): Promise<void> {
  check(await supabase().from("team_members").delete().eq("team_id", teamId).eq("user_id", userId));
}

export interface Invite { code: string; role: Role; expiresAt: Date }

export async function listInvites(teamId: string): Promise<Invite[]> {
  const rows = unwrap(await supabase().from("team_invites").select("code, role, expires_at")
    .eq("team_id", teamId).is("used_at", null).gt("expires_at", new Date().toISOString())
    .order("expires_at")) as { code: string; role: Role; expires_at: string }[];
  return rows.map((r) => ({ code: r.code, role: r.role, expiresAt: new Date(r.expires_at) }));
}

export async function createInvite(teamId: string, role: Role, userId: string): Promise<string> {
  const rows = unwrap(await supabase().from("team_invites").insert({ team_id: teamId, role, created_by: userId })
    .select("code")) as { code: string }[];
  return rows[0].code;
}

export async function deleteInvite(code: string): Promise<void> {
  check(await supabase().from("team_invites").delete().eq("code", code));
}
