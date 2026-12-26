-- 0010: a page for every player, absences, calendars, training series, reminders, leaving a club.
--
-- Run once, after 0009 and BEFORE deploying the new code (the code that is live now keeps working).
-- Only adds: new tables, new columns with a default, new functions. No existing row changes its
-- meaning. Existing functions that are replaced: declining a challenge now offers the date to other
-- clubs again (respond, request, cancel), and new personal codes also renew the calendar address.

-- ─────────────────────────────────────────────────────────────────────────
-- 1. Absences: "I am away from … to …" answers every match and training in that time
-- ─────────────────────────────────────────────────────────────────────────

create table public.player_absences (
  id          uuid primary key default gen_random_uuid(),
  team_id     uuid not null,
  player_id   uuid not null,
  -- Moments, not days: midnight is worked out on the phone that enters the dates.
  starts_at   timestamptz not null,
  ends_at     timestamptz not null,
  note        text not null default '' check (char_length(note) <= 80),
  created_at  timestamptz not null default now(),
  check (ends_at > starts_at and ends_at <= starts_at + interval '370 days'),
  foreign key (player_id, team_id) references public.players (id, team_id) on delete cascade
);
create index player_absences_player_idx on public.player_absences (player_id, ends_at);
create index player_absences_team_idx on public.player_absences (team_id, ends_at);

alter table public.player_absences enable row level security;
revoke all on public.player_absences from anon, authenticated;
grant select, delete on public.player_absences to authenticated;
grant insert (team_id, player_id, starts_at, ends_at, note) on public.player_absences to authenticated;
create policy player_absences_select on public.player_absences for select to authenticated using (team_id = any (array(select app.my_teams())));
create policy player_absences_insert on public.player_absences for insert to authenticated with check (app.can_manage(team_id));
create policy player_absences_delete on public.player_absences for delete to authenticated using (app.can_manage(team_id));

-- An answer that came from an absence remembers which one. Any later answer by a person clears it.
alter table public.match_responses    add column absence_id uuid references public.player_absences (id) on delete set null;
alter table public.training_responses add column absence_id uuid references public.player_absences (id) on delete set null;
create index match_responses_absence_idx    on public.match_responses (absence_id)    where absence_id is not null;
create index training_responses_absence_idx on public.training_responses (absence_id) where absence_id is not null;

create function app.answer_by_person() returns trigger
language plpgsql set search_path = '' as $$
begin
  if new.absence_id is not distinct from old.absence_id then new.absence_id := null; end if;
  return new;
end;
$$;
create trigger match_responses_by_person before update of status on public.match_responses
  for each row execute function app.answer_by_person();
create trigger training_responses_by_person before update of status on public.training_responses
  for each row execute function app.answer_by_person();

-- Says "no" for one absence. p_keep: leave answers that are already there alone.
create function app.answer_absence(p_absence uuid, p_keep boolean) returns void
language plpgsql security definer set search_path = '' as $$
declare a public.player_absences%rowtype;
begin
  select * into a from public.player_absences where id = p_absence;
  if not found then return; end if;
  insert into public.match_responses as r (match_id, player_id, team_id, status, absence_id)
    select m.id, a.player_id, a.team_id, 'no', a.id from public.matches m
    where m.team_id = a.team_id and m.status = 'scheduled' and m.kickoff > now()
      and m.kickoff >= a.starts_at and m.kickoff < a.ends_at
  on conflict (match_id, player_id) do update set status = 'no', absence_id = excluded.absence_id
    where not p_keep and r.absence_id is distinct from excluded.absence_id;
  insert into public.training_responses as r (training_id, player_id, team_id, status, absence_id)
    select t.id, a.player_id, a.team_id, 'no', a.id from public.trainings t
    where t.team_id = a.team_id and t.starts_at > now()
      and t.starts_at >= a.starts_at and t.starts_at < a.ends_at
  on conflict (training_id, player_id) do update set status = 'no', absence_id = excluded.absence_id
    where not p_keep and r.absence_id is distinct from excluded.absence_id;
end;
$$;

create function app.absence_changed() returns trigger
language plpgsql security definer set search_path = '' as $$
declare v_other uuid;
begin
  if tg_op = 'INSERT' then
    if (select count(*) from public.player_absences where player_id = new.player_id) > 100 then
      raise exception 'row limit reached' using errcode = '54000';
    end if;
    perform app.answer_absence(new.id, false);
    return null;
  end if;
  if tg_when = 'BEFORE' then
    -- Back to "no answer" for everything that is still to come; the past stays as it was.
    delete from public.match_responses r using public.matches m
      where r.absence_id = old.id and r.team_id = old.team_id and m.id = r.match_id and m.status = 'scheduled' and m.kickoff > now();
    delete from public.training_responses r using public.trainings t
      where r.absence_id = old.id and r.team_id = old.team_id and t.id = r.training_id and t.starts_at > now();
    return old;
  end if;
  -- Another absence may cover the same days.
  for v_other in select id from public.player_absences
      where player_id = old.player_id and starts_at < old.ends_at and ends_at > old.starts_at loop
    perform app.answer_absence(v_other, true);
  end loop;
  return null;
