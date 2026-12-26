import { beforeAll, describe, expect, it } from "vitest";
import { ANON, addMatch, addPlayer, createDb, newTeam, newUser, run, SERVICE, SYSTEM, user, type Db } from "./harness";

let db: Db;
beforeAll(async () => { db = await createDb(); }, 60_000);

const code = async (player: string) => (await run<{ c: string }>(db, SYSTEM, "select access_code as c from public.players where id = $1", [player]))[0].c;
const answers = async (player: string) => run<{ status: string; away: boolean; id: string }>(db, SYSTEM, `
  select match_id as id, status, absence_id is not null as away from public.match_responses where player_id = $1
  union all select training_id, status, absence_id is not null from public.training_responses where player_id = $1`, [player]);
const answerTo = async (event: string, player: string) => (await answers(player)).find((r) => r.id === event) ?? null;
const at = (days: number, hour = 18) => { const d = new Date(Date.now() + days * 86_400_000); d.setUTCHours(hour, 0, 0, 0); return d.toISOString(); };
async function club(name = "FC Auto") {
  const owner = await newUser(db);
  const t = await newTeam(db, owner, name);
  return { owner, ...t, player: await addPlayer(db, owner, t.teamId, "Ana", 7) };
}
async function matchOn(c: { owner: string; teamId: string; seasonId: string }, days: number, opponent = "Rivals") {
  const m = await addMatch(db, c.owner, c.teamId, c.seasonId, opponent);
  await run(db, user(c.owner), "update public.matches set kickoff = $2 where id = $1", [m.matchId, at(days)]);
  return m;
}
async function trainingOn(c: { owner: string; teamId: string; seasonId: string }, days: number) {
  const [r] = await run<{ id: string; share_token: string }>(db, user(c.owner),
    "insert into public.trainings (team_id, season_id, starts_at, location) values ($1, $2, $3, 'Pitch') returning id, share_token", [c.teamId, c.seasonId, at(days)]);
  return r;
}
const away = async (c: { player: string }, from: number, to: number, note = "") =>
  (await run<{ r: { ok?: boolean; error?: string } }>(db, SERVICE, "select public.public_add_absence($1, $2, $3, $4, 'test') as r", [await code(c.player), at(from, 0), at(to, 0), note]))[0].r;
const say = async (token: string, player: string, status: string) =>
  run(db, SERVICE, "select public.public_submit_response($1, $2, $3, 'x', $4)", [token, player, status, await code(player)]);

