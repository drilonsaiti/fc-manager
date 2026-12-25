-- FC Manager — 0008: second audit. Fixes found by probing the schema on a real Postgres engine.
-- Run once in the Supabase SQL editor after 0007. Safe on a live project.

-- ─────────────────────────────────────────────────────────────────────────
-- 1. join_team: wrong guesses now count against the attempt limit
-- ─────────────────────────────────────────────────────────────────────────
-- The function used to RAISE for a wrong code. An exception rolls the whole call back, including
-- the rate-limit counter it had just increased, so only successful joins were ever counted and
-- codes could be guessed without limit. A wrong code now returns NULL (the counter is kept) and
-- the app shows the same "invalid or expired code" message. New codes are also longer (80 bits).
create or replace function public.join_team(p_code text, p_display_name text) returns uuid
language plpgsql security definer set search_path = '' as $$
declare
  v_uid uuid := auth.uid();
  v_invite public.team_invites%rowtype;
begin
  if v_uid is null then raise exception 'not signed in' using errcode = '28000'; end if;
  if not app.rate_ok('join:' || v_uid::text, 10, 3600) then
    raise exception 'too many attempts' using errcode = '54000';
  end if;

  select * into v_invite from public.team_invites
  where code = lower(btrim(p_code)) and used_at is null and expires_at > now()
  for update;
  if not found then return null; end if;   -- invalid or expired; no exception, so the attempt is counted

  -- Already a member: nothing to do, and the code stays valid for the person it was meant for.
  if exists (select 1 from public.team_members where team_id = v_invite.team_id and user_id = v_uid) then
    return v_invite.team_id;
  end if;

  insert into public.team_members (team_id, user_id, role, display_name)
    values (v_invite.team_id, v_uid, v_invite.role, btrim(p_display_name));
  update public.team_invites set used_by = v_uid, used_at = now() where code = v_invite.code;

  return v_invite.team_id;
end;
$$;

alter table public.team_invites
  alter column code set default substr(replace(gen_random_uuid()::text, '-', ''), 1, 20);

-- ─────────────────────────────────────────────────────────────────────────
-- 2. A match that came from an accepted challenge can be deleted again
-- ─────────────────────────────────────────────────────────────────────────
-- The request row pointed at both clubs' matches with a plain foreign key, so deleting either
-- match failed ("still referenced"). The request now simply forgets a deleted match.
alter table app.challenge_requests
  drop constraint challenge_requests_home_match_id_challenge_team_id_fkey,
  drop constraint challenge_requests_away_match_id_team_id_fkey;
alter table app.challenge_requests
  add constraint challenge_requests_home_match_id_challenge_team_id_fkey
    foreign key (home_match_id, challenge_team_id) references public.matches (id, team_id)
    on delete set null (home_match_id),
  add constraint challenge_requests_away_match_id_team_id_fkey
    foreign key (away_match_id, team_id) references public.matches (id, team_id)
    on delete set null (away_match_id);

-- ─────────────────────────────────────────────────────────────────────────
-- 3. Challenges: expiry that actually happens, no accepting after the date, no repeat confirms
-- ─────────────────────────────────────────────────────────────────────────
-- expire_challenges() existed but nothing called it; the server now runs it when an inbox is
-- opened (and on the keep-alive ping). This index keeps that a cheap lookup.
create index if not exists challenges_expiry_idx on app.challenges (expires_at) where status in ('open', 'requested');
create index if not exists notifications_team_created_idx on app.notifications (team_id, created_at desc);

create or replace function public.respond_to_challenge(p_actor uuid, p_request uuid, p_accept boolean)
returns jsonb
language plpgsql security definer set search_path = '' as $$
declare
  v_r app.challenge_requests%rowtype;
  v_c app.challenges%rowtype;
  v_home uuid;
  v_away uuid;
  v_season uuid;
  v_requester public.teams%rowtype;
