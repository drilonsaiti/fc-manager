import { say, trainingName } from "./words";

export interface CalendarEvent {
  event: "match" | "training"; id: string; opponent: string | null; kind: string | null; isHome: boolean | null;
  startsAt: string; minutes: number; place: string; cancelled: boolean; ourScore: number | null; theirScore: number | null;
}

const utc = (d: Date) => d.toISOString().replace(/[-:]/g, "").replace(/\.\d{3}/, "");
const escape = (s: string) => s.replace(/[\u0000-\u0008\u000b-\u001f]/g, "").replace(/\\/g, "\\\\").replace(/\r?\n/g, "\\n").replace(/;/g, "\\;").replace(/,/g, "\\,");

/** The format allows 75 bytes per line; longer ones continue on the next line after a space. */
function fold(line: string): string {
  const out: string[] = [];
  let part = "", size = 0;
  for (const ch of line) {
    const bytes = Buffer.byteLength(ch);
    if (size + bytes > (out.length ? 74 : 75)) { out.push(part); part = ""; size = 0; }
    part += ch; size += bytes;
  }
  return [...out, part].join("\r\n ");
}

/**
 * An iCalendar file (RFC 5545). Each entry keeps the same UID for good, so a match that is moved or
 * cancelled changes in people's calendars instead of appearing twice.
 */
export function buildCalendar(team: string, events: CalendarEvent[], lang: string, now = new Date()): string {
  const lines = ["BEGIN:VCALENDAR", "VERSION:2.0", "PRODID:-//FC Manager//Calendar//EN", "CALSCALE:GREGORIAN", "METHOD:PUBLISH",
    `X-WR-CALNAME:${escape(team)}`, "REFRESH-INTERVAL;VALUE=DURATION:PT4H", "X-PUBLISHED-TTL:PT4H"];
  for (const e of events) {
    const start = new Date(e.startsAt);
    if (Number.isNaN(start.getTime())) continue;
    const name = e.event === "match"
      ? (e.isHome === false ? `${e.opponent} – ${team}` : `${team} – ${e.opponent}`)
      : `${team}: ${trainingName(lang, e.kind)}`;
    const score = e.ourScore != null && e.theirScore != null ? ` ${e.isHome === false ? `${e.theirScore}:${e.ourScore}` : `${e.ourScore}:${e.theirScore}`}` : "";
    lines.push("BEGIN:VEVENT", `UID:${e.event}-${e.id}@fc-manager`, `DTSTAMP:${utc(now)}`, `DTSTART:${utc(start)}`,
      `DTEND:${utc(new Date(start.getTime() + e.minutes * 60_000))}`,
      `SUMMARY:${escape(`${e.cancelled ? `${say(lang, "c.cancelled")}: ` : ""}${name}${score}`)}`);
    if (e.place) lines.push(`LOCATION:${escape(e.place)}`);
    lines.push(`STATUS:${e.cancelled ? "CANCELLED" : "CONFIRMED"}`);
    // Two hours' notice on calendars that show alarms from a subscription.
    if (!e.cancelled && start > now) lines.push("BEGIN:VALARM", "ACTION:DISPLAY", `DESCRIPTION:${escape(name)}`, "TRIGGER:-PT2H", "END:VALARM");
    lines.push("END:VEVENT");
  }
  return [...lines, "END:VCALENDAR"].map(fold).join("\r\n") + "\r\n";
}