describe("absences", () => {
  it("answer what is planned, what is added later, and nothing outside the dates", async () => {
    const c = await club();
    const inside = await matchOn(c, 5), outside = await matchOn(c, 20), t = await trainingOn(c, 6);
    expect(await away(c, 4, 10, "Holiday")).toEqual({ ok: true });
    expect(await answerTo(inside.matchId, c.player)).toMatchObject({ status: "no", away: true });
    expect(await answerTo(t.id, c.player)).toMatchObject({ status: "no", away: true });
    expect(await answerTo(outside.matchId, c.player)).toBeNull();
    const later = await matchOn(c, 7), laterTraining = await trainingOn(c, 8);
    expect(await answerTo(later.matchId, c.player)).toMatchObject({ status: "no", away: true });
    expect(await answerTo(laterTraining.id, c.player)).toMatchObject({ status: "no", away: true });
  });

  it("replace an earlier yes, and a later answer by the player wins", async () => {
    const c = await club();
    const m = await matchOn(c, 5);
    await say(m.token, c.player, "yes");
    await away(c, 4, 10);
    expect(await answerTo(m.matchId, c.player)).toMatchObject({ status: "no", away: true });
    await say(m.token, c.player, "yes"); // back earlier than planned
    expect(await answerTo(m.matchId, c.player)).toMatchObject({ status: "yes", away: false });
    await run(db, SYSTEM, "delete from public.player_absences where player_id = $1", [c.player]);
    expect(await answerTo(m.matchId, c.player)).toMatchObject({ status: "yes" });
  });

  it("a coach's answer wins too, also through the upsert the app uses", async () => {
    const c = await club();
    const m = await matchOn(c, 5);
    await away(c, 4, 10);
    await run(db, user(c.owner), `insert into public.match_responses (match_id, team_id, player_id, status) values ($1, $2, $3, 'maybe')
      on conflict (match_id, player_id) do update set match_id = excluded.match_id, team_id = excluded.team_id, player_id = excluded.player_id, status = excluded.status`, [m.matchId, c.teamId, c.player]);
    expect(await answerTo(m.matchId, c.player)).toMatchObject({ status: "maybe", away: false });
  });

  it("removing one takes back only its own answers; overlapping ones stay", async () => {
    const c = await club();
    const early = await matchOn(c, 5), both = await matchOn(c, 8);
    await away(c, 4, 9); await away(c, 7, 12);
    const [first] = await run<{ id: string }>(db, SYSTEM, "select id from public.player_absences where player_id = $1 order by starts_at limit 1", [c.player]);
    const removed = await run<{ r: unknown }>(db, SERVICE, "select public.public_remove_absence($1, $2, 'x') as r", [await code(c.player), first.id]);
    expect(removed[0].r).toEqual({ ok: true });
    expect(await answerTo(early.matchId, c.player)).toBeNull();
    expect(await answerTo(both.matchId, c.player)).toMatchObject({ status: "no", away: true });
  });

  it("follow a match that is moved in or out of the dates", async () => {
    const c = await club();
    const m = await matchOn(c, 20);
    await say(m.token, c.player, "yes");
    await away(c, 4, 10);
    await run(db, user(c.owner), "update public.matches set kickoff = $2 where id = $1", [m.matchId, at(6)]);
    expect(await answerTo(m.matchId, c.player)).toMatchObject({ status: "no", away: true });
    await run(db, user(c.owner), "update public.matches set kickoff = $2 where id = $1", [m.matchId, at(7)]); // still inside
    expect(await answerTo(m.matchId, c.player)).toMatchObject({ status: "no", away: true });
    await run(db, user(c.owner), "update public.matches set kickoff = $2 where id = $1", [m.matchId, at(25)]);
    expect(await answerTo(m.matchId, c.player)).toBeNull();
  });

  it("refuse nonsense and other people's", async () => {
    const c = await club(), d = await club("Other");
    expect(await away(c, 10, 4)).toEqual({ error: "invalid" });
    expect(await away(c, -10, -4)).toEqual({ error: "invalid" });
    expect(await away(c, 1, 500)).toEqual({ error: "invalid" });
    expect(await away(c, 1, 2, "x".repeat(81))).toEqual({ error: "invalid" });
    await away(c, 4, 10);
    const [a] = await run<{ id: string }>(db, SYSTEM, "select id from public.player_absences where player_id = $1", [c.player]);
    await run(db, SERVICE, "select public.public_remove_absence($1, $2, 'x')", [await code(d.player), a.id]);
    expect(await run(db, SYSTEM, "select 1 from public.player_absences where id = $1", [a.id])).toHaveLength(1);
    expect(await run(db, user(d.owner), "select 1 from public.player_absences where id = $1", [a.id])).toHaveLength(0);
    await run(db, user(d.owner), "delete from public.player_absences where id = $1", [a.id]);
    expect(await run(db, SYSTEM, "select 1 from public.player_absences where id = $1", [a.id])).toHaveLength(1);
    await expect(run(db, user(d.owner), "insert into public.player_absences (team_id, player_id, starts_at, ends_at) values ($1, $2, now(), now() + interval '1 day')", [c.teamId, c.player])).rejects.toThrow(/row-level security/);
    await expect(run(db, user(d.owner), "insert into public.player_absences (team_id, player_id, starts_at, ends_at) values ($1, $2, now(), now() + interval '1 day')", [d.teamId, c.player])).rejects.toThrow(/foreign key/);
  });

  it("never touch the past, archived players or who came to training", async () => {
    const c = await club();
    const t = await trainingOn(c, 5);
    await away(c, 4, 10);
    await run(db, user(c.owner), `insert into public.training_responses (training_id, team_id, player_id, attended) values ($1, $2, $3, true)
      on conflict (training_id, player_id) do update set attended = excluded.attended`, [t.id, c.teamId, c.player]);
    expect(await answerTo(t.id, c.player)).toMatchObject({ status: "no", away: true });
    await run(db, user(c.owner), "update public.players set active = false where id = $1", [c.player]);
    const m = await matchOn(c, 6);
    expect(await answerTo(m.matchId, c.player)).toBeNull();
    await run(db, SYSTEM, "update public.trainings set starts_at = now() - interval '1 day' where id = $1", [t.id]);
  });
});

