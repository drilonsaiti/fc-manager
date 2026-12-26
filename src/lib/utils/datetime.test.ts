import { describe, expect, it } from "vitest";
import { formatSpan } from "@/i18n/dates";
import { toDateInput, wholeDays } from "./datetime";

describe("days away", () => {
  const now = new Date(2026, 11, 25, 18, 0);
  it("runs from midnight to the midnight after the last day", () => {
    const d = wholeDays("2026-12-27", "2027-01-03", now)!;
    expect(d.start).toEqual(new Date(2026, 11, 27));
    expect(d.end).toEqual(new Date(2027, 0, 4));
    expect(formatSpan(d.start, d.end, "en-GB")).toBe("27 Dec – 3 Jan");
  });
  it("one day is enough, also today", () => {
    const d = wholeDays("2026-12-25", "2026-12-25", now)!;
    expect(formatSpan(d.start, d.end, "de-DE")).toMatch(/^25 Dez/);
  });
  it("refuses nonsense", () => {
    expect(wholeDays("2026-12-27", "2026-12-26", now)).toBeNull();
    expect(wholeDays("2026-12-01", "2026-12-24", now)).toBeNull();
    expect(wholeDays("", "2026-12-27", now)).toBeNull();
  });
  it("fills a date field on this person's clock", () => expect(toDateInput(new Date(2027, 0, 4, 0, 5))).toBe("2027-01-04"));
});