end;
$$;
create trigger player_absences_added after insert on public.player_absences for each row execute function app.absence_changed();
create trigger player_absences_going before delete on public.player_absences for each row execute function app.absence_changed();
create trigger player_absences_gone after delete on public.player_absences for each row execute function app.absence_changed();

-- A new or moved match or training is checked against the absences that are already known.
create function app.event_meets_absences() returns trigger
language plpgsql security definer set search_path = '' as $$
begin
  if tg_table_name = 'matches' then
    if tg_op = 'UPDATE' then
      delete from public.match_responses r using public.player_absences a
        where r.match_id = new.id and a.id = r.absence_id and not (new.kickoff >= a.starts_at and new.kickoff < a.ends_at);
    end if;
    if new.status = 'scheduled' and new.kickoff > now() then
      insert into public.match_responses as r (match_id, player_id, team_id, status, absence_id)
        select distinct on (a.player_id) new.id, a.player_id, new.team_id, 'no', a.id
        from public.player_absences a join public.players p on p.id = a.player_id and p.active
        where a.team_id = new.team_id and new.kickoff >= a.starts_at and new.kickoff < a.ends_at
        order by a.player_id, a.created_at
      on conflict (match_id, player_id) do update set status = 'no', absence_id = excluded.absence_id
        where r.absence_id is null;
    end if;
  else
    if tg_op = 'UPDATE' then
      delete from public.training_responses r using public.player_absences a
        where r.training_id = new.id and a.id = r.absence_id and not (new.starts_at >= a.starts_at and new.starts_at < a.ends_at);
    end if;
    if new.starts_at > now() then
      insert into public.training_responses as r (training_id, player_id, team_id, status, absence_id)
        select distinct on (a.player_id) new.id, a.player_id, new.team_id, 'no', a.id
        from public.player_absences a join public.players p on p.id = a.player_id and p.active
        where a.team_id = new.team_id and new.starts_at >= a.starts_at and new.starts_at < a.ends_at
        order by a.player_id, a.created_at
      on conflict (training_id, player_id) do update set status = 'no', absence_id = excluded.absence_id
        where r.absence_id is null;
    end if;
  end if;
  return null;
end;
$$;
create trigger matches_meet_absences after insert on public.matches for each row execute function app.event_meets_absences();
create trigger matches_moved_absences after update of kickoff on public.matches
  for each row when (new.kickoff is distinct from old.kickoff) execute function app.event_meets_absences();
create trigger trainings_meet_absences after insert on public.trainings for each row execute function app.event_meets_absences();
create trigger trainings_moved_absences after update of starts_at on public.trainings
  for each row when (new.starts_at is distinct from old.starts_at) execute function app.event_meets_absences();

-- ─────────────────────────────────────────────────────────────────────────
-- 2. Calendars, "has this player opened the page", country code, training series
-- ─────────────────────────────────────────────────────────────────────────

-- A calendar app asks for its address again and again and can only send the address, so it gets a
-- token of its own that can read dates and nothing else (never the code that answers for a player).
alter table public.players add column calendar_token text not null default replace(gen_random_uuid()::text, '-', '');
alter table public.teams   add column calendar_token text not null default replace(gen_random_uuid()::text, '-', '');
create unique index players_calendar_token_key on public.players (calendar_token);
create unique index teams_calendar_token_key   on public.teams (calendar_token);
alter table public.players add column home_seen_at timestamptz;

-- "389": put in front of phone numbers written as 070 123 456, which WhatsApp does not understand.
alter table public.teams add column phone_prefix text not null default '' check (phone_prefix ~ '^[0-9]{0,4}$');
grant update (phone_prefix) on public.teams to authenticated;

-- Trainings created together ("every Tuesday and Thursday") share a series.
alter table public.trainings add column series_id uuid;
create index trainings_series_idx on public.trainings (series_id, starts_at) where series_id is not null;
grant insert (series_id) on public.trainings to authenticated;

-- One change for many trainings at once. Runs with the caller's own rights (row level security applies).
create function public.update_trainings(p_ids uuid[], p_starts timestamptz[], p_location text, p_kind text, p_notes text) returns integer
language plpgsql security invoker set search_path = '' as $$
declare v_count integer;
begin
  if cardinality(p_ids) is distinct from cardinality(p_starts) or cardinality(p_ids) > 200 then
    raise exception 'invalid list' using errcode = '22023';
  end if;
  update public.trainings t set starts_at = v.starts_at, location = p_location, kind = p_kind, notes = p_notes
    from unnest(p_ids, p_starts) as v (id, starts_at) where t.id = v.id;
  get diagnostics v_count = row_count;
  return v_count;
end;
$$;
revoke all on function public.update_trainings(uuid[], timestamptz[], text, text, text) from public, anon;
grant execute on function public.update_trainings(uuid[], timestamptz[], text, text, text) to authenticated;

create function public.reset_calendar(p_team uuid) returns void
language plpgsql security definer set search_path = '' as $$
begin
  if not app.can_manage(p_team) then raise exception 'not allowed' using errcode = '42501'; end if;
  update public.teams set calendar_token = replace(gen_random_uuid()::text, '-', '') where id = p_team;
end;
$$;
revoke all on function public.reset_calendar(uuid) from public, anon;
grant execute on function public.reset_calendar(uuid) to authenticated;