describe("player page", () => {
  const home = async (c: string) => (await run<{ r: Record<string, unknown> & { events: { event: string; answer: string | null; away: boolean; cancelled: boolean }[] } }>(db, SERVICE, "select public.public_player_home($1, 'x') as r", [c]))[0].r;
  it("shows this player's events, answers and nothing about anyone else", async () => {
    const c = await club("FC Page");
    const other = await addPlayer(db, c.owner, c.teamId, "Secret Person", 9);
    await run(db, user(c.owner), "update public.players set phone = '070999888' where team_id = $1", [c.teamId]);
    const m = await matchOn(c, 5), t = await trainingOn(c, 3), off = await matchOn(c, 9, "Gone");
    await run(db, user(c.owner), "update public.matches set status = 'cancelled' where id = $1", [off.matchId]);
    await say(m.token, c.player, "maybe"); await say(m.token, other, "yes");
    const h = await home(await code(c.player));
    expect(h.events.map((e) => [e.event, e.answer, e.cancelled])).toEqual([["training", null, false], ["match", "maybe", false], ["match", null, true]]);
    expect(h.me).toMatchObject({ name: "Ana", number: 7 });
    const text = JSON.stringify(h);
    expect(text).not.toMatch(/Secret Person|070999888|access_code/);
    expect(text).toContain(t.share_token);
  });

  it("opens only with a valid code of an active player, and remembers that it was opened", async () => {
    const c = await club();
    expect(await home("f".repeat(20))).toEqual({ error: "not_found" });
    const mine = await code(c.player);
    await home(mine);
    expect((await run<{ s: string | null }>(db, user(c.owner), "select home_seen_at as s from public.players where id = $1", [c.player]))[0].s).not.toBeNull();
    await run(db, user(c.owner), "select public.reset_player_codes($1, $2)", [c.teamId, c.player]);
    expect(await home(mine)).toEqual({ error: "not_found" });
    const fresh = await code(c.player);
    await run(db, user(c.owner), "update public.players set active = false where id = $1", [c.player]);
    expect(await home(fresh)).toEqual({ error: "not_found" });
  });

  it("a whole squad on one Wi-Fi can answer; without a personal code the old limit stays", async () => {
    const c = await club("FC Wifi"), m = await matchOn(c, 4), mine = await code(c.player);
    const one = async (withCode: boolean) => (await run<{ r: { ok?: boolean; error?: string } }>(db, SERVICE, "select public.public_submit_response($1, $2, 'yes', 'clubhouse', $3) as r", [m.token, c.player, withCode ? mine : null]))[0].r;
    for (let i = 0; i < 200; i++) expect(await one(true)).toEqual({ ok: true });
    for (let i = 0; i < 60; i++) expect(await one(false)).toEqual({ ok: true });
    expect(await one(false)).toEqual({ error: "rate_limited" });
    expect(await one(true)).toEqual({ ok: true });
  });

  it("the new functions are for the server only", async () => {
    const c = await club();
    for (const as of [ANON, user(c.owner)]) for (const call of ["public_player_home('x','x')", "public_calendar('x','x')", "push_due(1)", "push_forget(array['x'])", "public_add_absence('x',now(),now(),'','x')"]) {
      await expect(run(db, as, `select public.${call}`)).rejects.toThrow(/permission denied/);
    }
  });
});

