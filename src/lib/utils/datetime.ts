import { getLocale } from "@/i18n";
import { formatDay, formatTime } from "@/i18n/dates";

const pad = (n: number) => String(n).padStart(2, "0");

/** Value for <input type="datetime-local"> in the user's own time zone. */
export function toLocalInput(d: Date): string {
  return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}T${pad(d.getHours())}:${pad(d.getMinutes())}`;
}

export function fromLocalInput(v: string): Date | null {
  const d = new Date(v);
  return Number.isNaN(d.getTime()) ? null : d;
}

/** Next Saturday-or-later default: tomorrow at 10:00. */
export function defaultKickoff(): Date {
  const d = new Date();
  d.setDate(d.getDate() + 1);
  d.setHours(10, 0, 0, 0);
  return d;
}

export function shortDate(d: Date, locale = getLocale()): string {
  return `${formatDay(d, locale)} · ${formatTime(d)}`;
}

/** Value for <input type="date"> in the user's own time zone. */
export const toDateInput = (d: Date): string => toLocalInput(d).slice(0, 10);

/**
 * Whole days, from the first to the last one, as two moments: midnight at the start and midnight
 * after the last day, on this person's clock. Null when a date is missing, the days are the wrong
 * way round, or they are already over.
 */
export function wholeDays(from: string, to: string, now = new Date()): { start: Date; end: Date } | null {
  const read = (v: string) => { const m = v.match(/^(\d{4})-(\d{2})-(\d{2})$/); return m ? [Number(m[1]), Number(m[2]) - 1, Number(m[3])] as const : null; };
  const a = read(from), b = read(to);
  if (!a || !b) return null;
  const start = new Date(...a), end = new Date(b[0], b[1], b[2] + 1);
  return end > start && end > now ? { start, end } : null;
}