-- ─────────────────────────────────────────────────────────────────────────
-- 3. Reminders on the phone (web push). Nothing here does anything until somebody switches them on.
-- ─────────────────────────────────────────────────────────────────────────

create table app.push_subscriptions (
  id          uuid primary key default gen_random_uuid(),
  team_id     uuid not null references public.teams (id) on delete cascade,
  player_id   uuid references public.players (id) on delete cascade,
  user_id     uuid references auth.users (id) on delete cascade,
  endpoint    text not null check (endpoint ~ '^https://' and char_length(endpoint) <= 1000),
  p256dh      text not null check (char_length(p256dh) between 80 and 100),
  auth        text not null check (char_length(auth) between 16 and 40),
  lang        text not null default 'en' check (lang in ('en', 'sq', 'mk', 'de', 'it', 'tr')),
  time_zone   text not null default 'Europe/Skopje',
  created_at  timestamptz not null default now(),
  check ((player_id is null) <> (user_id is null))
);
-- One per person on each device: a coach who also plays gets both kinds, and so do two brothers with one phone.
create unique index push_subscriptions_device_idx on app.push_subscriptions (endpoint, team_id, (coalesce(player_id, user_id)));
create index push_subscriptions_player_idx on app.push_subscriptions (player_id) where player_id is not null;
create index push_subscriptions_user_idx on app.push_subscriptions (user_id) where user_id is not null;
create index push_subscriptions_team_idx on app.push_subscriptions (team_id);

-- What has to be said to whom. The unique key is what makes every message arrive once.
create table app.push_queue (
  id          uuid primary key default gen_random_uuid(),
  team_id     uuid not null references public.teams (id) on delete cascade,
  recipient   uuid not null,              -- a player or a coach
  event_id    uuid not null,
  kind        text not null check (kind in ('new', 'ask', 'soon', 'moved', 'cancelled', 'dropout')),
  dedupe      text not null default '',
  payload     jsonb not null,
  not_after   timestamptz not null,
  created_at  timestamptz not null default now(),
  sent_at     timestamptz,
  unique (recipient, event_id, kind, dedupe)
);
create index push_queue_open_idx on app.push_queue (created_at) where sent_at is null;
create index push_queue_team_idx on app.push_queue (team_id);

alter table app.push_subscriptions enable row level security;
alter table app.push_queue enable row level security;
revoke all on app.push_subscriptions, app.push_queue from public, anon, authenticated;

create function app.match_json(m public.matches) returns jsonb
language sql stable set search_path = '' as $$
  select jsonb_build_object('event', 'match', 'id', m.id, 'opponent', m.opponent, 'startsAt', m.kickoff, 'place', m.venue);
$$;
create function app.training_json(t public.trainings) returns jsonb
language sql stable set search_path = '' as $$
  select jsonb_build_object('event', 'training', 'id', t.id, 'kind', t.kind, 'startsAt', t.starts_at, 'place', t.location);
$$;

-- Moved or cancelled within the next week: tell the players, except those who had said no.
create function app.queue_change(p_team uuid, p_event uuid, p_kind text, p_starts timestamptz, p_was timestamptz, p_payload jsonb) returns void
language plpgsql security definer set search_path = '' as $$
begin
  if p_starts <= now() or least(p_starts, p_was) > now() + interval '7 days' then return; end if;
  insert into app.push_queue (team_id, recipient, event_id, kind, dedupe, payload, not_after)
    select p_team, p.id, p_event, p_kind, extract(epoch from p_starts)::bigint::text, p_payload, p_starts
    from public.players p
    where p.team_id = p_team and p.active
      and exists (select 1 from app.push_subscriptions s where s.player_id = p.id)
      and not exists (select 1 from public.match_responses r where r.match_id = p_event and r.player_id = p.id and r.status = 'no')
      and not exists (select 1 from public.training_responses r where r.training_id = p_event and r.player_id = p.id and r.status = 'no')
  on conflict do nothing;
end;
$$;

create function app.match_change() returns trigger
language plpgsql security definer set search_path = '' as $$
begin
  if tg_op = 'DELETE' then
    if old.status = 'scheduled' then
      perform app.queue_change(old.team_id, old.id, 'cancelled', old.kickoff, old.kickoff, app.match_json(old));
    end if;
    return old;
  end if;
  if new.status = 'cancelled' and old.status = 'scheduled' then
    perform app.queue_change(new.team_id, new.id, 'cancelled', new.kickoff, old.kickoff, app.match_json(new));
  elsif new.status = 'scheduled' and new.kickoff is distinct from old.kickoff then
    perform app.queue_change(new.team_id, new.id, 'moved', new.kickoff, old.kickoff, app.match_json(new));
  end if;
  return null;
end;
$$;
create function app.training_change() returns trigger
language plpgsql security definer set search_path = '' as $$
begin
  if tg_op = 'DELETE' then
    perform app.queue_change(old.team_id, old.id, 'cancelled', old.starts_at, old.starts_at, app.training_json(old));
    return old;
  end if;
  perform app.queue_change(new.team_id, new.id, 'moved', new.starts_at, old.starts_at, app.training_json(new));
  return null;
