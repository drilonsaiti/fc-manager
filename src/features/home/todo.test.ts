import { describe, expect, it } from "vitest";
import { buildTodo, type TodoInput } from "./todo";
import type { Match, Training } from "@/types";

const now = new Date(2026, 11, 25, 18).getTime(), H = 3600_000;
const match = (hours: number, over: Partial<Match> = {}): Match => ({
  id: `m${hours}`, teamId: "t", seasonId: "s", opponent: `Opp ${hours}`, kickoff: new Date(now + hours * H), venue: "", competition: "league", isHome: true, status: "scheduled",
  durationMinutes: 90, format: "11v11", isPublic: false, startedAt: null, ourScore: null, theirScore: null, notes: null, shareToken: "x", responsesOpen: true, ...over,
});
const training = (hours: number): Training => ({ id: `t${hours}`, teamId: "t", seasonId: "s", startsAt: new Date(now + hours * H), location: "", kind: null, notes: null, shareToken: "x", responsesOpen: true, seriesId: null });
const seen = { homeSeenAt: new Date() }, unseen = { homeSeenAt: null };
const base: TodoInput = { now, matches: [], trainings: [], squad: [seen, unseen], unanswered: 0, hasLineup: true, lastTraining: null };
const kinds = (over: Partial<TodoInput>) => buildTodo({ ...base, ...over }).map((x) => x.kind);

describe("what a coach should not forget", () => {
  it("is empty for a club that is up to date", () => {
    expect(kinds({ matches: [match(30), match(-48, { status: "final" }), match(-24, { status: "cancelled" })], trainings: [training(5), training(-24)], lastTraining: { yes: 8, attended: 7 } })).toEqual([]);
  });
  it("asks for the result of a match that is over, not of one being played now", () => {
    expect(kinds({ matches: [match(-26)] })).toEqual(["result"]);
    expect(kinds({ matches: [match(-1)] })).toEqual([]);
  });
  it("notices a match nobody finished", () => {
    expect(kinds({ matches: [match(-6, { status: "live", startedAt: new Date(now - 6 * H) })] })).toEqual(["live"]);
    expect(kinds({ matches: [match(-2, { status: "live", startedAt: new Date(now - 2 * H) })] })).toEqual([]);
  });
  it("counts missing answers and the lineup only when the match is near", () => {
    expect(kinds({ matches: [match(30)], unanswered: 5, hasLineup: false })).toEqual(["answers", "lineup"]);
    expect(kinds({ matches: [match(72)], unanswered: 5, hasLineup: false })).toEqual(["answers"]);
    expect(kinds({ matches: [match(24 * 10)], unanswered: 5, hasLineup: false })).toEqual([]);
    expect(kinds({ matches: [match(30, { responsesOpen: false })], unanswered: 5, hasLineup: null })).toEqual([]);
  });
  it("asks who came to the last training while people still remember", () => {
    expect(kinds({ trainings: [training(-20)], lastTraining: { yes: 9, attended: 0 } })).toEqual(["attendance"]);
    expect(kinds({ trainings: [training(-20)], lastTraining: { yes: 0, attended: 0 } })).toEqual([]);
    expect(kinds({ trainings: [training(-7 * 24)], lastTraining: { yes: 9, attended: 0 } })).toEqual([]);
  });
  it("suggests the player pages until the first player opened one", () => {
    expect(kinds({ squad: [unseen, unseen] })).toEqual(["pages"]);
    expect(kinds({ squad: [] })).toEqual([]);
  });
  it("puts the oldest first and stays short", () => {
    const old = [-24 * 9, -24 * 2, -24 * 5, -24 * 16, -24 * 23, -24 * 30].map((h) => match(h));
    const list = buildTodo({ ...base, matches: old, squad: [unseen] });
    expect(list).toHaveLength(5);
    expect(list[0]).toMatchObject({ kind: "result", match: { opponent: `Opp ${-24 * 30}` } });
  });
});
