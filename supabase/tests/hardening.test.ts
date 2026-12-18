import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { SERVICE, SYSTEM, addMatch, createDb, newTeam, newUser, run, user, type Db } from "./harness";

let db: Db;
beforeAll(async () => { db = await createDb(); }, 60_000);
afterAll(async () => { await db.close(); });

describe("indexes", () => {
  it("every foreign key is covered by an index that starts with its first column", async () => {
    // A missing index turns every ON DELETE CASCADE/RESTRICT check and every join into a full scan.
    const rows = await run<{ fk: string }>(db, SYSTEM, `
      select c.conrelid::regclass::text || ' (' || string_agg(a.attname, ', ' order by k.ord) || ')' as fk
      from pg_constraint c
      cross join lateral unnest(c.conkey) with ordinality as k(attnum, ord)
      join pg_attribute a on a.attrelid = c.conrelid and a.attnum = k.attnum
      where c.contype = 'f' and c.connamespace in ('public'::regnamespace, 'app'::regnamespace)
        and not exists (
          select 1 from pg_index i
          where i.indrelid = c.conrelid
            -- Leading with the key's first column is enough: in this schema it is a uuid that already
            -- picks out the parent row, and team_id only rides along for cross-team integrity.
            and (i.indkey::int2[])[0] = c.conkey[1]
        )
      group by c.oid, c.conrelid
      order by 1`);
    expect(rows.map((r) => r.fk)).toEqual([]);
  });
});

describe("internal helpers are not callable by signed-in users", () => {
  it("cannot read another team's roster or private codes through app.* helpers", async () => {
    const owner = await newUser(db);
    const outsider = await newUser(db);
    const { teamId } = await newTeam(db, owner);
    await run(db, user(owner), "insert into public.players (team_id, name) values ($1, 'Ardit')", [teamId]);
    await expect(run(db, user(outsider), "select app.roster_json($1::uuid)", [teamId])).rejects.toThrow(/permission denied/);
    await expect(run(db, user(outsider), "select app.roster_json($1::uuid, false)", [teamId])).rejects.toThrow(/permission denied/);
    await expect(run(db, user(outsider), "select app.me_json($1::uuid, 'x')", [teamId])).rejects.toThrow(/permission denied/);
    await expect(run(db, user(outsider), "select app.rate_ok('tok:x', 1, 60)")).rejects.toThrow(/permission denied/);
  });

  it("workflows that use those helpers still work", async () => {
    const owner = await newUser(db);
    const { teamId, seasonId } = await newTeam(db, owner);
    const { token } = await addMatch(db, owner, teamId, seasonId);
    const [row] = await run<{ e: { roster: unknown[] } }>(db, SERVICE, "select public.public_get_event($1, null) as e", [token]);
    expect(row.e.roster).toEqual([]);
    await run(db, user(owner), "select public.start_new_season($1, 'Next')", [teamId]);
  });
});

describe("column privileges", () => {
  it("an owner can change a member's role but not move them to another user or team", async () => {
    const owner = await newUser(db);
    const coach = await newUser(db);
    const stranger = await newUser(db);
    const { teamId } = await newTeam(db, owner);
    await run(db, SYSTEM, "insert into public.team_members (team_id, user_id, role, display_name) values ($1, $2, 'coach', 'C')", [teamId, coach]);
    await run(db, user(owner), "update public.team_members set role = 'staff' where team_id = $1 and user_id = $2", [teamId, coach]);
    expect(await run(db, SYSTEM, "select role from public.team_members where user_id = $1", [coach])).toEqual([{ role: "staff" }]);
    await expect(run(db, user(owner), "update public.team_members set user_id = $3 where team_id = $1 and user_id = $2", [teamId, coach, stranger]))
      .rejects.toThrow(/permission denied/);
  });

  it("an owner can edit the team profile but not its creator", async () => {
    const owner = await newUser(db);
    const other = await newUser(db);
    const { teamId } = await newTeam(db, owner);
    await run(db, user(owner), "update public.teams set name = 'Renamed', city = 'Skopje' where id = $1", [teamId]);
    await expect(run(db, user(owner), "update public.teams set created_by = $2 where id = $1", [teamId, other]))
      .rejects.toThrow(/permission denied/);
  });
});