end;
$$;
-- Before a delete, because the answers (who had said no) disappear together with the event.
create trigger matches_push_deleted before delete on public.matches for each row execute function app.match_change();
create trigger matches_push_changed after update of kickoff, status on public.matches for each row execute function app.match_change();
create trigger trainings_push_deleted before delete on public.trainings for each row execute function app.training_change();
create trigger trainings_push_changed after update of starts_at on public.trainings
  for each row when (new.starts_at is distinct from old.starts_at) execute function app.training_change();

-- A player who had said yes drops out in the last two days: tell the coaches who asked for reminders.
create function app.queue_dropout() returns trigger
language plpgsql security definer set search_path = '' as $$
begin
  -- A signed-in person is a coach who changed the answer; they know already.
  if old.status <> 'yes' or new.status = 'yes' or auth.uid() is not null then return null; end if;
  insert into app.push_queue (team_id, recipient, event_id, kind, dedupe, payload, not_after)
    select new.team_id, s.user_id, m.id, 'dropout', new.player_id::text || new.status,
      app.match_json(m) || jsonb_build_object('player', p.name, 'answer', new.status), m.kickoff
    from public.matches m
    join public.players p on p.id = new.player_id
    join (select distinct user_id, team_id from app.push_subscriptions where user_id is not null) s on s.team_id = m.team_id
    where m.id = new.match_id and m.status = 'scheduled' and m.kickoff > now() and m.kickoff <= now() + interval '48 hours'
  on conflict do nothing;
  return null;
end;
$$;
create trigger match_responses_dropout after update of status on public.match_responses
  for each row when (new.status is distinct from old.status) execute function app.queue_dropout();

-- push_due looks at the next days only.
create index matches_soon_idx on public.matches (kickoff) where status = 'scheduled';
create index trainings_starts_idx on public.trainings (starts_at);

-- Works out who has to hear what right now, marks it as sent and hands it to the server, which
-- delivers it. Safe to call as often as you like, also twice at the same time.
create function public.push_due(p_limit integer default 200) returns jsonb
language plpgsql security definer set search_path = '' as $$
declare v jsonb;
begin
  if not exists (select 1 from app.push_subscriptions) then return '[]'::jsonb; end if;

  -- A new match, for people who had reminders on before it was added.
  insert into app.push_queue (team_id, recipient, event_id, kind, payload, not_after)
    select m.team_id, s.player_id, m.id, 'new', app.match_json(m), m.created_at + interval '24 hours'
    from public.matches m
    join (select player_id, team_id, min(created_at) as since from app.push_subscriptions where player_id is not null group by 1, 2) s
      on s.team_id = m.team_id and s.since < m.created_at
    where m.status = 'scheduled' and m.responses_open and m.created_at > now() - interval '24 hours' and m.kickoff > now() + interval '48 hours'
      and not exists (select 1 from public.match_responses r where r.match_id = m.id and r.player_id = s.player_id)
  on conflict do nothing;

  -- No answer yet: two days before a match, one day before a training.
  insert into app.push_queue (team_id, recipient, event_id, kind, payload, not_after)
    select m.team_id, s.player_id, m.id, 'ask', app.match_json(m), m.kickoff - interval '1 hour'
    from public.matches m
    join (select distinct player_id, team_id from app.push_subscriptions where player_id is not null) s on s.team_id = m.team_id
    where m.status = 'scheduled' and m.responses_open and m.kickoff between now() + interval '2 hours' and now() + interval '48 hours'
      and not exists (select 1 from public.match_responses r where r.match_id = m.id and r.player_id = s.player_id)
    union all
    select t.team_id, s.player_id, t.id, 'ask', app.training_json(t), t.starts_at - interval '1 hour'
    from public.trainings t
    join (select distinct player_id, team_id from app.push_subscriptions where player_id is not null) s on s.team_id = t.team_id
    where t.responses_open and t.starts_at between now() + interval '2 hours' and now() + interval '24 hours'
      and not exists (select 1 from public.training_responses r where r.training_id = t.id and r.player_id = s.player_id and r.status is not null)
  on conflict do nothing;

  -- On the day: time and place, for everybody who said yes to a match.
  insert into app.push_queue (team_id, recipient, event_id, kind, payload, not_after)
    select m.team_id, r.player_id, m.id, 'soon', app.match_json(m), m.kickoff
    from public.matches m
    join public.match_responses r on r.match_id = m.id and r.status = 'yes'
    where m.status = 'scheduled' and m.kickoff between now() + interval '30 minutes' and now() + interval '4 hours'
      and exists (select 1 from app.push_subscriptions s where s.player_id = r.player_id)
  on conflict do nothing;

  with due as (
    select q.id from app.push_queue q
    where q.sent_at is null and q.not_after > now()
      -- "new" and "ask" wait until morning; news about today does not.
      and (q.kind not in ('new', 'ask') or exists (
        select 1 from app.push_subscriptions s
        where (s.player_id = q.recipient or s.user_id = q.recipient) and s.team_id = q.team_id
          and extract(hour from now() at time zone s.time_zone) between 8 and 21))
    order by q.created_at
    limit least(greatest(p_limit, 1), 500)
    for update skip locked
  ), sent as (
    update app.push_queue q set sent_at = now() from due where q.id = due.id returning q.*
  )
  select coalesce(jsonb_agg(jsonb_build_object(
      'endpoint', s.endpoint, 'p256dh', s.p256dh, 'auth', s.auth, 'lang', s.lang, 'timeZone', s.time_zone,
      'kind', x.kind, 'coach', s.user_id is not null, 'team', t.name, 'payload', x.payload)), '[]'::jsonb)
    into v
  from sent x
  join app.push_subscriptions s on (s.player_id = x.recipient or s.user_id = x.recipient) and s.team_id = x.team_id
  join public.teams t on t.id = x.team_id
  left join public.players p on p.id = s.player_id
  where (s.player_id is null or p.active)
    -- Answered in the meantime (waiting for the morning, for example): nothing to ask any more.
    and not (x.kind in ('new', 'ask') and (
      exists (select 1 from public.match_responses r where r.match_id = x.event_id and r.player_id = x.recipient)
      or exists (select 1 from public.training_responses r where r.training_id = x.event_id and r.player_id = x.recipient and r.status is not null)));

  delete from app.push_queue where created_at < now() - interval '60 days';
  return v;
