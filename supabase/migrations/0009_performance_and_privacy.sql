-- FC Manager — 0009: third audit. Bottlenecks measured on 500 clubs / 2.9 million rows, and
-- tighter handling of private data. Run once in the Supabase SQL editor after 0008.
-- Safe on a live project: no data is changed. On a very large database the new indexes
-- take a few seconds to build.

-- ─────────────────────────────────────────────────────────────────────────
-- 1. Row Level Security that is evaluated once per query, not once per row
-- ─────────────────────────────────────────────────────────────────────────
-- The read policies called app.is_member(team_id) for every row Postgres looked at. A request
-- without a team filter (the seasons list at app start, or anything a signed-in user sends
-- straight to the API) therefore ran the function for every club's rows: one such request on
-- training_responses kept the database busy for almost four seconds.
-- `team_id = any (array(select ...))` is computed once and can use an index on team_id.
create function app.my_teams() returns setof uuid
language sql stable security definer set search_path = '' rows 5 as $$
  select m.team_id from public.team_members m where m.user_id = auth.uid();
$$;
create function app.my_owned_teams() returns setof uuid
language sql stable security definer set search_path = '' rows 5 as $$
  select m.team_id from public.team_members m where m.user_id = auth.uid() and m.role = 'owner';
$$;
revoke all on function app.my_teams(), app.my_owned_teams() from public, anon;
grant execute on function app.my_teams(), app.my_owned_teams() to authenticated, service_role;

alter policy teams_select on public.teams using (id = any (array(select app.my_teams())));
alter policy members_select on public.team_members using (team_id = any (array(select app.my_teams())));
alter policy invites_select on public.team_invites using (team_id = any (array(select app.my_owned_teams())));
alter policy seasons_select on public.seasons using (team_id = any (array(select app.my_teams())));
alter policy players_select on public.players using (team_id = any (array(select app.my_teams())));
alter policy matches_select on public.matches using (team_id = any (array(select app.my_teams())));
alter policy lineups_select on public.lineups using (team_id = any (array(select app.my_teams())));
alter policy lineup_entries_select on public.lineup_entries using (team_id = any (array(select app.my_teams())));
alter policy match_events_select on public.match_events using (team_id = any (array(select app.my_teams())));
alter policy match_responses_select on public.match_responses using (team_id = any (array(select app.my_teams())));
alter policy player_match_stats_select on public.player_match_stats using (team_id = any (array(select app.my_teams())));
alter policy trainings_select on public.trainings using (team_id = any (array(select app.my_teams())));
alter policy training_responses_select on public.training_responses using (team_id = any (array(select app.my_teams())));

-- The tables the policies filter by team that had no index on it. (Also used by the backup.)
create index if not exists lineups_team_idx            on public.lineups (team_id);
create index if not exists lineup_entries_team_idx     on public.lineup_entries (team_id);
create index if not exists match_events_team_idx       on public.match_events (team_id);
create index if not exists match_responses_team_idx    on public.match_responses (team_id);
create index if not exists player_match_stats_team_idx on public.player_match_stats (team_id);
create index if not exists training_responses_team_idx on public.training_responses (team_id);

-- ─────────────────────────────────────────────────────────────────────────
-- 2. Public search: indexes that match the filters, and literal search text
-- ─────────────────────────────────────────────────────────────────────────
create index if not exists matches_public_upcoming_idx on public.matches (kickoff) where is_public and status = 'scheduled';
create index if not exists challenges_open_idx on app.challenges (starts_at) where status = 'open';
create index if not exists teams_public_name_idx on public.teams (name) where is_public;

