import { formatDay, formatTime } from "@/i18n/dates";
import { LOCALES, say, serverLang, trainingName } from "@/lib/public/words";

/** One reminder for one device, as public.push_due() returns it. */
export interface DuePush {
  endpoint: string; p256dh: string; auth: string; lang: string; timeZone: string;
  kind: "new" | "ask" | "soon" | "moved" | "cancelled" | "dropout"; coach: boolean; team: string;
  payload: { event: "match" | "training"; id: string; opponent?: string; kind?: string | null; startsAt: string; place?: string; player?: string; answer?: string };
}

export interface PushMessage { title: string; body: string; url: string; tag: string }

/** The clock on the wall in that time zone, as a Date whose local parts read correctly here. */
export function wallClock(iso: string, timeZone: string): Date {
  const d = new Date(iso);
  try {
    const part = Object.fromEntries(new Intl.DateTimeFormat("en-GB", { timeZone, year: "numeric", month: "numeric", day: "numeric", hour: "numeric", minute: "numeric", hourCycle: "h23" })
      .formatToParts(d).map((p) => [p.type, Number(p.value)]));
    return new Date(part.year, part.month - 1, part.day, part.hour, part.minute);
  } catch { return d; }
}

export function buildMessage(p: DuePush): PushMessage {
  const lang = serverLang(p.lang), e = p.payload, match = e.event === "match";
  const name = match ? `${p.team} – ${e.opponent ?? ""}` : `${p.team}: ${trainingName(lang, e.kind ?? null)}`;
  const at = wallClock(e.startsAt, p.timeZone);
  const when = [`${formatDay(at, LOCALES[lang])}, ${formatTime(at)}`, e.place].filter(Boolean).join(", ");
  const title = p.kind === "dropout"
    ? say(lang, e.answer === "maybe" ? "push.dropoutMaybe" : "push.dropout", { player: e.player ?? "" })
    : p.kind === "ask" ? say(lang, match ? "push.ask" : "push.askTraining")
    : say(lang, ({ new: "push.new", soon: "push.soon", moved: "push.moved", cancelled: "push.cancelled" } as const)[p.kind], { event: name });
  const ask = p.kind === "ask" || p.kind === "new" || p.kind === "moved";
  const lines = p.kind === "ask" || p.kind === "dropout" ? [name, when] : [when];
  if (ask && !p.coach) lines.push(say(lang, "push.tap"));
  return { title, body: lines.join("\n"), url: p.coach && match ? `/matches/${e.id}` : p.coach ? "/trainings" : "/me", tag: `${e.event}-${e.id}` };
}