end;
$$;

create function app.valid_time_zone(p text) returns text
language sql stable set search_path = '' as $$
  select coalesce((select name from pg_catalog.pg_timezone_names where name = p limit 1), 'Europe/Skopje');
$$;

create function app.save_subscription(p_team uuid, p_player uuid, p_user uuid, p_endpoint text, p_p256dh text, p_auth text, p_lang text, p_zone text) returns void
language plpgsql security definer set search_path = '' as $$
begin
  insert into app.push_subscriptions (team_id, player_id, user_id, endpoint, p256dh, auth, lang, time_zone)
    values (p_team, p_player, p_user, p_endpoint, p_p256dh, p_auth,
      case when p_lang in ('en', 'sq', 'mk', 'de', 'it', 'tr') then p_lang else 'en' end, app.valid_time_zone(p_zone))
  on conflict (endpoint, team_id, (coalesce(player_id, user_id))) do update set
    p256dh = excluded.p256dh, auth = excluded.auth, lang = excluded.lang, time_zone = excluded.time_zone;
  -- Old phones: keep the five newest per person.
  delete from app.push_subscriptions where id in (
    select id from app.push_subscriptions
    where team_id = p_team and (player_id = p_player or user_id = p_user) order by created_at desc offset 5);
end;
$$;

create function public.coach_push_subscribe(p_actor uuid, p_team uuid, p_endpoint text, p_p256dh text, p_auth text, p_lang text, p_zone text) returns boolean
language plpgsql security definer set search_path = '' as $$
begin
  if not app.can_manage_as(p_team, p_actor) then raise exception 'not allowed' using errcode = '42501'; end if;
  perform app.save_subscription(p_team, null, p_actor, p_endpoint, p_p256dh, p_auth, p_lang, p_zone);
  return true;
end;
$$;

-- Switched off on the phone (one address), or the phone is gone (many, reported by the push service).
create function public.push_forget(p_endpoints text[]) returns integer
language plpgsql security definer set search_path = '' as $$
declare v integer;
begin
  delete from app.push_subscriptions where endpoint = any (p_endpoints);
  get diagnostics v = row_count;
  return v;
end;
$$;

-- ─────────────────────────────────────────────────────────────────────────
-- 4. The player's own page and the calendars (called ONLY by our server with the service key)
-- ─────────────────────────────────────────────────────────────────────────

create function app.player_by_code(p_code text) returns public.players
language sql stable security definer set search_path = '' as $$
  select p.* from public.players p where p.access_code = p_code and p.active;
$$;

