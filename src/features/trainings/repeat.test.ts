import { describe, expect, it } from "vitest";
import { MAX_REPEAT, repeatDates, shiftDates } from "./repeat";

const show = (d: Date) => `${d.getFullYear()}-${d.getMonth() + 1}-${d.getDate()} ${d.getHours()}:${String(d.getMinutes()).padStart(2, "0")}`;

describe("repeating trainings", () => {
  it("every Tuesday and Thursday until the last day", () => {
    const first = new Date(2027, 0, 5, 19, 30); // a Tuesday
    expect(repeatDates(first, [2, 4], new Date(2027, 0, 14)).map(show)).toEqual(["2027-1-5 19:30", "2027-1-7 19:30", "2027-1-12 19:30", "2027-1-14 19:30"]);
  });
  it("keeps the time on the clock across both changes of the year", () => {
    const all = repeatDates(new Date(2027, 2, 2, 19, 30), [2], new Date(2027, 11, 1));
    expect(new Set(all.map((d) => `${d.getHours()}:${d.getMinutes()}`))).toEqual(new Set(["19:30"]));
    expect(new Set(all.map((d) => d.getDay()))).toEqual(new Set([2]));
  });
  it("always has the first one, never more than the limit", () => {
    expect(repeatDates(new Date(2027, 0, 5, 19, 0), [], new Date(2027, 5, 1))).toHaveLength(1);
    expect(repeatDates(new Date(2027, 0, 5, 19, 0), [2], new Date(2026, 5, 1))).toHaveLength(1);
    expect(repeatDates(new Date(2027, 0, 5, 19, 0), [0, 1, 2, 3, 4, 5, 6], new Date(2029, 0, 1))).toHaveLength(MAX_REPEAT);
  });
  it("moves a whole series by days and to the new time", () => {
    const later = [new Date(2027, 0, 12, 19, 30), new Date(2027, 2, 30, 19, 30)];
    expect(shiftDates(new Date(2027, 0, 5, 19, 30), new Date(2027, 0, 6, 20, 0), later).map(show)).toEqual(["2027-1-13 20:00", "2027-3-31 20:00"]);
  });
});
