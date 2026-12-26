import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { SERVICE, SYSTEM, addMatch, addPlayer, createDb, newTeam, newUser, run, user, type Db } from "./harness";

let db: Db;
beforeAll(async () => { db = await createDb(); }, 60_000);
afterAll(async () => { await db.close(); });

/** Club A posts a challenge, club B asks to play. */
async function challengePair() {
  const a = await newUser(db), b = await newUser(db);
  const A = await newTeam(db, a, "Alpha"), B = await newTeam(db, b, "Beta");
  await run(db, user(a), "update public.teams set slug = $2, is_public = true where id = $1", [A.teamId, "alpha-" + A.teamId.slice(0, 8)]);
  const [c] = await run<{ id: string }>(db, SERVICE,
    "select public.create_challenge($1, $2, '11v11', now() + interval '3 days', null, 'Pitch', 'any', '', $3) as id", [a, A.teamId, crypto.randomUUID()]);
  const [r] = await run<{ id: string }>(db, SERVICE,
    "select public.request_challenge($1, $2, $3, 'hi', $4) as id", [b, c.id, B.teamId, crypto.randomUUID()]);
  return { a, b, A, B, challenge: c.id, request: r.id };
}

describe("privileges, with the grants a real Supabase project hands out by default", () => {
  it("signed-in users can call only the functions the app uses; visitors none", async () => {
    const rows = await run<{ f: string; anon: boolean; auth: boolean }>(db, SYSTEM, `
      select n.nspname || '.' || p.proname as f,
        has_schema_privilege('anon', n.oid, 'usage') and has_function_privilege('anon', p.oid, 'execute') as anon,
        has_schema_privilege('authenticated', n.oid, 'usage') and has_function_privilege('authenticated', p.oid, 'execute') as auth
      from pg_proc p join pg_namespace n on n.oid = p.pronamespace
      where n.nspname in ('public', 'app') and p.prorettype <> 'trigger'::regtype
      order by 1`);
    expect(rows.filter((r) => r.anon).map((r) => r.f)).toEqual([]);
    expect([...new Set(rows.filter((r) => r.auth).map((r) => r.f))]).toEqual([
      "app.can_manage", "app.is_founder", "app.is_member", "app.is_owner", "app.my_owned_teams", "app.my_teams",
      "public.create_team", "public.delete_account", "public.delete_team", "public.finish_match", "public.join_team", "public.leave_team",
      "public.reopen_match", "public.reset_calendar", "public.reset_player_codes", "public.reset_share_link", "public.save_lineup",
      "public.start_new_season", "public.update_trainings",
    ]);
  });

  it("no API role can TRUNCATE a table (Row Level Security does not cover it)", async () => {
    const rows = await run<{ t: string }>(db, SYSTEM, `
      select c.relname as t from pg_class c join pg_namespace n on n.oid = c.relnamespace
      where n.nspname in ('public', 'app') and c.relkind = 'r'
        and (has_table_privilege('anon', c.oid, 'truncate') or has_table_privilege('authenticated', c.oid, 'truncate'))`);
    expect(rows).toEqual([]);
  });

  it("visitors cannot read any table", async () => {
    const rows = await run<{ t: string }>(db, SYSTEM, `
      select c.relname as t from pg_class c join pg_namespace n on n.oid = c.relnamespace
      where n.nspname in ('public', 'app') and c.relkind in ('r', 'v')
        and has_schema_privilege('anon', n.oid, 'usage') and has_table_privilege('anon', c.oid, 'select')`);
    expect(rows).toEqual([]);
  });
});

describe("join_team attempt limit", () => {
  it("counts wrong guesses, so a code cannot be brute-forced", async () => {
    const owner = await newUser(db);
    const guesser = await newUser(db);
    const { teamId } = await newTeam(db, owner);
    const [inv] = await run<{ code: string }>(db, user(owner),
      "insert into public.team_invites (team_id, role, created_by) values ($1, 'coach', $2) returning code", [teamId, owner]);
    expect(inv.code).toHaveLength(20);
    for (let i = 0; i < 10; i++) {
      expect(await run(db, user(guesser), "select public.join_team($1, 'G') as team", ["wrong" + i])).toEqual([{ team: null }]);
    }
    // The 11th attempt in the hour is refused, even with the right code.
    await expect(run(db, user(guesser), "select public.join_team($1, 'G')", [inv.code])).rejects.toThrow(/too many attempts/);
    expect(await run(db, SYSTEM, "select 1 from public.team_members where team_id = $1 and user_id = $2", [teamId, guesser])).toEqual([]);
  });
});