-- What a visitor types is text, not a pattern: "%" and "_" used to act as wildcards, so searching
-- for "_" matched every club. (This was never SQL injection: the text is always a parameter.)
create function app.like_contains(p_text text) returns text
language sql immutable parallel safe set search_path = '' as $$
  select '%' || replace(replace(replace(left(p_text, 80), '\', '\\'), '%', '\%'), '_', '\_') || '%';
$$;
revoke all on function app.like_contains(text) from public, anon, authenticated;
grant execute on function app.like_contains(text) to service_role;

create or replace function public.public_team_directory(
  p_query text default null, p_format text default null, p_area text default null,
  p_level text default null, p_limit integer default 30, p_offset integer default 0
) returns setof jsonb
language sql stable security definer set search_path = '' as $$
  select jsonb_build_object(
    'slug', t.slug, 'name', t.name, 'logoUrl', t.logo_url, 'city', t.city,
    'formats', to_jsonb(t.formats), 'level', t.level, 'bio', t.bio,
    'rosterCount', case when t.public_roster_count then
      (select count(*)::int from public.players p where p.team_id = t.id and p.active) else null end
  )
  from public.teams t
  where t.is_public
    and (p_query is null or t.name ilike app.like_contains(p_query))
    and (p_area is null or t.city ilike app.like_contains(p_area))
    and (p_format is null or p_format = any(t.formats))
    and (p_level is null or t.level = p_level)
  order by t.name
  limit least(greatest(coalesce(p_limit, 30), 1), 100)
  offset greatest(coalesce(p_offset, 0), 0);
$$;

-- The date window is kept to yesterday … 400 days ahead, whatever the caller asks for.
create or replace function public.search_upcoming_matches(
  p_query text, p_format text, p_area text, p_from timestamptz, p_to timestamptz,
  p_limit integer, p_offset integer
) returns setof jsonb
language sql stable security definer set search_path = '' as $$
  -- Pick the page first, then build JSON for those few rows only.
  select jsonb_build_object(
    'matchId', x.id, 'kickoff', x.kickoff, 'format', x.format, 'opponent', x.opponent,
    'venue', x.venue, 'competition', x.competition, 'teamSlug', x.slug, 'teamName', x.name, 'city', x.city, 'level', x.level
  )
  from (
  select m.id, m.kickoff, m.format, m.opponent, m.venue, m.competition, t.slug, t.name, t.city, t.level
  from public.matches m join public.teams t on t.id = m.team_id
  where t.is_public and t.public_schedule and m.is_public and m.status = 'scheduled'
    and m.kickoff >= greatest(p_from, now() - interval '1 day')
    and m.kickoff < least(p_to, now() + interval '400 days')
    and (p_format is null or m.format = p_format)
    and (p_area is null or m.venue ilike app.like_contains(p_area) or t.city ilike app.like_contains(p_area))
    and (p_query is null or concat_ws(' ', t.name, m.opponent, m.venue, m.competition, t.city) ilike app.like_contains(p_query))
  order by m.kickoff, m.id
  limit least(greatest(coalesce(p_limit, 50), 1), 100)
  offset greatest(coalesce(p_offset, 0), 0)
  ) x
  order by x.kickoff, x.id;
$$;

create or replace function public.search_open_challenges(
  p_query text, p_format text, p_area text, p_from timestamptz, p_to timestamptz,
  p_level text, p_limit integer, p_offset integer
) returns setof jsonb
language sql stable security definer set search_path = '' as $$
  select jsonb_build_object(
    'id', x.id, 'teamId', x.team_id, 'teamSlug', x.slug, 'teamName', x.name, 'logoUrl', x.logo_url,
    'city', x.city, 'format', x.format, 'startsAt', x.starts_at, 'endsAt', x.ends_at,
    'location', x.location, 'level', x.level, 'notes', x.notes, 'expiresAt', x.expires_at
  )
  from (
  select c.id, c.team_id, t.slug, t.name, t.logo_url, t.city, c.format, c.starts_at, c.ends_at,
    c.location, c.level, c.notes, c.expires_at
  from app.challenges c join public.teams t on t.id = c.team_id
  where c.status = 'open'
    and c.starts_at >= greatest(p_from, now() - interval '1 day')
    and c.starts_at < least(p_to, now() + interval '400 days')
    and c.expires_at > now() and t.is_public
    and (p_format is null or c.format = p_format)
    and (p_area is null or c.location ilike app.like_contains(p_area) or t.city ilike app.like_contains(p_area))
    and (p_level is null or c.level = 'any' or c.level = p_level)
    and (p_query is null or concat_ws(' ', t.name, t.city, c.location, c.notes, c.format) ilike app.like_contains(p_query))
  order by c.starts_at, c.id
  limit least(greatest(coalesce(p_limit, 30), 1), 100)
  offset greatest(coalesce(p_offset, 0), 0)
  ) x
  order by x.starts_at, x.id;
$$;

-- Rate limit and search in one call: the server used to make two round trips for every search.
create function public.public_discover(
  p_key text, p_max integer, p_kind text, p_query text, p_format text, p_area text, p_level text,
  p_from timestamptz, p_to timestamptz, p_limit integer, p_offset integer
) returns jsonb
language plpgsql security definer set search_path = '' as $$
declare v jsonb;
begin
  -- No key: the visitor's address is unknown, and strangers must not share one counter.
  if p_key is not null and not app.rate_ok(left(p_key, 160), p_max, 60) then
    return jsonb_build_object('limited', true);
  end if;
  if p_kind = 'directory' then
    select jsonb_agg(r) into v from public.public_team_directory(p_query, p_format, p_area, p_level, p_limit, p_offset) r;
  elsif p_kind = 'matches' then
    select jsonb_agg(r) into v from public.search_upcoming_matches(p_query, p_format, p_area, p_from, p_to, p_limit, p_offset) r;
  elsif p_kind = 'challenges' then
    select jsonb_agg(r) into v from public.search_open_challenges(p_query, p_format, p_area, p_from, p_to, p_level, p_limit, p_offset) r;
  else
    raise exception 'unknown list' using errcode = '22023';
  end if;
  return jsonb_build_object('data', coalesce(v, '[]'::jsonb));
end;
$$;
revoke all on function public.public_discover(text, integer, text, text, text, text, text, timestamptz, timestamptz, integer, integer)
  from public, anon, authenticated;
grant execute on function public.public_discover(text, integer, text, text, text, text, text, timestamptz, timestamptz, integer, integer)
  to service_role;

-- ─────────────────────────────────────────────────────────────────────────
-- 3. Player links stop showing the squad once answering is over
-- ─────────────────────────────────────────────────────────────────────────
-- A link kept listing the squad's current names forever: after the match, after answers were
-- closed, a year later. Closed links now return no names (the page never showed them), and a
-- match link closes one day after kick-off even if the result was never entered, as trainings do.
create or replace function public.public_get_event(p_token text, p_code text default null) returns jsonb
language plpgsql stable security definer set search_path = '' as $$
declare v jsonb;
begin
  select jsonb_build_object(
           'kind', 'match',
           'title', 'vs ' || m.opponent,
           'startsAt', m.kickoff,
           'place', m.venue,
           'team', t.name,
           'teamId', t.id,
           'strict', t.strict_links,
           'closed', s.closed,
           'me', app.me_json(m.team_id, p_code),
           'myStatus', (
             select r.status from public.match_responses r
             join public.players p on p.id = r.player_id
             where r.match_id = m.id and p_code is not null and p.team_id = m.team_id
               and p.active and p.access_code = p_code),
           'roster', app.roster_json(m.team_id, t.strict_links or s.closed))
    into v
  from public.matches m
  join public.teams t on t.id = m.team_id
  cross join lateral (
    select (not m.responses_open) or m.status <> 'scheduled' or m.kickoff < now() - interval '1 day' as closed
  ) s
  where m.share_token = p_token;
  if v is not null then return v; end if;

  select jsonb_build_object(
           'kind', 'training',
           'title', 'Training' || coalesce(' · ' || replace(tr.kind, '_', ' '), ''),
           'startsAt', tr.starts_at,
           'place', tr.location,
           'team', t.name,
           'teamId', t.id,
           'strict', t.strict_links,
           'closed', s.closed,
           'me', app.me_json(tr.team_id, p_code),
           'myStatus', (
             select r.status from public.training_responses r
             join public.players p on p.id = r.player_id
             where r.training_id = tr.id and p_code is not null and p.team_id = tr.team_id
               and p.active and p.access_code = p_code),
           'roster', app.roster_json(tr.team_id, t.strict_links or s.closed))
    into v
  from public.trainings tr
  join public.teams t on t.id = tr.team_id
  cross join lateral (
    select (not tr.responses_open) or tr.starts_at < now() - interval '1 day' as closed
  ) s
  where tr.share_token = p_token;
  return v;
end;
$$;

create or replace function public.public_submit_response(p_token text, p_player uuid, p_status text, p_client text, p_code text default null)
returns jsonb
language plpgsql security definer set search_path = '' as $$
declare
  v_match record;
  v_training record;
  v_strict boolean;
begin
  if p_status is null or p_status not in ('yes', 'maybe', 'no') then
    return jsonb_build_object('error', 'bad_status');
  end if;

  if not app.rate_ok('cli:' || coalesce(p_client, '?'), 60, 60) then
    return jsonb_build_object('error', 'rate_limited');
  end if;

  select id, team_id, status, responses_open, kickoff into v_match from public.matches where share_token = p_token;
  if found then
    if not app.rate_ok('tok:' || p_token, 300, 60) then return jsonb_build_object('error', 'rate_limited'); end if;
    if v_match.status <> 'scheduled' or not v_match.responses_open or v_match.kickoff < now() - interval '1 day' then
      return jsonb_build_object('error', 'closed');
    end if;
    select strict_links into v_strict from public.teams where id = v_match.team_id;
    if not exists (
      select 1 from public.players
      where id = p_player and team_id = v_match.team_id and active
        and (p_code is null and not v_strict or access_code = p_code)
    ) then
      return jsonb_build_object('error', 'bad_player');
    end if;
    insert into public.match_responses (match_id, player_id, team_id, status)
      values (v_match.id, p_player, v_match.team_id, p_status)
    on conflict (match_id, player_id) do update set status = excluded.status;
    return jsonb_build_object('ok', true);
  end if;

  select id, team_id, starts_at, responses_open into v_training from public.trainings where share_token = p_token;
  if found then
    if not app.rate_ok('tok:' || p_token, 300, 60) then return jsonb_build_object('error', 'rate_limited'); end if;
    if not v_training.responses_open or v_training.starts_at < now() - interval '1 day' then
      return jsonb_build_object('error', 'closed');
    end if;
    select strict_links into v_strict from public.teams where id = v_training.team_id;
    if not exists (
      select 1 from public.players
      where id = p_player and team_id = v_training.team_id and active
        and (p_code is null and not v_strict or access_code = p_code)
    ) then
      return jsonb_build_object('error', 'bad_player');
    end if;
    insert into public.training_responses (training_id, player_id, team_id, status)
      values (v_training.id, p_player, v_training.team_id, p_status)
    on conflict (training_id, player_id) do update set status = excluded.status;
    return jsonb_build_object('ok', true);
  end if;

  return jsonb_build_object('error', 'not_found');
end;
$$;

-- ─────────────────────────────────────────────────────────────────────────
-- 4. Private codes: created by the database only, and replaceable when one leaks
-- ─────────────────────────────────────────────────────────────────────────
-- players.access_code and the share tokens are secrets. The API let a coach write any value into
-- them (even "a"), and there was no way to replace one that leaked or that a former coach knows.
revoke insert, update on public.players from authenticated;
grant insert (team_id, name, shirt_number, positions, phone, active) on public.players to authenticated;
grant update (name, shirt_number, positions, phone, active) on public.players to authenticated;

revoke insert, update on public.matches from authenticated;
grant insert (team_id, season_id, opponent, kickoff, venue, competition, is_home, duration_minutes, notes,
  format, is_public, responses_open, status) on public.matches to authenticated;
grant update (season_id, opponent, kickoff, venue, competition, is_home, duration_minutes, notes,
  format, is_public, responses_open, status, started_at, our_score, their_score) on public.matches to authenticated;

revoke insert, update on public.trainings from authenticated;
grant insert (team_id, season_id, starts_at, location, kind, notes, responses_open) on public.trainings to authenticated;
grant update (season_id, starts_at, location, kind, notes, responses_open) on public.trainings to authenticated;

-- New personal code for one player, or for the whole squad (p_player null). Old links stop working.
create function public.reset_player_codes(p_team uuid, p_player uuid default null) returns integer
language plpgsql security definer set search_path = '' as $$
declare v_count integer;
begin
  if not app.can_manage(p_team) then raise exception 'not allowed' using errcode = '42501'; end if;
  update public.players set access_code = substr(replace(gen_random_uuid()::text, '-', ''), 1, 20)
    where team_id = p_team and (p_player is null or id = p_player);
  get diagnostics v_count = row_count;
  return v_count;
end;
$$;

-- New shared link for a match or a training. The old link answers "not found" from then on.
create function public.reset_share_link(p_kind text, p_event uuid) returns text
language plpgsql security definer set search_path = '' as $$
declare v_token text := replace(gen_random_uuid()::text, '-', ''); v_team uuid;
begin
  if p_kind = 'match' then select team_id into v_team from public.matches where id = p_event;
  elsif p_kind = 'training' then select team_id into v_team from public.trainings where id = p_event;
  end if;
  -- The same answer for "does not exist" and "not yours".
  if v_team is null or not app.can_manage(v_team) then raise exception 'not allowed' using errcode = '42501'; end if;
  if p_kind = 'match' then update public.matches set share_token = v_token where id = p_event;
  else update public.trainings set share_token = v_token where id = p_event;
  end if;
  return v_token;
end;
$$;
revoke all on function public.reset_player_codes(uuid, uuid), public.reset_share_link(text, uuid) from public, anon;
grant execute on function public.reset_player_codes(uuid, uuid), public.reset_share_link(text, uuid) to authenticated;

-- ─────────────────────────────────────────────────────────────────────────
-- 5. Cancelling a challenge
-- ─────────────────────────────────────────────────────────────────────────
-- Two faults: (a) a club could cancel after the game was played, which turned the OTHER club's
-- finished match into "cancelled" and dropped it from their statistics; (b) when an earlier
-- request had been withdrawn, that one was picked instead of the accepted one, so the matches
-- stayed scheduled and the wrong club was told.
create or replace function public.cancel_challenge(p_actor uuid, p_challenge uuid)
returns void
language plpgsql security definer set search_path = '' as $$
declare v_c app.challenges%rowtype; v_r app.challenge_requests%rowtype;
begin
  select * into v_c from app.challenges where id = p_challenge for update;
  if not found then raise exception 'challenge not found' using errcode = 'P0002'; end if;
  if not app.can_manage_as(v_c.team_id, p_actor) then raise exception 'not allowed' using errcode = '42501'; end if;
  if v_c.status in ('cancelled', 'declined', 'expired') then raise exception 'challenge cannot be cancelled' using errcode = '22023'; end if;
  -- At most one request per challenge is not cancelled (unique index), and that is the one that counts.
  select * into v_r from app.challenge_requests where challenge_id = p_challenge and status <> 'cancelled' for update;
  if exists (select 1 from public.matches
             where id in (v_r.home_match_id, v_r.away_match_id) and status in ('live', 'final')) then
    raise exception 'challenge cannot be cancelled' using errcode = '22023';
  end if;
  update app.challenges set status = 'cancelled' where id = p_challenge;
  update app.challenge_requests set status = 'cancelled' where challenge_id = p_challenge and status = 'requested';
  if v_r.team_id is not null then
    update public.matches set status = 'cancelled'
      where id in (v_r.home_match_id, v_r.away_match_id) and status = 'scheduled';
    insert into app.notifications (team_id, kind, challenge_id, challenge_team_id, request_id, payload)
      values (v_r.team_id, 'challenge_status', p_challenge, v_c.team_id, v_r.id,
        jsonb_build_object('status', 'cancelled'));
  end if;
end;
$$;

-- Expire and list in one call, so opening the inbox is one round trip from the server, not two.
create function public.open_challenge_inbox(p_actor uuid, p_team uuid) returns jsonb
language plpgsql security definer set search_path = '' as $$
begin
  if not app.can_manage_as(p_team, p_actor) then raise exception 'not allowed' using errcode = '42501'; end if;
  perform public.expire_challenges();
  return public.team_challenge_inbox(p_actor, p_team);
end;
$$;
revoke all on function public.open_challenge_inbox(uuid, uuid) from public, anon, authenticated;
grant execute on function public.open_challenge_inbox(uuid, uuid) to service_role;

-- ─────────────────────────────────────────────────────────────────────────
-- 6. Limits, so one account cannot fill the database for everyone
-- ─────────────────────────────────────────────────────────────────────────
-- The free plan switches the whole project to read-only at 500 MB. Anyone can sign up, and one
-- request could insert 20,000 players or put megabytes into a single text array. The limits are
-- far above what a real club reaches. NOT VALID: existing rows are left alone.
alter table public.players add constraint players_positions_size
  check (cardinality(positions) <= 20 and octet_length(positions::text) <= 1000) not valid;
alter table public.lineup_entries add constraint lineup_entries_slot_size check (char_length(slot_id) <= 20) not valid;

create function app.enforce_row_limit() returns trigger
language plpgsql security definer set search_path = '' as $$
declare v_over boolean := false;
begin
  if tg_table_name = 'players' then
    select exists (select 1 from (select distinct team_id from new_rows) n
      where (select count(*) from public.players t where t.team_id = n.team_id) > 500) into v_over;
  elsif tg_table_name = 'matches' then
    select exists (select 1 from (select distinct team_id from new_rows) n
      where (select count(*) from public.matches t where t.team_id = n.team_id) > 5000) into v_over;
  elsif tg_table_name = 'trainings' then
    select exists (select 1 from (select distinct team_id from new_rows) n
      where (select count(*) from public.trainings t where t.team_id = n.team_id) > 5000) into v_over;
  elsif tg_table_name = 'match_events' then
    select exists (select 1 from (select distinct match_id from new_rows) n
      where (select count(*) from public.match_events t where t.match_id = n.match_id) > 300) into v_over;
  end if;
  if v_over then raise exception 'row limit reached' using errcode = '54000'; end if;
  return null;
end;
$$;
revoke all on function app.enforce_row_limit() from public, anon, authenticated;
create trigger players_row_limit after insert on public.players
  referencing new table as new_rows for each statement execute function app.enforce_row_limit();
create trigger matches_row_limit after insert on public.matches
  referencing new table as new_rows for each statement execute function app.enforce_row_limit();
create trigger trainings_row_limit after insert on public.trainings
  referencing new table as new_rows for each statement execute function app.enforce_row_limit();
create trigger match_events_row_limit after insert on public.match_events
  referencing new table as new_rows for each statement execute function app.enforce_row_limit();

-- ─────────────────────────────────────────────────────────────────────────
-- 7. Rate-limit counters
-- ─────────────────────────────────────────────────────────────────────────
-- Short-lived counters written on every answer and search. UNLOGGED skips the write-ahead log
-- (losing them in a crash is harmless), and the index makes the clean-up a lookup, not a scan.
alter table app.rate_hits set unlogged;
create index if not exists rate_hits_bucket_idx on app.rate_hits (bucket);
alter table app.rate_hits enable row level security;   -- no policies: only the definer functions use it
alter function app.touch_updated_at() set search_path = '';