describe("public team schedule", () => {
  it("finds the team whatever the slug's letter case, like the profile does", async () => {
    const owner = await newUser(db);
    const { teamId, seasonId } = await newTeam(db, owner);
    await run(db, user(owner), "update public.teams set slug = 'fc-ohrid', is_public = true, public_schedule = true where id = $1", [teamId]);
    const { matchId } = await addMatch(db, owner, teamId, seasonId);
    await run(db, user(owner), "update public.matches set is_public = true where id = $1", [matchId]);
    const lower = await run(db, SERVICE, "select * from public.public_team_schedule('fc-ohrid')");
    const upper = await run(db, SERVICE, "select * from public.public_team_schedule('FC-Ohrid')");
    expect(lower).toHaveLength(1);
    expect(upper).toEqual(lower);
  });
});

describe("personal link shows the player's current answer", () => {
  it("returns myStatus only for a valid personal code", async () => {
    const owner = await newUser(db);
    const { teamId, seasonId } = await newTeam(db, owner);
    const [p] = await run<{ id: string; access_code: string }>(db, user(owner),
      "insert into public.players (team_id, name) values ($1, 'Ardit') returning id, access_code", [teamId]);
    const { token } = await addMatch(db, owner, teamId, seasonId);
    const get = async (code: string | null) =>
      (await run<{ e: { myStatus: string | null; me: unknown } }>(db, SERVICE, "select public.public_get_event($1, $2) as e", [token, code]))[0].e;

    expect((await get(p.access_code)).myStatus).toBeNull(); // not answered yet
    await run(db, SERVICE, "select public.public_submit_response($1, $2, 'maybe', 'dev1', $3)", [token, p.id, p.access_code]);
    expect((await get(p.access_code)).myStatus).toBe("maybe");
    // The shared link and a wrong code never reveal anyone's answer.
    expect((await get(null)).myStatus).toBeNull();
    expect((await get("0".repeat(20))).myStatus).toBeNull();
  });
});

describe("the club founder", () => {
  it("cannot be demoted or removed by a second owner; other members still can be", async () => {
    const founder = await newUser(db);
    const second = await newUser(db);
    const coach = await newUser(db);
    const { teamId } = await newTeam(db, founder);
    await run(db, SYSTEM, "insert into public.team_members (team_id, user_id, role, display_name) values ($1, $2, 'owner', 'O2'), ($1, $3, 'coach', 'C')", [teamId, second, coach]);

    await run(db, user(second), "update public.team_members set role = 'staff' where team_id = $1 and user_id = $2", [teamId, founder]);
    await run(db, user(second), "delete from public.team_members where team_id = $1 and user_id = $2", [teamId, founder]);
    expect(await run(db, SYSTEM, "select role from public.team_members where team_id = $1 and user_id = $2", [teamId, founder]))
      .toEqual([{ role: "owner" }]);

    await run(db, user(second), "update public.team_members set role = 'staff' where team_id = $1 and user_id = $2", [teamId, coach]);
    expect(await run(db, SYSTEM, "select role from public.team_members where team_id = $1 and user_id = $2", [teamId, coach]))
      .toEqual([{ role: "staff" }]);
    // The founder still manages the second owner.
    await run(db, user(founder), "delete from public.team_members where team_id = $1 and user_id = $2", [teamId, second]);
    expect(await run(db, SYSTEM, "select 1 from public.team_members where team_id = $1 and user_id = $2", [teamId, second])).toEqual([]);
  });
});

describe("join_team", () => {
  it("does not use up a code when the person is already in the club", async () => {
    const owner = await newUser(db);
    const coach = await newUser(db);
    const newcomer = await newUser(db);
    const { teamId } = await newTeam(db, owner);
    const [inv] = await run<{ code: string }>(db, user(owner),
      "insert into public.team_invites (team_id, role, created_by) values ($1, 'coach', $2) returning code", [teamId, owner]);
    await run(db, user(owner), "select public.join_team($1, 'Owner again')", [inv.code]); // owner taps their own code
    await run(db, user(newcomer), "select public.join_team($1, 'New')", [inv.code]);
    expect(await run(db, SYSTEM, "select role from public.team_members where team_id = $1 and user_id = $2", [teamId, newcomer]))
      .toEqual([{ role: "coach" }]);
    // Now it is used: a third person cannot use it.
    await expect(run(db, user(coach), "select public.join_team($1, 'C')", [inv.code])).rejects.toThrow(/invalid or expired/);
  });
});