describe("calendars", () => {
  const cal = async (token: string) => (await run<{ r: { team: string; events: { event: string; opponent: string | null; cancelled: boolean }[] } | null }>(db, SERVICE, "select public.public_calendar($1, 'x') as r", [token]))[0].r;
  it("team: everything; player: without what they said no to; the token opens nothing else", async () => {
    const c = await club("FC Cal");
    const a = await matchOn(c, 5, "A"); await matchOn(c, 6, "B");
    await say(a.token, c.player, "no");
    const [t] = await run<{ calendar_token: string }>(db, user(c.owner), "select calendar_token from public.teams where id = $1", [c.teamId]);
    const [p] = await run<{ calendar_token: string }>(db, user(c.owner), "select calendar_token from public.players where id = $1", [c.player]);
    expect((await cal(t.calendar_token))!.events.map((e) => e.opponent)).toEqual(["A", "B"]);
    expect((await cal(p.calendar_token))!.events.map((e) => e.opponent)).toEqual(["B"]);
    expect(await cal("0".repeat(32))).toBeNull();
    expect((await run<{ r: unknown }>(db, SERVICE, "select public.public_player_home($1, 'x') as r", [p.calendar_token]))[0].r).toEqual({ error: "not_found" });
    await run(db, user(c.owner), "select public.reset_calendar($1)", [c.teamId]);
    expect(await cal(t.calendar_token)).toBeNull();
    await expect(run(db, user(await newUser(db)), "select public.reset_calendar($1)", [c.teamId])).rejects.toThrow(/not allowed/);
  });
});

describe("training series", () => {
  it("one call changes the listed trainings, only the caller's own", async () => {
    const c = await club(), d = await club("D");
    const series = crypto.randomUUID();
    const rows = await run<{ id: string }>(db, user(c.owner), `insert into public.trainings (team_id, season_id, starts_at, location, series_id)
      select $1, $2, now() + make_interval(days => 7 * g), 'Old', $3 from generate_series(1, 5) g returning id`, [c.teamId, c.seasonId, series]);
    const foreign = await trainingOn(d, 3);
    const ids = [...rows.slice(2).map((r) => r.id), foreign.id], starts = ids.map((_, i) => at(30 + i));
    const [n] = await run<{ n: number }>(db, user(c.owner), "select public.update_trainings($1, $2, 'New', 'fitness', null) as n", [ids, starts]);
    expect(n.n).toBe(3);
    expect(await run(db, SYSTEM, "select location, count(*)::int as n from public.trainings where series_id = $1 group by 1 order by 1", [series])).toEqual([{ location: "New", n: 3 }, { location: "Old", n: 2 }]);
    expect((await run<{ location: string }>(db, SYSTEM, "select location from public.trainings where id = $1", [foreign.id]))[0].location).toBe("Pitch");
    await expect(run(db, user(c.owner), "select public.update_trainings($1, $2, 'New', 'fitness', null)", [ids, starts.slice(1)])).rejects.toThrow(/invalid list/);
  });
});

