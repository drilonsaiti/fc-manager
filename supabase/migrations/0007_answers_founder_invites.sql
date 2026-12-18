-- FC Manager — 0007: players see their current answer, the club founder is protected,
-- and an invite code is not used up by someone who is already in the club.
-- Run once in the Supabase SQL editor after 0006.

-- ─────────────────────────────────────────────────────────────────────────
-- 1. Personal links show the answer the player already gave
-- ─────────────────────────────────────────────────────────────────────────
-- Only for a valid personal code (the player is identified by a secret). The shared link never
-- reveals anyone's answer, because anyone in the group chat can open it and pick any name.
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
           'closed', (not m.responses_open) or m.status <> 'scheduled',
           'me', app.me_json(m.team_id, p_code),
           'myStatus', (
             select r.status from public.match_responses r
             join public.players p on p.id = r.player_id
             where r.match_id = m.id and p_code is not null and p.team_id = m.team_id
               and p.active and p.access_code = p_code),
           'roster', app.roster_json(m.team_id, t.strict_links))
    into v
  from public.matches m join public.teams t on t.id = m.team_id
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
           'closed', (not tr.responses_open) or tr.starts_at < now() - interval '1 day',
           'me', app.me_json(tr.team_id, p_code),
           'myStatus', (
             select r.status from public.training_responses r
             join public.players p on p.id = r.player_id
             where r.training_id = tr.id and p_code is not null and p.team_id = tr.team_id
               and p.active and p.access_code = p_code),
           'roster', app.roster_json(tr.team_id, t.strict_links))
    into v
  from public.trainings tr join public.teams t on t.id = tr.team_id
  where tr.share_token = p_token;
  return v;
end;
$$;
revoke all on function public.public_get_event(text, text) from public, anon, authenticated;
grant execute on function public.public_get_event(text, text) to service_role;

-- ─────────────────────────────────────────────────────────────────────────
-- 2. The founder (teams.created_by) cannot be demoted or removed by another owner
-- ─────────────────────────────────────────────────────────────────────────
-- 0003 lets an owner invite more owners. Without this, a second owner could remove the person
-- who created the club and take it over. Owners still manage everyone else.
create function app.is_founder(p_team uuid, p_user uuid) returns boolean
language sql stable security definer set search_path = '' as $$
  select exists (select 1 from public.teams t where t.id = p_team and t.created_by = p_user);
$$;
revoke all on function app.is_founder(uuid, uuid) from public, anon;
grant execute on function app.is_founder(uuid, uuid) to authenticated, service_role;

drop policy members_update on public.team_members;
create policy members_update on public.team_members for update to authenticated
  using (app.is_owner(team_id) and user_id <> (select auth.uid()) and not app.is_founder(team_id, user_id))
  with check (app.is_owner(team_id) and role in ('owner', 'coach', 'staff'));

drop policy members_delete on public.team_members;
create policy members_delete on public.team_members for delete to authenticated
  using (app.is_owner(team_id) and user_id <> (select auth.uid()) and not app.is_founder(team_id, user_id));

-- ─────────────────────────────────────────────────────────────────────────
-- 3. join_team: someone already in the club does not use up the code
-- ─────────────────────────────────────────────────────────────────────────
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
  if not found then raise exception 'invalid or expired code' using errcode = 'P0002'; end if;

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
revoke all on function public.join_team(text, text) from public, anon;
grant execute on function public.join_team(text, text) to authenticated;
