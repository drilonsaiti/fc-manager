export const MAX_REPEAT = 60;

/**
 * Every date from `first` until the last day (inclusive) that falls on one of the weekdays
 * (0 = Sunday), at the same time on the clock: 19:30 stays 19:30 when summer time begins or ends.
 * The first date is always included, even if its weekday is not ticked.
 */
export function repeatDates(first: Date, weekdays: number[], until: Date, max = MAX_REPEAT): Date[] {
  const out = [first];
  const last = new Date(until.getFullYear(), until.getMonth(), until.getDate(), 23, 59, 59);
  for (let i = 1; out.length < max; i++) {
    const d = new Date(first.getFullYear(), first.getMonth(), first.getDate() + i, first.getHours(), first.getMinutes());
    if (d > last || i > 400) break;
    if (weekdays.includes(d.getDay())) out.push(d);
  }
  return out;
}

/**
 * New times for "this and all later ones" after one training was changed: every date moves by the
 * same number of days and gets the new time on the clock.
 */
export function shiftDates(from: Date, to: Date, dates: Date[]): Date[] {
  const day = (d: Date) => Date.UTC(d.getFullYear(), d.getMonth(), d.getDate()) / 86_400_000;
  const days = day(to) - day(from);
  return dates.map((d) => new Date(d.getFullYear(), d.getMonth(), d.getDate() + days, to.getHours(), to.getMinutes()));
}