begin
  select * into v_r from app.challenge_requests where id = p_request for update;
  if not found then raise exception 'request not found' using errcode = 'P0002'; end if;
  if not app.can_manage_as(v_r.challenge_team_id, p_actor) then raise exception 'not allowed' using errcode = '42501'; end if;
  if v_r.status <> 'requested' then raise exception 'request already handled' using errcode = '22023'; end if;
  select * into v_c from app.challenges where id = v_r.challenge_id for update;
  if p_accept then
    -- Accepting creates a match for both clubs; never for a date that has already passed.
    if v_c.status <> 'requested' or v_c.starts_at <= now() then
      raise exception 'challenge unavailable' using errcode = 'P0002';
    end if;
    select * into v_requester from public.teams where id = v_r.team_id;
    select id into v_season from public.seasons where team_id = v_r.challenge_team_id and is_active limit 1;
    insert into public.matches (team_id, season_id, opponent, kickoff, venue, competition, is_home, format)
      values (v_r.challenge_team_id, v_season, v_requester.name, v_c.starts_at, v_c.location, 'friendly', true, v_c.format)
      returning id into v_home;
    select id into v_season from public.seasons where team_id = v_r.team_id and is_active limit 1;
    insert into public.matches (team_id, season_id, opponent, kickoff, venue, competition, is_home, format)
      select v_r.team_id, v_season, t.name, v_c.starts_at, v_c.location, 'friendly', false, v_c.format
      from public.teams t where t.id = v_r.challenge_team_id
      returning id into v_away;
    update app.challenge_requests set status = 'accepted', home_match_id = v_home, away_match_id = v_away
      where id = p_request;
    update app.challenges set status = 'accepted' where id = v_c.id;
    insert into app.notifications (team_id, kind, challenge_id, challenge_team_id, request_id, payload)
      values (v_r.team_id, 'challenge_status', v_c.id, v_c.team_id, p_request, jsonb_build_object('status', 'accepted'));
    return jsonb_build_object('status', 'accepted', 'homeMatchId', v_home, 'awayMatchId', v_away);
  else
    update app.challenge_requests set status = 'declined' where id = p_request;
    update app.challenges set status = 'declined' where id = v_c.id;
    insert into app.notifications (team_id, kind, challenge_id, challenge_team_id, request_id, payload)
      values (v_r.team_id, 'challenge_status', v_c.id, v_c.team_id, p_request, jsonb_build_object('status', 'declined'));
    return jsonb_build_object('status', 'declined');
  end if;
end;
$$;

-- Confirming used to work any number of times, each one sending the other club a notification.
create or replace function public.confirm_challenge(p_actor uuid, p_request uuid)
returns void
language plpgsql security definer set search_path = '' as $$
declare v_r app.challenge_requests%rowtype; v_status text;
begin
  select * into v_r from app.challenge_requests where id = p_request for update;
  if not found or v_r.status <> 'accepted' then raise exception 'request not confirmable' using errcode = 'P0002'; end if;
  if not app.can_manage_as(v_r.team_id, p_actor) then raise exception 'not allowed' using errcode = '42501'; end if;
  select status into v_status from app.challenges where id = v_r.challenge_id for update;
  if v_status is distinct from 'accepted' then raise exception 'request not confirmable' using errcode = 'P0002'; end if;
  update app.challenges set status = 'confirmed' where id = v_r.challenge_id;
  insert into app.notifications (team_id, kind, challenge_id, challenge_team_id, request_id, payload)
    values (v_r.challenge_team_id, 'challenge_status', v_r.challenge_id, v_r.challenge_team_id, p_request,
      jsonb_build_object('status', 'confirmed'));
end;
$$;

-- The inbox returned every request and notification the club ever had. Newest 100 / 50 now.
create or replace function public.team_challenge_inbox(p_actor uuid, p_team uuid) returns jsonb
language sql stable security definer set search_path = '' as $$
  select jsonb_build_object(
    'challenges', coalesce((select jsonb_agg(jsonb_build_object(
      'id', c.id, 'format', c.format, 'startsAt', c.starts_at, 'endsAt', c.ends_at,
      'location', c.location, 'level', c.level, 'notes', c.notes, 'status', c.status,
      'expiresAt', c.expires_at) order by c.starts_at)
      from app.challenges c where c.team_id = p_team and c.status in ('open', 'requested')), '[]'::jsonb),
    'requests', coalesce((select jsonb_agg(x.item order by x.created_at desc) from (
      select r.created_at, jsonb_build_object(
        'id', r.id, 'challengeId', r.challenge_id, 'challengeTeamId', r.challenge_team_id,
        'teamId', r.team_id, 'teamName', requester.name, 'message', r.message,
        'status', r.status, 'createdAt', r.created_at, 'homeMatchId', r.home_match_id,
        'awayMatchId', r.away_match_id, 'format', c.format, 'startsAt', c.starts_at,
        'location', c.location, 'challengeStatus', c.status) as item
      from app.challenge_requests r join public.teams requester on requester.id = r.team_id
      join app.challenges c on c.id = r.challenge_id
      where r.challenge_team_id = p_team or r.team_id = p_team
      order by r.created_at desc limit 100) x), '[]'::jsonb),
    'notifications', coalesce((select jsonb_agg(x.item order by x.created_at desc) from (
      select n.created_at, jsonb_build_object(
        'id', n.id, 'kind', n.kind, 'payload', n.payload, 'createdAt', n.created_at,
        'readAt', n.read_at) as item
      from app.notifications n where n.team_id = p_team
      order by n.created_at desc limit 50) x), '[]'::jsonb)
  )
  where app.can_manage_as(p_team, p_actor);
$$;

