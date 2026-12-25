import { describe, expect, it } from "vitest";
import { dayParts, formatDay, formatTime } from "./dates";

const d = new Date(2026, 9, 6, 16, 5); // Tuesday 6 October 2026
describe("dates", () => {
  it("writes days and months in each language", () => {
    expect(formatDay(d, "en-GB")).toBe("Tue, 6 Oct");
    expect(formatDay(d, "sq-AL")).toBe("mar, 6 tet");
    expect(formatDay(d, "mk-MK")).toBe("вто, 6 окт");
    expect(formatDay(d, "sq-AL", { weekday: "long", month: "long" })).toBe("e martë 6 tetor");
    expect(formatDay(d, "mk-MK", { weekday: "long", month: "long", year: true })).toBe("вторник 6 октомври 2026");
  });
  it("splits a date for the calendar leaf", () => {
    expect(dayParts(d, "en-GB")).toEqual({ weekday: "Tue", day: 6, month: "Oct" });
    expect(dayParts(d, "mk-MK")).toEqual({ weekday: "вто", day: 6, month: "окт" });
  });
  it("uses 24-hour time", () => expect(formatTime(d)).toBe("16:05"));
});
