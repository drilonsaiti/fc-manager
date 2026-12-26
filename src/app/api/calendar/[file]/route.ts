import type { NextRequest } from "next/server";
import { serviceClient } from "@/lib/supabase/server";
import { logFailure } from "@/lib/public/log";
import { buildCalendar, type CalendarEvent } from "@/lib/public/ics";
import { serverLang } from "@/lib/public/words";
import { clientIp, isToken, visitorKey } from "@/lib/public/validate";

export const dynamic = "force-dynamic";

const text = (body: string, status: number) => new Response(body, { status, headers: { "Content-Type": "text/plain; charset=utf-8", "Cache-Control": "no-store" } });

/**
 * /api/calendar/<token>.ics: the address a calendar app subscribes to. The token only opens dates
 * and places, for one club or one player. Calendar apps cannot send headers, so it has to be here.
 */
export async function GET(req: NextRequest, { params }: { params: Promise<{ file: string }> }) {
  const token = (await params).file.replace(/\.ics$/, "");
  if (!isToken(token)) return text("Not found", 404);
  const salt = process.env.LINK_HASH_SALT ?? process.env.PUBLIC_LINK_SALT;
  if (!salt) { logFailure("calendar", new Error("LINK_HASH_SALT is not set")); return text("Unavailable", 500); }
  try {
    const { data, error } = await serviceClient().rpc("public_calendar", { p_token: token, p_client: visitorKey(clientIp(req.headers), salt) });
    if (error) { logFailure("public_calendar", error); return text("Unavailable", 500); }
    const cal = data as { team: string; events: CalendarEvent[]; error?: string } | null;
    if (!cal) return text("Not found", 404);
    if (cal.error) return text("Too many requests", 429);
    return new Response(buildCalendar(cal.team, cal.events, serverLang(req.nextUrl.searchParams.get("lang"))), {
      headers: { "Content-Type": "text/calendar; charset=utf-8", "Content-Disposition": 'inline; filename="fc-manager.ics"', "Cache-Control": "private, max-age=900" },
    });
  } catch (e) {
    logFailure("calendar", e);
    return text("Unavailable", 500);
  }
}