describe("reminders", () => {
  const KEY = "B".repeat(87), AUTH = "a".repeat(22);
  const subscribe = async (player: string, endpoint: string, lang = "en", zone = "UTC") =>
    (await run<{ r: { ok?: boolean } }>(db, SERVICE, "select public.public_push_subscribe($1, $2, $3, $4, $5, $6, 'x') as r", [await code(player), endpoint, KEY, AUTH, lang, zone]))[0].r;
  const due = async () => (await run<{ r: { endpoint: string; kind: string; coach: boolean; lang: string; payload: Record<string, unknown> }[] }>(db, SERVICE, "select public.push_due(500) as r"))[0].r;
  /** "new" and "ask" wait for daytime: a zone where it is noon now keeps the test independent of the clock. */
  const noon = () => { const h = new Date().getUTCHours(); const off = 12 - h; return off === 0 ? "UTC" : `Etc/GMT${off > 0 ? "-" : "+"}${Math.abs(off)}`; };
  const night = () => { const h = new Date().getUTCHours(); let off = 3 - h; if (off < -12) off += 24; return off === 0 ? "UTC" : `Etc/GMT${off > 0 ? "-" : "+"}${Math.abs(off)}`; };
  const inHours = (h: number) => new Date(Date.now() + h * 3600_000).toISOString();
  const wipe = () => run(db, SYSTEM, "truncate app.push_queue, app.push_subscriptions");

  it("ask only those without an answer, once, on every phone they have", async () => {
    await wipe();
    const c = await club("FC Push"), done = await addPlayer(db, c.owner, c.teamId, "Done"), quiet = await addPlayer(db, c.owner, c.teamId, "Quiet");
    const m = await addMatch(db, c.owner, c.teamId, c.seasonId);
    await run(db, user(c.owner), "update public.matches set kickoff = $2 where id = $1", [m.matchId, inHours(30)]);
    await subscribe(c.player, "https://push.test/ana-1", "mk", noon()); await subscribe(c.player, "https://push.test/ana-2", "mk", noon()); await subscribe(done, "https://push.test/done", "en", noon());
    await say(m.token, done, "yes");
    void quiet;
    const first = await due();
    expect(first.map((x) => [x.endpoint, x.kind, x.lang]).sort()).toEqual([["https://push.test/ana-1", "ask", "mk"], ["https://push.test/ana-2", "ask", "mk"]]);
    expect(await due()).toEqual([]);
  });

  it("wait for the morning, and stay quiet when the answer came in the meantime", async () => {
    await wipe();
    const c = await club("FC Night");
    const m = await addMatch(db, c.owner, c.teamId, c.seasonId);
    await run(db, user(c.owner), "update public.matches set kickoff = $2 where id = $1", [m.matchId, inHours(30)]);
    await subscribe(c.player, "https://push.test/n", "en", night());
    expect(await due()).toEqual([]);
    await say(m.token, c.player, "no");
    await run(db, SYSTEM, "update app.push_subscriptions set time_zone = $1", [noon()]);
    expect(await due()).toEqual([]);
  });

  it("say when a match is moved or cancelled, but not to those who said no, and not for next month", async () => {
    await wipe();
    const c = await club("FC Move"), no = await addPlayer(db, c.owner, c.teamId, "No");
    await subscribe(c.player, "https://push.test/in"); await subscribe(no, "https://push.test/out");
    const near = await addMatch(db, c.owner, c.teamId, c.seasonId), far = await addMatch(db, c.owner, c.teamId, c.seasonId, "Far");
    await run(db, user(c.owner), "update public.matches set kickoff = $2 where id = $1", [far.matchId, at(40)]);
    await run(db, SYSTEM, "delete from app.push_queue");
    await say(near.token, no, "no"); await say(near.token, c.player, "yes");
    await run(db, user(c.owner), "update public.matches set kickoff = $2 where id = $1", [near.matchId, inHours(60)]);
    await run(db, user(c.owner), "update public.matches set status = 'cancelled' where id = $1", [near.matchId]);
    await run(db, user(c.owner), "update public.matches set status = 'cancelled' where id = $1", [far.matchId]);
    expect((await due()).map((x) => [x.endpoint, x.kind]).sort()).toEqual([["https://push.test/in", "cancelled"], ["https://push.test/in", "moved"]]);
  });

  it("remind on the day, and tell the coach when a yes becomes a no", async () => {
    await wipe();
    const c = await club("FC Day");
    const m = await addMatch(db, c.owner, c.teamId, c.seasonId);
    await run(db, user(c.owner), "update public.matches set kickoff = $2 where id = $1", [m.matchId, inHours(3)]);
    await subscribe(c.player, "https://push.test/day");
    await run(db, SERVICE, "select public.coach_push_subscribe($1, $2, 'https://push.test/coach', $3, $4, 'sq', 'Nowhere/Land')", [c.owner, c.teamId, KEY, AUTH]);
    await say(m.token, c.player, "yes");
    await run(db, SYSTEM, "delete from app.push_queue");
    expect((await due()).map((x) => x.kind)).toEqual(["soon"]);
    await say(m.token, c.player, "no");
    const [drop] = await due();
    expect(drop).toMatchObject({ endpoint: "https://push.test/coach", kind: "dropout", coach: true, lang: "sq", timeZone: "Europe/Skopje", payload: { player: "Ana", answer: "no" } });
    // A coach who changes an answer is not told about their own change.
    await run(db, user(c.owner), "update public.match_responses set status = 'yes' where match_id = $1", [m.matchId]);
    await run(db, user(c.owner), "update public.match_responses set status = 'maybe' where match_id = $1", [m.matchId]);
    expect((await due()).filter((x) => x.kind === "dropout")).toEqual([]);
  });

  it("belong to one person: strangers cannot switch them on, a new link switches them off", async () => {
    await wipe();
    const c = await club(), stranger = await newUser(db);
    await expect(run(db, SERVICE, "select public.coach_push_subscribe($1, $2, 'https://push.test/s', $3, $4, 'en', 'UTC')", [stranger, c.teamId, KEY, AUTH])).rejects.toThrow(/not allowed/);
    await expect(run(db, SERVICE, "select public.public_push_subscribe($1, 'http://inside/', $2, $3, 'en', 'UTC', 'x')", [await code(c.player), KEY, AUTH])).rejects.toThrow(/check constraint/);
    for (let i = 0; i < 7; i++) await subscribe(c.player, `https://push.test/old-${i}`);
    expect(await run(db, SYSTEM, "select 1 from app.push_subscriptions")).toHaveLength(5);
    await run(db, user(c.owner), "select public.reset_player_codes($1)", [c.teamId]);
    expect(await run(db, SYSTEM, "select 1 from app.push_subscriptions")).toHaveLength(0);
  });

  it("one phone can be a coach's and two brothers' at the same time; switching it off ends all of them", async () => {
    await wipe();
    const c = await club("FC Family"), brother = await addPlayer(db, c.owner, c.teamId, "Brother"), phone = "https://push.test/family";
    await subscribe(c.player, phone); await subscribe(brother, phone); await subscribe(brother, phone, "de");
    await run(db, SERVICE, "select public.coach_push_subscribe($1, $2, $3, $4, $5, 'en', 'UTC')", [c.owner, c.teamId, phone, KEY, AUTH]);
    expect(await run(db, SYSTEM, "select 1 from app.push_subscriptions")).toHaveLength(3);
    await run(db, SERVICE, "select public.push_forget(array[$1])", [phone]);
    expect(await run(db, SYSTEM, "select 1 from app.push_subscriptions")).toHaveLength(0);
  });

  it("cost nothing while nobody uses them", async () => {
    await wipe();
    const c = await club();
    const m = await matchOn(c, 3);
    await run(db, user(c.owner), "update public.matches set status = 'cancelled' where id = $1", [m.matchId]);
    expect(await run(db, SYSTEM, "select 1 from app.push_queue")).toHaveLength(0);
    expect(await due()).toEqual([]);
  });
});