describe("challenges", () => {
  it("a match created by an accepted challenge can be deleted by its club", async () => {
    const x = await challengePair();
    const [{ r }] = await run<{ r: { homeMatchId: string; awayMatchId: string } }>(db, SERVICE,
      "select public.respond_to_challenge($1, $2, true) as r", [x.a, x.request]);
    await run(db, user(x.a), "delete from public.matches where id = $1", [r.homeMatchId]);
    expect(await run(db, SYSTEM, "select home_match_id, away_match_id from app.challenge_requests where id = $1", [x.request]))
      .toEqual([{ home_match_id: null, away_match_id: r.awayMatchId }]);
    await run(db, user(x.b), "delete from public.matches where id = $1", [r.awayMatchId]);
    expect(await run(db, SYSTEM, "select 1 from public.matches where id in ($1, $2)", [r.homeMatchId, r.awayMatchId])).toEqual([]);
  });

  it("can be confirmed once only", async () => {
    const x = await challengePair();
    await run(db, SERVICE, "select public.respond_to_challenge($1, $2, true)", [x.a, x.request]);
    await run(db, SERVICE, "select public.confirm_challenge($1, $2)", [x.b, x.request]);
    await expect(run(db, SERVICE, "select public.confirm_challenge($1, $2)", [x.b, x.request])).rejects.toThrow(/not confirmable/);
    expect(await run(db, SYSTEM, "select count(*)::int as n from app.notifications where team_id = $1 and payload ->> 'status' = 'confirmed'", [x.A.teamId]))
      .toEqual([{ n: 1 }]);
  });

  it("cannot be accepted once its date has passed, and expire_challenges closes it", async () => {
    const x = await challengePair();
    await run(db, SYSTEM, "update app.challenges set created_at = now() - interval '9 days', starts_at = now() - interval '2 days', expires_at = now() - interval '2 days' where id = $1", [x.challenge]);
    await expect(run(db, SERVICE, "select public.respond_to_challenge($1, $2, true)", [x.a, x.request])).rejects.toThrow(/challenge unavailable/);
    expect(await run(db, SYSTEM, "select count(*)::int as n from public.matches where team_id in ($1, $2)", [x.A.teamId, x.B.teamId])).toEqual([{ n: 0 }]);
    await run(db, SERVICE, "select public.expire_challenges()");
    const [{ inbox }] = await run<{ inbox: { challenges: unknown[]; requests: { status: string }[] } }>(db, SERVICE,
      "select public.team_challenge_inbox($1, $2) as inbox", [x.a, x.A.teamId]);
    expect(inbox.challenges).toEqual([]);
    expect(inbox.requests.map((r) => r.status)).toEqual(["expired"]);
  });

  it("the inbox returns only the newest notifications", async () => {
    const x = await challengePair();
    await run(db, SYSTEM, `insert into app.notifications (team_id, kind, payload, created_at)
      select $1, 'challenge_status', jsonb_build_object('status', 'declined', 'n', g), now() - make_interval(mins => g)
      from generate_series(1, 80) g`, [x.A.teamId]);
    const [{ inbox }] = await run<{ inbox: { notifications: { createdAt: string }[] } }>(db, SERVICE,
      "select public.team_challenge_inbox($1, $2) as inbox", [x.a, x.A.teamId]);
    expect(inbox.notifications).toHaveLength(50);
    const times = inbox.notifications.map((n) => Date.parse(n.createdAt));
    expect(times).toEqual([...times].sort((p, q) => q - p));
  });
});

describe("match results", () => {
  it("a cancelled match cannot be given a result; only a finished match can be reopened", async () => {
    const owner = await newUser(db);
    const { teamId, seasonId } = await newTeam(db, owner);
    const cancelled = await addMatch(db, owner, teamId, seasonId);
    await run(db, user(owner), "update public.matches set status = 'cancelled' where id = $1", [cancelled.matchId]);
    await expect(run(db, user(owner), "select public.finish_match($1, 3, 0, '[]'::jsonb)", [cancelled.matchId])).rejects.toThrow(/cancelled/);
    const scheduled = await addMatch(db, owner, teamId, seasonId);
    await expect(run(db, user(owner), "select public.reopen_match($1)", [scheduled.matchId])).rejects.toThrow(/not finished/);
    expect(await run(db, SYSTEM, "select status from public.matches where id in ($1, $2) order by status", [cancelled.matchId, scheduled.matchId]))
      .toEqual([{ status: "cancelled" }, { status: "scheduled" }]);
  });
});