-- ─────────────────────────────────────────────────────────────────────────
-- 4. Match results: no result for a cancelled match, reopen only a finished one
-- ─────────────────────────────────────────────────────────────────────────
create or replace function public.finish_match(p_match uuid, p_our integer, p_their integer, p_stats jsonb) returns void
language plpgsql set search_path = '' as $$
declare v_team uuid; v_status text;
begin
  select team_id, status into v_team, v_status from public.matches where id = p_match;
  if v_team is null then raise exception 'match not found' using errcode = 'P0002'; end if;
  if not app.can_manage(v_team) then raise exception 'not allowed' using errcode = '42501'; end if;
  if v_status = 'cancelled' then raise exception 'match is cancelled' using errcode = '23514'; end if;

  delete from public.player_match_stats where match_id = p_match;
  insert into public.player_match_stats
    (match_id, player_id, team_id, started, minutes, goals, assists, yellow, red, own_goals)
  select p_match, (s ->> 'player_id')::uuid, v_team, (s ->> 'started')::boolean,
         (s ->> 'minutes')::smallint, (s ->> 'goals')::smallint, (s ->> 'assists')::smallint,
         (s ->> 'yellow')::smallint, (s ->> 'red')::smallint, (s ->> 'own_goals')::smallint
  from jsonb_array_elements(p_stats) s;

  update public.matches set status = 'final', our_score = p_our, their_score = p_their where id = p_match;
end;
$$;

create or replace function public.reopen_match(p_match uuid) returns void
language plpgsql set search_path = '' as $$
declare v_team uuid; v_status text;
begin
  select team_id, status into v_team, v_status from public.matches where id = p_match;
  if v_team is null then raise exception 'match not found' using errcode = 'P0002'; end if;
  if not app.can_manage(v_team) then raise exception 'not allowed' using errcode = '42501'; end if;
  if v_status <> 'final' then raise exception 'match is not finished' using errcode = '23514'; end if;
  delete from public.player_match_stats where match_id = p_match;
  update public.matches set status = 'live', our_score = null, their_score = null where id = p_match;
end;
$$;

-- ─────────────────────────────────────────────────────────────────────────
-- 5. Starting a new season is an owner action (the app only offers it to owners)
-- ─────────────────────────────────────────────────────────────────────────
create or replace function public.start_new_season(p_team uuid, p_name text) returns uuid
language plpgsql security definer set search_path = '' as $$
declare v_season uuid;
begin
  if not app.is_owner(p_team) then raise exception 'not allowed' using errcode = '42501'; end if;
  update public.seasons set is_active = false where team_id = p_team and is_active;
  insert into public.seasons (team_id, name, is_active) values (p_team, btrim(p_name), true)
    returning id into v_season;
  return v_season;
end;
$$;

-- ─────────────────────────────────────────────────────────────────────────
-- 6. Deleting a club
-- ─────────────────────────────────────────────────────────────────────────
-- A club with any match history could not be deleted at all, not even from the dashboard:
-- the cascade from teams reaches players and seasons first, and those are protected by
-- ON DELETE RESTRICT from match events, stats and matches. This removes everything in an
-- order that works. Only the founder may do it (or any owner once the founder has left).
create function public.delete_team(p_team uuid) returns void
language plpgsql security definer set search_path = '' as $$
declare v_uid uuid := auth.uid(); v_founder uuid;
begin
  if v_uid is null then raise exception 'not signed in' using errcode = '28000'; end if;
  select created_by into v_founder from public.teams where id = p_team for update;
  if not found or not app.is_owner(p_team) or not (
    v_founder = v_uid
    or not exists (select 1 from public.team_members where team_id = p_team and user_id = v_founder)
  ) then
    raise exception 'not allowed' using errcode = '42501';
  end if;

  delete from public.matches where team_id = p_team;     -- lineups, events, answers and stats go with them
  delete from public.trainings where team_id = p_team;
  delete from public.players where team_id = p_team;
  delete from public.seasons where team_id = p_team;
  delete from public.teams where id = p_team;            -- members, invites, challenges, notifications
end;
$$;
revoke all on function public.delete_team(uuid) from public, anon;
grant execute on function public.delete_team(uuid) to authenticated;

-- ─────────────────────────────────────────────────────────────────────────
-- 7. Rate limit for the public search endpoints (server only)
-- ─────────────────────────────────────────────────────────────────────────
create function public.public_rate_ok(p_key text, p_max integer, p_window_seconds integer) returns boolean
language sql security definer set search_path = '' as $$
  select app.rate_ok(left(coalesce(p_key, '?'), 160), least(greatest(p_max, 1), 100000), least(greatest(p_window_seconds, 1), 86400));
$$;
revoke all on function public.public_rate_ok(text, integer, integer) from public, anon, authenticated;
grant execute on function public.public_rate_ok(text, integer, integer) to service_role;

-- ─────────────────────────────────────────────────────────────────────────
-- 8. Privileges the app never uses
-- ─────────────────────────────────────────────────────────────────────────
-- Supabase grants ALL on new public tables to the API roles by default, which includes TRUNCATE
-- (not covered by Row Level Security), REFERENCES and TRIGGER. Nothing in the app needs them.
revoke truncate, references, trigger on all tables in schema public from anon, authenticated;