describe("leaving", () => {
  const join = async (teamId: string, role: string, name = "X") => { const u = await newUser(db); await run(db, SYSTEM, "insert into public.team_members (team_id, user_id, role, display_name) values ($1, $2, $3, $4)", [teamId, u, role, name]); return u; };
  const founder = async (teamId: string) => (await run<{ f: string }>(db, SYSTEM, "select created_by as f from public.teams where id = $1", [teamId]))[0].f;
  const members = async (teamId: string) => (await run<{ user_id: string }>(db, SYSTEM, "select user_id from public.team_members where team_id = $1", [teamId])).map((r) => r.user_id);

  it("a coach can leave; the only owner cannot; a founder hands over to the next owner", async () => {
    const c = await club(), coach = await join(c.teamId, "coach");
    await run(db, user(coach), "select public.leave_team($1)", [c.teamId]);
    expect(await members(c.teamId)).toEqual([c.owner]);
    await expect(run(db, user(c.owner), "select public.leave_team($1)", [c.teamId])).rejects.toThrow(/last owner/);
    await expect(run(db, user(coach), "select public.leave_team($1)", [c.teamId])).rejects.toThrow(/not allowed/);
    const second = await join(c.teamId, "owner");
    await run(db, user(c.owner), "select public.leave_team($1)", [c.teamId]);
    expect(await founder(c.teamId)).toBe(second);
    await run(db, user(second), "select public.delete_team($1)", [c.teamId]);
  });

  it("deleting an account is all or nothing", async () => {
    const alone = await club("Alone"), shared = await newTeam(db, alone.owner, "Shared"), heir = await join(shared.teamId, "owner");
    await expect(run(db, user(alone.owner), "select public.delete_account()")).rejects.toThrow(/last owner/);
    expect(await members(shared.teamId)).toContain(alone.owner); // nothing half done
    expect(await founder(shared.teamId)).toBe(alone.owner);
    await run(db, user(alone.owner), "select public.delete_team($1)", [alone.teamId]);
    await run(db, user(alone.owner), "select public.delete_account()");
    expect(await run(db, SYSTEM, "select 1 from auth.users where id = $1", [alone.owner])).toHaveLength(0);
    expect(await founder(shared.teamId)).toBe(heir);
    expect(await members(shared.teamId)).toEqual([heir]);
  });
});