create function public.public_player_home(p_code text, p_client text) returns jsonb
language plpgsql security definer set search_path = '' as $$
declare p public.players%rowtype; v_season uuid; v jsonb;
begin
  if not app.rate_ok('home:' || coalesce(p_client, '?'), 240, 60) then return jsonb_build_object('error', 'rate_limited'); end if;
  select * into p from app.player_by_code(p_code);
  if p.id is null then return jsonb_build_object('error', 'not_found'); end if;
  update public.players set home_seen_at = now() where id = p.id and (home_seen_at is null or home_seen_at < now() - interval '1 hour');
  select id into v_season from public.seasons where team_id = p.team_id and is_active limit 1;

  select jsonb_build_object(
    'team', jsonb_build_object('id', t.id, 'name', t.name),
    'me', jsonb_build_object('id', p.id, 'name', p.name, 'number', p.shirt_number),
    'calendarToken', p.calendar_token,
    'events', coalesce((select jsonb_agg(to_jsonb(e) order by e."startsAt") from (
        (select 'match' as event, m.share_token as token, m.opponent, null::text as kind, m.is_home as "isHome", m.kickoff as "startsAt", m.venue as place,
            m.status = 'cancelled' as cancelled, not m.responses_open or m.status <> 'scheduled' as closed, r.status as answer, r.absence_id is not null as away
          from public.matches m left join public.match_responses r on r.match_id = m.id and r.player_id = p.id
          where m.team_id = p.team_id and m.status in ('scheduled', 'live', 'cancelled') and m.kickoff > now() - interval '3 hours' and m.kickoff < now() + interval '200 days'
          order by m.kickoff limit 40)
        union all
        (select 'training', tr.share_token, null, tr.kind, null, tr.starts_at, tr.location, false, not tr.responses_open, r.status, r.absence_id is not null
          from public.trainings tr left join public.training_responses r on r.training_id = tr.id and r.player_id = p.id
          where tr.team_id = p.team_id and tr.starts_at > now() - interval '3 hours' and tr.starts_at < now() + interval '200 days'
          order by tr.starts_at limit 60)
      ) e), '[]'::jsonb),
    'results', coalesce((select jsonb_agg(to_jsonb(f) order by f."startsAt" desc) from (
        select m.opponent, m.is_home as "isHome", m.kickoff as "startsAt", m.our_score as "ourScore", m.their_score as "theirScore",
            s.minutes, coalesce(s.goals, 0) as goals, coalesce(s.assists, 0) as assists
          from public.matches m left join public.player_match_stats s on s.match_id = m.id and s.player_id = p.id
          where m.team_id = p.team_id and m.season_id = v_season and m.status = 'final'
          order by m.kickoff desc limit 5) f), '[]'::jsonb),
    'stats', (select jsonb_build_object('appearances', count(*), 'minutes', coalesce(sum(s.minutes), 0), 'goals', coalesce(sum(s.goals), 0), 'assists', coalesce(sum(s.assists), 0))
        from public.player_match_stats s join public.matches m on m.id = s.match_id
        where s.player_id = p.id and m.season_id = v_season and m.status = 'final'),
    'training', (select jsonb_build_object('held', count(*), 'attended', count(*) filter (where r.attended))
        from public.trainings tr left join public.training_responses r on r.training_id = tr.id and r.player_id = p.id
        where tr.team_id = p.team_id and tr.season_id = v_season and tr.starts_at < now()),
    'absences', coalesce((select jsonb_agg(jsonb_build_object('id', a.id, 'startsAt', a.starts_at, 'endsAt', a.ends_at, 'note', a.note) order by a.starts_at)
        from public.player_absences a where a.player_id = p.id and a.ends_at > now()), '[]'::jsonb))
    into v
  from public.teams t where t.id = p.team_id;
  return v;
end;
$$;

create function public.public_add_absence(p_code text, p_from timestamptz, p_to timestamptz, p_note text, p_client text) returns jsonb
language plpgsql security definer set search_path = '' as $$
declare p public.players%rowtype;
begin
  if not app.rate_ok('absence:' || coalesce(p_client, '?'), 20, 60) then return jsonb_build_object('error', 'rate_limited'); end if;
  select * into p from app.player_by_code(p_code);
  if p.id is null then return jsonb_build_object('error', 'not_found'); end if;
  if p_from is null or p_to is null or p_to <= p_from or p_to > p_from + interval '370 days' or p_to <= now()
     or char_length(coalesce(p_note, '')) > 80
     or (select count(*) from public.player_absences where player_id = p.id and ends_at > now()) >= 20 then
    return jsonb_build_object('error', 'invalid');
  end if;
  insert into public.player_absences (team_id, player_id, starts_at, ends_at, note)
    values (p.team_id, p.id, p_from, p_to, btrim(coalesce(p_note, '')));
  return jsonb_build_object('ok', true);
end;
$$;

create function public.public_remove_absence(p_code text, p_absence uuid, p_client text) returns jsonb
language plpgsql security definer set search_path = '' as $$
declare p public.players%rowtype;
begin
  if not app.rate_ok('absence:' || coalesce(p_client, '?'), 20, 60) then return jsonb_build_object('error', 'rate_limited'); end if;
  select * into p from app.player_by_code(p_code);
  if p.id is null then return jsonb_build_object('error', 'not_found'); end if;
  delete from public.player_absences where id = p_absence and player_id = p.id;
  return jsonb_build_object('ok', true);
end;
$$;

create function public.public_push_subscribe(p_code text, p_endpoint text, p_p256dh text, p_auth text, p_lang text, p_zone text, p_client text) returns jsonb
language plpgsql security definer set search_path = '' as $$
declare p public.players%rowtype;
begin
  if not app.rate_ok('push:' || coalesce(p_client, '?'), 20, 60) then return jsonb_build_object('error', 'rate_limited'); end if;
  select * into p from app.player_by_code(p_code);
  if p.id is null then return jsonb_build_object('error', 'not_found'); end if;
  perform app.save_subscription(p.team_id, p.id, null, p_endpoint, p_p256dh, p_auth, p_lang, p_zone);
  return jsonb_build_object('ok', true);
end;
$$;

