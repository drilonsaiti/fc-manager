-- FC Manager — 0006: privilege hardening, missing foreign-key indexes, schedule slug fix.
-- Run once in the Supabase SQL editor after 0005. Additive and safe to run on a live project:
-- it only narrows privileges the app never uses and adds indexes.

-- ─────────────────────────────────────────────────────────────────────────
-- 1. Internal helpers are not an API for signed-in users
-- ─────────────────────────────────────────────────────────────────────────
-- 0001 granted EXECUTE on every app.* function to `authenticated`, and functions created later
-- (0002) got the default EXECUTE for PUBLIC. These four are SECURITY DEFINER and take a team id
-- or key from the caller, so any signed-in user who could reach them would read another club's
-- roster (app.roster_json) or fill its rate-limit buckets (app.rate_ok). They are only used from
-- other SECURITY DEFINER functions, which run as the owner and keep working.
-- app.is_member / app.can_manage / app.is_owner stay callable: RLS policies and the
-- SECURITY INVOKER functions (save_lineup, finish_match, reopen_match) need them.
revoke execute on function app.rate_ok(text, integer, integer) from public, anon, authenticated;
revoke execute on function app.roster_json(uuid) from public, anon, authenticated;
revoke execute on function app.roster_json(uuid, boolean) from public, anon, authenticated;
revoke execute on function app.me_json(uuid, text) from public, anon, authenticated;
grant execute on function app.rate_ok(text, integer, integer), app.roster_json(uuid),
  app.roster_json(uuid, boolean), app.me_json(uuid, text) to service_role;

-- ─────────────────────────────────────────────────────────────────────────
-- 2. Column-level UPDATE privileges
-- ─────────────────────────────────────────────────────────────────────────
-- RLS decides which rows an owner may update, not which columns. Without this, an owner could
-- move a membership to any user id (adding a stranger to the club) or rewrite teams.created_by.
-- The app only ever updates team_members.role and these team profile columns.
revoke update on public.team_members from authenticated;
grant update (role) on public.team_members to authenticated;

revoke update on public.teams from authenticated;
grant update (name, strict_links, default_format, is_public, slug, logo_url, city, formats, level, bio,
  contact_preference, public_schedule, public_roster_count, public_contact) on public.teams to authenticated;

-- ─────────────────────────────────────────────────────────────────────────
-- 3. Foreign keys without an index
-- ─────────────────────────────────────────────────────────────────────────
-- Postgres does not index FK columns. Without these, deleting or archiving a player scans every
-- event/response/lineup row of every club (ON DELETE CASCADE / RESTRICT checks), and so does
-- deleting a team, a season, an invite's user or a challenge.
create index if not exists lineup_entries_player_idx     on public.lineup_entries (player_id);
create index if not exists match_events_player_idx       on public.match_events (player_id);
create index if not exists match_events_related_idx      on public.match_events (related_player_id);
create index if not exists match_responses_player_idx    on public.match_responses (player_id);
create index if not exists training_responses_player_idx on public.training_responses (player_id);
create index if not exists trainings_season_idx          on public.trainings (season_id);
create index if not exists teams_created_by_idx          on public.teams (created_by);
create index if not exists team_invites_created_by_idx   on public.team_invites (created_by);
create index if not exists team_invites_used_by_idx      on public.team_invites (used_by);
create index if not exists team_blocks_blocked_idx       on app.team_blocks (blocked_team_id);
create index if not exists notifications_challenge_idx   on app.notifications (challenge_id);
create index if not exists challenge_reports_challenge_idx on app.challenge_reports (challenge_id);

-- ─────────────────────────────────────────────────────────────────────────
-- 4. Public schedule: match the slug the same way as the profile (case-insensitive)
-- ─────────────────────────────────────────────────────────────────────────
-- public_team_profile uses lower(slug) (and the unique index teams_slug_lower_key), but the
-- schedule compared it exactly, so /teams/FC-Ohrid showed the profile with an empty schedule.
create or replace function public.public_team_schedule(
  p_slug text, p_from timestamptz default now(), p_to timestamptz default now() + interval '90 days'
) returns setof jsonb
language sql stable security definer set search_path = '' as $$
  select jsonb_build_object(
    'matchId', m.id, 'kickoff', m.kickoff, 'format', m.format,
    'opponent', m.opponent, 'venue', m.venue, 'competition', m.competition
  )
  from public.matches m join public.teams t on t.id = m.team_id
  where lower(t.slug) = lower(p_slug) and t.is_public and t.public_schedule and m.is_public
    and m.status = 'scheduled' and m.kickoff >= p_from and m.kickoff < p_to
  order by m.kickoff
  limit 200;
$$;
revoke all on function public.public_team_schedule(text, timestamptz, timestamptz) from public, anon, authenticated;
grant execute on function public.public_team_schedule(text, timestamptz, timestamptz) to service_role;