describe("challenges after a no", () => {
  it("are open to others again, not to the same club twice", async () => {
    const [host, a, b] = [await club("Host"), await club("A"), await club("B")];
    const [ch] = await run<{ id: string }>(db, SERVICE, "select public.create_challenge($1, $2, '11v11', now() + interval '9 days', null, 'Park', 'any', '', 'h') as id", [host.owner, host.teamId]);
    const request = async (c: typeof a) => (await run<{ id: string }>(db, SERVICE, "select public.request_challenge($1, $2, $3, '', 'h') as id", [c.owner, ch.id, c.teamId]))[0].id;
    const first = await request(a);
    await expect(request(b)).rejects.toThrow(/unavailable/);
    await run(db, SERVICE, "select public.respond_to_challenge($1, $2, false)", [host.owner, first]);
    await expect(request(a)).rejects.toThrow(/cannot request/);
    const second = await request(b);
    const [r] = await run<{ r: { status: string } }>(db, SERVICE, "select public.respond_to_challenge($1, $2, true) as r", [host.owner, second]);
    expect(r.r.status).toBe("accepted");
    // Cancelling reaches the club that was accepted, not the one that was turned down before.
    await run(db, SERVICE, "select public.cancel_challenge($1, $2)", [host.owner, ch.id]);
    expect(await run(db, SYSTEM, "select t.name, m.status from public.matches m join public.teams t on t.id = m.team_id where m.team_id = any($1) order by 1", [[host.teamId, a.teamId, b.teamId]]))
      .toEqual([{ name: "B", status: "cancelled" }, { name: "Host", status: "cancelled" }]);
    expect(await run(db, SYSTEM, "select t.name from app.notifications n join public.teams t on t.id = n.team_id where n.payload->>'status' = 'cancelled' and n.challenge_id = $1", [ch.id])).toEqual([{ name: "B" }]);
  });
});