-- One team, or one player (then without the matches they said no to). Dates and places only.
create function public.public_calendar(p_token text, p_client text) returns jsonb
language plpgsql security definer set search_path = '' as $$
declare v_team uuid; v_player uuid; v_name text;
begin
  if not app.rate_ok('cal:' || coalesce(p_client, '?'), 120, 60) then return jsonb_build_object('error', 'rate_limited'); end if;
  select id into v_team from public.teams where calendar_token = p_token;
  if v_team is null then
    select id, team_id into v_player, v_team from public.players where calendar_token = p_token and active;
  end if;
  if v_team is null then return null; end if;
  select name into v_name from public.teams where id = v_team;
  return jsonb_build_object('team', v_name, 'events', coalesce((select jsonb_agg(to_jsonb(e) order by e."startsAt") from (
      (select 'match' as event, m.id, m.opponent, null::text as kind, m.is_home as "isHome", m.kickoff as "startsAt", m.duration_minutes + 15 as minutes, m.venue as place,
          m.status = 'cancelled' as cancelled, m.our_score as "ourScore", m.their_score as "theirScore"
        from public.matches m
        where m.team_id = v_team and m.kickoff between now() - interval '90 days' and now() + interval '400 days'
          and (v_player is null or not exists (select 1 from public.match_responses r where r.match_id = m.id and r.player_id = v_player and r.status = 'no'))
        order by m.kickoff limit 300)
      union all
      (select 'training', t.id, null, t.kind, null, t.starts_at, 90, t.location, false, null, null
        from public.trainings t
        where t.team_id = v_team and t.starts_at between now() - interval '30 days' and now() + interval '400 days'
          and (v_player is null or not exists (select 1 from public.training_responses r where r.training_id = t.id and r.player_id = v_player and r.status = 'no'))
        order by t.starts_at limit 300)
    ) e), '[]'::jsonb));
end;
$$;

revoke all on function public.push_due(integer), public.push_forget(text[]), public.coach_push_subscribe(uuid, uuid, text, text, text, text, text),
  public.public_player_home(text, text), public.public_add_absence(text, timestamptz, timestamptz, text, text), public.public_remove_absence(text, uuid, text),
  public.public_push_subscribe(text, text, text, text, text, text, text), public.public_calendar(text, text) from public, anon, authenticated;
grant execute on function public.push_due(integer), public.push_forget(text[]), public.coach_push_subscribe(uuid, uuid, text, text, text, text, text),
  public.public_player_home(text, text), public.public_add_absence(text, timestamptz, timestamptz, text, text), public.public_remove_absence(text, uuid, text),
  public.public_push_subscribe(text, text, text, text, text, text, text), public.public_calendar(text, text) to service_role;
revoke all on function app.answer_by_person(), app.answer_absence(uuid, boolean), app.absence_changed(), app.event_meets_absences(),
  app.match_json(public.matches), app.training_json(public.trainings), app.queue_change(uuid, uuid, text, timestamptz, timestamptz, jsonb),
  app.match_change(), app.training_change(), app.queue_dropout(), app.valid_time_zone(text), app.player_by_code(text),
  app.save_subscription(uuid, uuid, uuid, text, text, text, text, text) from public, anon, authenticated;

-- The same function as in 0009 with one change. A player's own page has all matches and trainings on
-- it, and a whole squad on the clubhouse Wi-Fi looks like one device, so answers with a personal code
-- get a higher limit of their own. Without a code it stays at 60 a minute.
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

  if not app.rate_ok(case when p_code is null then 'cli:' else 'cli-own:' end || coalesce(p_client, '?'), case when p_code is null then 60 else 300 end, 60) then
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

-- New private links: the calendar address and the reminders of the old link stop as well.
create or replace function public.reset_player_codes(p_team uuid, p_player uuid default null) returns integer
language plpgsql security definer set search_path = '' as $$
declare v_count integer;
begin
  if not app.can_manage(p_team) then raise exception 'not allowed' using errcode = '42501'; end if;
  update public.players set access_code = substr(replace(gen_random_uuid()::text, '-', ''), 1, 20),
      calendar_token = replace(gen_random_uuid()::text, '-', ''), home_seen_at = null
    where team_id = p_team and (p_player is null or id = p_player);
  get diagnostics v_count = row_count;
  delete from app.push_subscriptions where team_id = p_team and player_id is not null and (p_player is null or player_id = p_player);
  return v_count;
end;
$$;

-- ─────────────────────────────────────────────────────────────────────────
-- 5. Leaving a club, deleting an account
-- ─────────────────────────────────────────────────────────────────────────

-- Takes one person out of a club. A club always keeps an owner; the founder's place goes to the
-- owner who has been there longest.
create function app.take_leave(p_team uuid, p_user uuid) returns void
language plpgsql security definer set search_path = '' as $$
declare v_role text; v_heir uuid; v_founder uuid;
begin
  select created_by into v_founder from public.teams where id = p_team for update;
  if not found then return; end if;
  select role into v_role from public.team_members where team_id = p_team and user_id = p_user;
  select user_id into v_heir from public.team_members
    where team_id = p_team and role = 'owner' and user_id <> p_user order by created_at, user_id limit 1;
  if v_heir is null and (v_role = 'owner' or v_founder = p_user) then
    raise exception 'last owner' using errcode = '22023';
  end if;
  if v_founder = p_user then update public.teams set created_by = v_heir where id = p_team; end if;
  delete from public.team_members where team_id = p_team and user_id = p_user;
  delete from app.push_subscriptions where team_id = p_team and user_id = p_user;
end;
$$;
revoke all on function app.take_leave(uuid, uuid) from public, anon, authenticated;