describe("seasons", () => {
  it("only an owner can start a new season", async () => {
    const owner = await newUser(db);
    const staff = await newUser(db);
    const { teamId } = await newTeam(db, owner);
    await run(db, SYSTEM, "insert into public.team_members (team_id, user_id, role, display_name) values ($1, $2, 'staff', 'S')", [teamId, staff]);
    await expect(run(db, user(staff), "select public.start_new_season($1, 'Hijack')", [teamId])).rejects.toThrow(/not allowed/);
    await run(db, user(owner), "select public.start_new_season($1, 'Next')", [teamId]);
  });
});

describe("delete_team", () => {
  async function clubWithHistory() {
    const founder = await newUser(db);
    const t = await newTeam(db, founder);
    const p1 = await addPlayer(db, founder, t.teamId, "One");
    const p2 = await addPlayer(db, founder, t.teamId, "Two");
    const m = await addMatch(db, founder, t.teamId, t.seasonId);
    await run(db, user(founder), "insert into public.match_events (match_id, team_id, type, side, minute, player_id) values ($1, $2, 'yellow', 'us', 5, $3)", [m.matchId, t.teamId, p1]);
    await run(db, user(founder), "select public.finish_match($1, 1, 0, $2::jsonb)", [m.matchId,
      JSON.stringify([{ player_id: p2, started: true, minutes: 90, goals: 1, assists: 0, yellow: 0, red: 0, own_goals: 0 }])]);
    await run(db, user(founder), "insert into public.trainings (team_id, season_id, starts_at) values ($1, $2, now())", [t.teamId, t.seasonId]);
    return { founder, ...t };
  }

  it("removes a club that has match history (a plain cascade cannot)", async () => {
    const c = await clubWithHistory();
    await expect(run(db, SYSTEM, "delete from public.teams where id = $1", [c.teamId])).rejects.toThrow(/foreign key/);
    await run(db, user(c.founder), "select public.delete_team($1)", [c.teamId]);
    for (const table of ["teams", "team_members", "seasons", "players", "matches", "match_events", "player_match_stats", "trainings"]) {
      const column = table === "teams" ? "id" : "team_id";
      expect(await run(db, SYSTEM, `select 1 from public.${table} where ${column} = $1`, [c.teamId]), table).toEqual([]);
    }
    // With no club left, the account itself can be removed too.
    await run(db, SYSTEM, "delete from auth.users where id = $1", [c.founder]);
  });

  it("is refused for other owners, coaches and strangers", async () => {
    const c = await clubWithHistory();
    const second = await newUser(db), coach = await newUser(db), stranger = await newUser(db);
    await run(db, SYSTEM, "insert into public.team_members (team_id, user_id, role, display_name) values ($1, $2, 'owner', 'O2'), ($1, $3, 'coach', 'C')", [c.teamId, second, coach]);
    for (const who of [second, coach, stranger]) {
      await expect(run(db, user(who), "select public.delete_team($1)", [c.teamId])).rejects.toThrow(/not allowed/);
    }
    expect(await run(db, SYSTEM, "select 1 as ok from public.teams where id = $1", [c.teamId])).toEqual([{ ok: 1 }]);
  });

  it("leaves the other club's match in place when the clubs met through a challenge", async () => {
    const x = await challengePair();
    const [{ r }] = await run<{ r: { awayMatchId: string } }>(db, SERVICE, "select public.respond_to_challenge($1, $2, true) as r", [x.a, x.request]);
    await run(db, user(x.a), "select public.delete_team($1)", [x.A.teamId]);
    expect(await run(db, SYSTEM, "select team_id from public.matches where id = $1", [r.awayMatchId])).toEqual([{ team_id: x.B.teamId }]);
  });
});

describe("public_rate_ok", () => {
  it("is for the server only and enforces the limit", async () => {
    const stranger = await newUser(db);
    await expect(run(db, user(stranger), "select public.public_rate_ok('k', 2, 60)")).rejects.toThrow(/permission denied/);
    const key = "disc:" + crypto.randomUUID();
    const call = async () => (await run<{ ok: boolean }>(db, SERVICE, "select public.public_rate_ok($1, 2, 3600) as ok", [key]))[0].ok;
    expect([await call(), await call(), await call()]).toEqual([true, true, false]);
  });
});
