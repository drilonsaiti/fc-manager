import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { SERVICE, SYSTEM, addMatch, addPlayer, createDb, newTeam, newUser, run, user, type Db } from "./harness";

let db: Db;
beforeAll(async () => { db = await createDb(); }, 60_000);
afterAll(async () => { await db.close(); });

const TEAM_TABLES = ["seasons", "players", "matches", "lineups", "lineup_entries", "match_events",
  "match_responses", "player_match_stats", "trainings", "training_responses", "team_members"];

describe("read policies", () => {
  it("are evaluated once per query, never per row", async () => {
    const rows = await run<{ tablename: string; qual: string }>(db, SYSTEM,
      "select tablename, qual from pg_policies where schemaname = 'public' and cmd = 'SELECT'");
    expect(rows).toHaveLength(13);
    for (const r of rows) {
      expect(r.qual, r.tablename).toMatch(/ANY \(ARRAY\(\s*SELECT app\.my_(owned_)?teams\(\)/);
      expect(r.qual, r.tablename).not.toMatch(/is_member|can_manage|is_owner/);
    }
  });

  it("every table read by team has an index that starts with team_id", async () => {
    for (const table of TEAM_TABLES) {
      const [r] = await run<{ ok: boolean }>(db, SYSTEM, `select exists (
        select 1 from pg_index i join pg_attribute a on a.attrelid = i.indrelid and a.attnum = i.indkey[0]
        where i.indrelid = 'public.${table}'::regclass and a.attname = 'team_id' and i.indpred is null) as ok`);
      expect(r.ok, table).toBe(true);
    }
  });

  it("still show exactly the caller's own clubs: none, one or several", async () => {
    const a = await newUser(db), b = await newUser(db), nobody = await newUser(db);
    const A = await newTeam(db, a, "A1"), A2 = await newTeam(db, a, "A2"), B = await newTeam(db, b, "B");
    for (const [owner, t] of [[a, A], [a, A2], [b, B]] as const) {
      const p = await addPlayer(db, owner, t.teamId, "P");
      const m = await addMatch(db, owner, t.teamId, t.seasonId);
      await run(db, user(owner), "insert into public.match_responses (match_id, player_id, team_id, status) values ($1, $2, $3, 'yes')", [m.matchId, p, t.teamId]);
      await run(db, user(owner), "insert into public.match_events (match_id, team_id, type, side, minute, player_id) values ($1, $2, 'yellow', 'us', 5, $3)", [m.matchId, t.teamId, p]);
      await run(db, user(owner), "insert into public.team_invites (team_id, role, created_by) values ($1, 'coach', $2)", [t.teamId, owner]);
    }
    const seen = async (who: string, table: string, col = "team_id") =>
      (await run<{ id: string }>(db, user(who), `select distinct ${col} as id from public.${table}`)).map((r) => r.id).sort();
    for (const table of ["seasons", "players", "matches", "match_responses", "match_events", "team_members", "team_invites"]) {
      expect(await seen(a, table), table).toEqual([A.teamId, A2.teamId].sort());
      expect(await seen(b, table), table).toEqual([B.teamId]);
      expect(await seen(nobody, table), table).toEqual([]);
    }
    expect(await seen(a, "teams", "id")).toEqual([A.teamId, A2.teamId].sort());
  });

  it("only owners see invite codes", async () => {
    const o = await newUser(db), c = await newUser(db);
    const t = await newTeam(db, o);
    await run(db, SYSTEM, "insert into public.team_members (team_id, user_id, role, display_name) values ($1, $2, 'coach', 'C')", [t.teamId, c]);
    await run(db, user(o), "insert into public.team_invites (team_id, role, created_by) values ($1, 'coach', $2)", [t.teamId, o]);
    expect(await run(db, user(o), "select 1 from public.team_invites")).toHaveLength(1);
    expect(await run(db, user(c), "select 1 from public.team_invites")).toHaveLength(0);
  });
});

describe("SQL injection", () => {
  const EVIL = ["'; drop table public.players; --", "' or '1'='1", "\\'; select 1; --", "%' or true --", "$$; delete from public.teams; $$", "a\\"];
  it("hostile text is only ever data, in every function that takes text", async () => {
    const owner = await newUser(db);
    const { teamId, seasonId } = await newTeam(db, owner);
    const p = await addPlayer(db, owner, teamId, "Safe");
    const { matchId, token } = await addMatch(db, owner, teamId, seasonId);
    const before = await run(db, SYSTEM, "select (select count(*) from public.teams)::int as t, (select count(*) from public.players)::int as p");
    for (const evil of EVIL) {
      expect(await run(db, SERVICE, "select * from public.public_team_directory($1, $1, $1, $1, 5, 0)", [evil])).toEqual([]);
      expect(await run(db, SERVICE, "select * from public.search_upcoming_matches($1, $1, $1, now(), now() + interval '9 days', 5, 0)", [evil])).toEqual([]);
      expect(await run(db, SERVICE, "select * from public.search_open_challenges($1, $1, $1, now(), now() + interval '9 days', $1, 5, 0)", [evil])).toEqual([]);
      expect(await run(db, SERVICE, "select public.public_team_profile($1) as r", [evil])).toEqual([{ r: null }]);
      expect(await run(db, SERVICE, "select public.public_get_event($1, $1) as r", [evil])).toEqual([{ r: null }]);
      const [e] = await run<{ r: { me: unknown } }>(db, SERVICE, "select public.public_get_event($1, $2) as r", [token, evil]);
      expect(e.r.me).toBeNull();
      expect(await run(db, SERVICE, "select public.public_submit_response($1, $2, $3, $3, $3) as r", [token, p, evil])).toEqual([{ r: { error: "bad_status" } }]);
      expect(await run(db, user(owner), "select public.join_team($1, $1) as r", [evil]).catch((x: Error) => x.message)).toBeTruthy();
      await expect(run(db, user(owner), "select public.save_lineup($1, $2, '[]'::jsonb)", [matchId, evil])).rejects.toThrow(/invalid formation/);
      await expect(run(db, user(owner), "select public.reset_share_link($1, $2)", [evil, matchId])).rejects.toThrow(/not allowed/);
      // Stored as typed, character for character.
      await run(db, user(owner), "update public.players set name = $2 where id = $1", [p, evil]);
      expect(await run(db, user(owner), "select name from public.players where id = $1", [p])).toEqual([{ name: evil }]);
    }
    expect(await run(db, SYSTEM, "select (select count(*) from public.teams)::int as t, (select count(*) from public.players)::int as p")).toEqual(before);
  });

  it("no function builds SQL from text at run time", async () => {
    const rows = await run<{ f: string }>(db, SYSTEM, `select p.proname as f from pg_proc p join pg_namespace n on n.oid = p.pronamespace
      where n.nspname in ('public', 'app') and p.prosrc ~* '\\mexecute\\M'`);
    expect(rows).toEqual([]);
  });

  it("every function has a fixed search_path", async () => {
    const rows = await run<{ f: string }>(db, SYSTEM, `select p.proname as f from pg_proc p join pg_namespace n on n.oid = p.pronamespace
      where n.nspname in ('public', 'app') and not exists (select 1 from unnest(coalesce(p.proconfig, '{}')) c where c like 'search_path=%')`);
    expect(rows).toEqual([]);
  });

  it("% and _ in a search are ordinary characters", async () => {
    const owner = await newUser(db);
    for (const [name, slug] of [["100% Futboll", "hundred"], ["Under_19", "under"], ["Plain FC", "plain"], ["Back\\slash", "slash"]]) {
      const t = await newTeam(db, owner, name);
      await run(db, user(owner), "update public.teams set slug = $2, is_public = true where id = $1", [t.teamId, slug]);
    }
    const find = async (q: string) => (await run<{ r: { name: string } }>(db, SERVICE, "select public.public_team_directory($1) as r", [q])).map((x) => x.r.name);
    expect(await find("%")).toEqual(["100% Futboll"]);
    expect(await find("_")).toEqual(["Under_19"]);
    expect(await find("\\")).toEqual(["Back\\slash"]);
    expect(await find("fc")).toEqual(["Plain FC"]);
  });
});

describe("private codes", () => {
  it("cannot be read or chosen through the API, only replaced", async () => {
    const owner = await newUser(db);
    const { teamId, seasonId } = await newTeam(db, owner);
    const p = await addPlayer(db, owner, teamId, "Ardit");
    const { matchId } = await addMatch(db, owner, teamId, seasonId);
    await expect(run(db, user(owner), "update public.players set access_code = 'a' where id = $1", [p])).rejects.toThrow(/permission denied/);
    await expect(run(db, user(owner), "insert into public.players (team_id, name, access_code) values ($1, 'X', 'a')", [teamId])).rejects.toThrow(/permission denied/);
    await expect(run(db, user(owner), "update public.matches set share_token = 'x' where id = $1", [matchId])).rejects.toThrow(/permission denied/);
    await expect(run(db, user(owner), "update public.matches set team_id = team_id where id = $1", [matchId])).rejects.toThrow(/permission denied/);
  });

  it("a new personal code stops the old link at once", async () => {
    const owner = await newUser(db), stranger = await newUser(db);
    const { teamId, seasonId } = await newTeam(db, owner);
    const p1 = await addPlayer(db, owner, teamId, "One"), p2 = await addPlayer(db, owner, teamId, "Two");
    const { token } = await addMatch(db, owner, teamId, seasonId);
    const code = async (id: string) => (await run<{ c: string }>(db, user(owner), "select access_code as c from public.players where id = $1", [id]))[0].c;
    const me = async (c: string) => (await run<{ e: { me: { id: string } | null } }>(db, SERVICE, "select public.public_get_event($1, $2) as e", [token, c]))[0].e.me?.id ?? null;
    const old1 = await code(p1), old2 = await code(p2);
    expect(await run(db, user(owner), "select public.reset_player_codes($1, $2) as n", [teamId, p1])).toEqual([{ n: 1 }]);
    expect(await code(p1)).toMatch(/^[a-f0-9]{20}$/);
    expect(await me(old1)).toBeNull();
    expect(await me(await code(p1))).toBe(p1);
    expect(await me(old2)).toBe(p2);
    expect(await run(db, user(owner), "select public.reset_player_codes($1) as n", [teamId])).toEqual([{ n: 2 }]);
    expect(await me(old2)).toBeNull();
    await expect(run(db, user(stranger), "select public.reset_player_codes($1)", [teamId])).rejects.toThrow(/not allowed/);
  });

  it("a new shared link replaces the old one, for managers of that club only", async () => {
    const owner = await newUser(db), stranger = await newUser(db);
    const { teamId, seasonId } = await newTeam(db, owner);
    const { matchId, token } = await addMatch(db, owner, teamId, seasonId);
    const [tr] = await run<{ id: string; share_token: string }>(db, user(owner),
      "insert into public.trainings (team_id, season_id, starts_at) values ($1, $2, now() + interval '1 day') returning id, share_token", [teamId, seasonId]);
    const event = async (t: string) => (await run<{ e: unknown }>(db, SERVICE, "select public.public_get_event($1) as e", [t]))[0].e;
    for (const [kind, id, old] of [["match", matchId, token], ["training", tr.id, tr.share_token]] as const) {
      await expect(run(db, user(stranger), "select public.reset_share_link($1, $2)", [kind, id])).rejects.toThrow(/not allowed/);
      const [{ t }] = await run<{ t: string }>(db, user(owner), "select public.reset_share_link($1, $2) as t", [kind, id]);
      expect(t).toMatch(/^[a-f0-9]{32}$/);
      expect(await event(old)).toBeNull();
      expect(await event(t)).toMatchObject({ kind });
    }
    await expect(run(db, user(owner), "select public.reset_share_link('match', gen_random_uuid())")).rejects.toThrow(/not allowed/);
  });
});

describe("player links that are over", () => {
  it("do not list the squad and take no answers", async () => {
    const owner = await newUser(db);
    const { teamId, seasonId } = await newTeam(db, owner);
    const p = await addPlayer(db, owner, teamId, "Ardit");
    const get = async (t: string) => (await run<{ e: { closed: boolean; roster: unknown[] } }>(db, SERVICE, "select public.public_get_event($1) as e", [t]))[0].e;
    const open = await addMatch(db, owner, teamId, seasonId);
    expect(await get(open.token)).toMatchObject({ closed: false, roster: [{ name: "Ardit" }] });

    const finished = await addMatch(db, owner, teamId, seasonId);
    await run(db, user(owner), "select public.finish_match($1, 1, 0, '[]'::jsonb)", [finished.matchId]);
    const closed = await addMatch(db, owner, teamId, seasonId);
    await run(db, user(owner), "update public.matches set responses_open = false where id = $1", [closed.matchId]);
    const forgotten = await addMatch(db, owner, teamId, seasonId);
    await run(db, user(owner), "update public.matches set kickoff = now() - interval '2 days' where id = $1", [forgotten.matchId]);
    for (const m of [finished, closed, forgotten]) {
      expect(await get(m.token)).toMatchObject({ closed: true, roster: [] });
      expect(await run(db, SERVICE, "select public.public_submit_response($1, $2, 'yes', 'dev') as r", [m.token, p])).toEqual([{ r: { error: "closed" } }]);
    }
    // Still open shortly after kick-off, for a match that starts late.
    const today = await addMatch(db, owner, teamId, seasonId);
    await run(db, user(owner), "update public.matches set kickoff = now() - interval '2 hours' where id = $1", [today.matchId]);
    expect(await get(today.token)).toMatchObject({ closed: false });
  });
});

describe("cancelling a challenge", () => {
  async function clubs() {
    const a = await newUser(db), b = await newUser(db), c = await newUser(db);
    const A = await newTeam(db, a, "Alpha"), B = await newTeam(db, b, "Beta"), C = await newTeam(db, c, "Gamma");
    const [ch] = await run<{ id: string }>(db, SERVICE,
      "select public.create_challenge($1, $2, '11v11', now() + interval '3 days', null, 'Pitch', 'any', '', $3) as id", [a, A.teamId, crypto.randomUUID()]);
    const request = async (who: string, team: string) => (await run<{ id: string }>(db, SERVICE,
      "select public.request_challenge($1, $2, $3, 'hi', $4) as id", [who, ch.id, team, crypto.randomUUID()]))[0].id;
    const accept = async (r: string) => (await run<{ r: { homeMatchId: string; awayMatchId: string } }>(db, SERVICE,
      "select public.respond_to_challenge($1, $2, true) as r", [a, r]))[0].r;
    return { a, b, c, A, B, C, challenge: ch.id, request, accept };
  }

  it("cannot undo the other club's played match", async () => {
    const x = await clubs();
    const m = await x.accept(await x.request(x.b, x.B.teamId));
    await run(db, user(x.b), "select public.finish_match($1, 3, 0, '[]'::jsonb)", [m.awayMatchId]);
    await expect(run(db, SERVICE, "select public.cancel_challenge($1, $2)", [x.a, x.challenge])).rejects.toThrow(/cannot be cancelled/);
    expect(await run(db, SYSTEM, "select status, our_score from public.matches where id = $1", [m.awayMatchId])).toEqual([{ status: "final", our_score: 3 }]);
  });

  it("cancels the matches of the accepted request and tells that club, not one that withdrew", async () => {
    const x = await clubs();
    const withdrawn = await x.request(x.b, x.B.teamId);
    await run(db, SERVICE, "select public.cancel_challenge_request($1, $2)", [x.b, withdrawn]);
    const m = await x.accept(await x.request(x.c, x.C.teamId));
    await run(db, SERVICE, "select public.cancel_challenge($1, $2)", [x.a, x.challenge]);
    expect(await run(db, SYSTEM, "select distinct status from public.matches where id in ($1, $2)", [m.homeMatchId, m.awayMatchId])).toEqual([{ status: "cancelled" }]);
    expect(await run(db, SYSTEM, "select team_id from app.notifications where challenge_id = $1 and payload ->> 'status' = 'cancelled'", [x.challenge]))
      .toEqual([{ team_id: x.C.teamId }]);
  });

  it("the inbox closes what has expired and is for managers only", async () => {
    const x = await clubs();
    await x.request(x.b, x.B.teamId);
    await run(db, SYSTEM, "update app.challenges set created_at = now() - interval '9 days', starts_at = now() - interval '2 days', expires_at = now() - interval '2 days' where id = $1", [x.challenge]);
    const [{ i }] = await run<{ i: { challenges: unknown[]; requests: { status: string }[] } }>(db, SERVICE, "select public.open_challenge_inbox($1, $2) as i", [x.a, x.A.teamId]);
    expect(i.challenges).toEqual([]);
    expect(i.requests.map((r) => r.status)).toEqual(["expired"]);
    await expect(run(db, SERVICE, "select public.open_challenge_inbox($1, $2)", [x.b, x.A.teamId])).rejects.toThrow(/not allowed/);
  });
});

describe("limits", () => {
  it("one account cannot fill the database", async () => {
    const owner = await newUser(db);
    const { teamId, seasonId } = await newTeam(db, owner);
    const bulk = (n: number) => run(db, user(owner), "insert into public.players (team_id, name) select $1, 'P' || g from generate_series(1, $2::int) g", [teamId, n]);
    await bulk(500);
    await expect(bulk(1)).rejects.toThrow(/row limit reached/);
    await expect(run(db, user(owner), "insert into public.matches (team_id, season_id, opponent, kickoff) select $1, $2, 'X', now() from generate_series(1, 5001)", [teamId, seasonId])).rejects.toThrow(/row limit reached/);
    await expect(run(db, user(owner), "insert into public.trainings (team_id, starts_at) select $1, now() from generate_series(1, 5001)", [teamId])).rejects.toThrow(/row limit reached/);
    const { matchId } = await addMatch(db, owner, teamId, seasonId);
    await expect(run(db, user(owner), "insert into public.match_events (match_id, team_id, type, side, minute) select $1, $2, 'goal', 'them', 1 from generate_series(1, 301)", [matchId, teamId])).rejects.toThrow(/row limit reached/);
    await expect(run(db, user(owner), "update public.players set positions = array_fill(repeat('x', 1000), array[5000]) where team_id = $1", [teamId])).rejects.toThrow(/players_positions_size/);
  });

  it("another club at its limit does not affect mine", async () => {
    const owner = await newUser(db);
    const { teamId } = await newTeam(db, owner);
    await addPlayer(db, owner, teamId, "First");
    expect(await run(db, user(owner), "select name from public.players")).toEqual([{ name: "First" }]);
  });
});

describe("public_discover", () => {
  const call = (kind: string, key: string | null, max = 100, query: string | null = null) => run<{ r: { limited?: boolean; data?: { name?: string; opponent?: string; location?: string }[] } }>(db, SERVICE,
    "select public.public_discover($1, $2, $3, $4, null, null, null, now(), now() + interval '90 days', 10, 0) as r", [key, max, kind, query]).then((x) => x[0].r);

  it("answers each list like the function behind it", async () => {
    const owner = await newUser(db);
    const { teamId, seasonId } = await newTeam(db, owner, "Discover United");
    await run(db, user(owner), "update public.teams set slug = 'discover-united', is_public = true, public_schedule = true where id = $1", [teamId]);
    const { matchId } = await addMatch(db, owner, teamId, seasonId, "Zebra Town");
    await run(db, user(owner), "update public.matches set is_public = true where id = $1", [matchId]);
    await run(db, SERVICE, "select public.create_challenge($1, $2, '11v11', now() + interval '3 days', null, 'Zebra Park', 'any', '', $3)", [owner, teamId, crypto.randomUUID()]);
    expect((await call("directory", null, 1, "discover")).data).toMatchObject([{ name: "Discover United" }]);
    expect((await call("matches", null, 1, "zebra")).data).toMatchObject([{ opponent: "Zebra Town" }]);
    expect((await call("challenges", null, 1, "zebra")).data).toMatchObject([{ location: "Zebra Park" }]);
    expect((await call("matches", null, 1, "no such thing")).data).toEqual([]);
    await expect(call("players", null)).rejects.toThrow(/unknown list/);
  });

  it("stops one visitor at the limit without touching others", async () => {
    const a = "disc:" + crypto.randomUUID(), b = "disc:" + crypto.randomUUID();
    expect((await call("directory", a, 2)).limited).toBeUndefined();
    expect((await call("directory", a, 2)).limited).toBeUndefined();
    expect(await call("directory", a, 2)).toEqual({ limited: true });
    expect((await call("directory", b, 2)).limited).toBeUndefined();
  });
});
