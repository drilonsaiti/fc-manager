import { describe, expect, it } from "vitest";
import { buildCalendar, type CalendarEvent } from "./ics";

const event = (over: Partial<CalendarEvent> = {}): CalendarEvent => ({
  event: "match", id: "m1", opponent: "Vardar", kind: null, isHome: true, startsAt: "2027-01-09T15:00:00Z", minutes: 105, place: "City pitch", cancelled: false, ourScore: null, theirScore: null, ...over,
});
const now = new Date("2027-01-01T00:00:00Z");
const unfold = (s: string) => s.replace(/\r\n /g, "").split("\r\n");

describe("calendar file", () => {
  it("has the match with start, end, place and a stable id", () => {
    const l = unfold(buildCalendar("FC Treska", [event()], "en", now));
    expect(l[0]).toBe("BEGIN:VCALENDAR"); expect(l.at(-2)).toBe("END:VCALENDAR");
    expect(l).toEqual(expect.arrayContaining(["UID:match-m1@fc-manager", "DTSTART:20270109T150000Z", "DTEND:20270109T164500Z", "SUMMARY:FC Treska – Vardar", "LOCATION:City pitch", "STATUS:CONFIRMED", "TRIGGER:-PT2H"]));
  });
  it("shows away games, results, trainings and cancellations in the chosen language", () => {
    const l = unfold(buildCalendar("FC Treska", [
      event({ isHome: false, ourScore: 3, theirScore: 1, startsAt: "2026-12-01T15:00:00Z" }), event({ id: "m2", cancelled: true }), event({ event: "training", id: "t1", opponent: null, kind: "tactical", isHome: null }),
    ], "de", now));
    expect(l.filter((x) => x.startsWith("SUMMARY"))).toEqual(["SUMMARY:Vardar – FC Treska 1:3", "SUMMARY:Abgesagt: FC Treska – Vardar", expect.stringMatching(/^SUMMARY:FC Treska: Training: /)]);
    expect(l).toContain("STATUS:CANCELLED");
    expect(l.filter((x) => x === "BEGIN:VALARM")).toHaveLength(1);
  });
  it("cannot be broken by what people type", () => {
    const text = buildCalendar("A;B,C\\D", [event({ opponent: "X\r\nEND:VCALENDAR\r\nBEGIN:VEVENT", place: "Ѓорче Петров, спортски центар „Траектана“ – терен број 3, влез од североисточната страна" })], "mk", now);
    expect(unfold(text).filter((x) => x === "END:VCALENDAR")).toHaveLength(1);
    expect(unfold(text)).toContain("X-WR-CALNAME:A\\;B\\,C\\\\D");
    for (const line of text.split("\r\n")) expect(Buffer.byteLength(line)).toBeLessThanOrEqual(75);
    expect(unfold(text).find((x) => x.startsWith("LOCATION"))).toContain("североисточната страна");
  });
  it("is valid with nothing in it", () => expect(unfold(buildCalendar("X", [], "en", now)).filter(Boolean).at(-1)).toBe("END:VCALENDAR"));
});