create function public.leave_team(p_team uuid) returns void
language plpgsql security definer set search_path = '' as $$
begin
  if auth.uid() is null or not app.is_member(p_team) then raise exception 'not allowed' using errcode = '42501'; end if;
  perform app.take_leave(p_team, auth.uid());
end;
$$;

-- Removes the signed-in person for good. Refused while they are the only owner of a club: that club
-- has to be deleted or handed over first. All or nothing.
create function public.delete_account() returns void
language plpgsql security definer set search_path = '' as $$
declare v_uid uuid := auth.uid(); v_team uuid;
begin
  if v_uid is null then raise exception 'not signed in' using errcode = '28000'; end if;
  for v_team in
    select team_id from public.team_members where user_id = v_uid
    union select id from public.teams where created_by = v_uid
  loop
    perform app.take_leave(v_team, v_uid);
  end loop;
  delete from auth.users where id = v_uid;
end;
$$;
revoke all on function public.leave_team(uuid), public.delete_account() from public, anon;
grant execute on function public.leave_team(uuid), public.delete_account() to authenticated;

-- ─────────────────────────────────────────────────────────────────────────
-- 6. A declined challenge is open to other clubs again
-- ─────────────────────────────────────────────────────────────────────────

-- One open or accepted request per challenge; a declined one no longer stands in the way of the next.
drop index app.challenge_requests_one_active_per_challenge;
create unique index challenge_requests_one_active_per_challenge
  on app.challenge_requests (challenge_id) where status not in ('cancelled', 'declined');

create or replace function public.cancel_challenge(p_actor uuid, p_challenge uuid)
returns void
language plpgsql security definer set search_path = '' as $$
declare v_c app.challenges%rowtype; v_r app.challenge_requests%rowtype;
begin
  select * into v_c from app.challenges where id = p_challenge for update;
  if not found then raise exception 'challenge not found' using errcode = 'P0002'; end if;
  if not app.can_manage_as(v_c.team_id, p_actor) then raise exception 'not allowed' using errcode = '42501'; end if;
  if v_c.status in ('cancelled', 'declined', 'expired') then raise exception 'challenge cannot be cancelled' using errcode = '22023'; end if;
  -- At most one request per challenge is neither cancelled nor declined (unique index); that one counts.
  select * into v_r from app.challenge_requests where challenge_id = p_challenge and status not in ('cancelled', 'declined') for update;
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
    -- The date is still free: offer it to other clubs again instead of closing it for good.
    update app.challenges set status = case when expires_at > now() then 'open' else 'expired' end where id = v_c.id;
    insert into app.notifications (team_id, kind, challenge_id, challenge_team_id, request_id, payload)
      values (v_r.team_id, 'challenge_status', v_c.id, v_c.team_id, p_request, jsonb_build_object('status', 'declined'));
    return jsonb_build_object('status', 'declined');
  end if;
end;
$$;

create or replace function public.request_challenge(p_actor uuid, p_challenge uuid, p_team uuid, p_message text, p_client_hash text)
returns uuid
language plpgsql security definer set search_path = '' as $$
declare v_c app.challenges%rowtype; v_request uuid;
begin
  if not app.can_manage_as(p_team, p_actor) then raise exception 'not allowed' using errcode = '42501'; end if;
  if not app.rate_ok('challenge-request:' || left(coalesce(p_client_hash, ''), 128), 20, 3600) then
    raise exception 'too many requests' using errcode = '54000';
  end if;
  if not app.rate_ok('challenge-request-team:' || p_team::text, 10, 3600) then
    raise exception 'team request limit reached' using errcode = '54000';
  end if;
  select * into v_c from app.challenges where id = p_challenge for update;
  if not found or v_c.status <> 'open' or v_c.expires_at <= now() then
    raise exception 'challenge unavailable' using errcode = 'P0002';
  end if;
  if v_c.team_id = p_team then raise exception 'cannot request own challenge' using errcode = '22023'; end if;
  if not exists (select 1 from public.teams where id = p_team and v_c.format = any(formats)) then
    raise exception 'format is not enabled for this team' using errcode = '22023';
  end if;
  if exists (select 1 from app.team_blocks b where
      (b.team_id = v_c.team_id and b.blocked_team_id = p_team)
      or (b.team_id = p_team and b.blocked_team_id = v_c.team_id)) then
    raise exception 'team cannot request this challenge' using errcode = '42501';
  end if;
  if exists (select 1 from app.challenge_requests r where r.challenge_id = v_c.id and r.team_id = p_team and r.status = 'declined') then
    raise exception 'team cannot request this challenge again' using errcode = '42501';
  end if;
  if char_length(coalesce(p_message, '')) > 1000 then raise exception 'message too long' using errcode = '22023'; end if;
  insert into app.challenge_requests (challenge_id, challenge_team_id, team_id, message)
  values (v_c.id, v_c.team_id, p_team, coalesce(p_message, '')) returning id into v_request;
  update app.challenges set status = 'requested' where id = p_challenge;
  insert into app.notifications (team_id, kind, challenge_id, challenge_team_id, request_id, payload)
    values (v_c.team_id, 'challenge_request', v_c.id, v_c.team_id, v_request,
      jsonb_build_object('requestingTeamId', p_team));
  return v_request;
end;
$$;
