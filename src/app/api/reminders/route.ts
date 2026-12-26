import { createHash, timingSafeEqual } from "node:crypto";
import { NextResponse, type NextRequest } from "next/server";
import { requestActor, serviceClient } from "@/lib/supabase/server";
import { logFailure } from "@/lib/public/log";
import { originAllowed } from "@/lib/public/validate";
import { deliverDue, readSubscription, vapid } from "@/lib/push/send";

export const dynamic = "force-dynamic";

const json = (body: unknown, status = 200) => NextResponse.json(body, { status, headers: { "Cache-Control": "no-store" } });
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

/** The scheduled job (GitHub Actions, or Vercel Cron) proves itself with CRON_SECRET. */
function isSchedule(req: NextRequest): boolean {
  const secret = process.env.CRON_SECRET;
  if (!secret) return false;
  const digest = (s: string) => createHash("sha256").update(s).digest();
  return timingSafeEqual(digest(req.headers.get("authorization") ?? ""), digest(`Bearer ${secret}`));
}

/** Sends the reminders that are due. Called about once an hour. */
export async function GET(req: NextRequest) {
  if (!isSchedule(req)) return json({ error: "unauthorized" }, 401);
  return json({ ok: true, on: vapid() !== null, sent: await deliverDue() });
}

/** From the app: a coach switches reminders on or off, or a change (match moved) has to go out now. */
export async function POST(req: NextRequest) {
  if (!originAllowed(req.headers.get("origin"), req.headers.get("host"))) return json({ error: "forbidden" }, 403);
  const actor = await requestActor(req);
  if (!actor) return json({ error: "unauthorized" }, 401);
  let b: Record<string, unknown>;
  try { b = (await req.json()) as Record<string, unknown>; } catch { return json({ error: "bad_request" }, 400); }
  const db = serviceClient();
  if (b?.action === "now") {
    const { data: allowed } = await db.rpc("public_rate_ok", { p_key: `remind-now:${actor}`, p_max: 20, p_window_seconds: 60 });
    return json({ ok: true, sent: allowed ? await deliverDue() : 0 });
  }
  if (b?.action === "remind") {
    const s = readSubscription(b.subscription);
    if (!s || !vapid() || typeof b.teamId !== "string" || !UUID.test(b.teamId)) return json({ error: "bad_request" }, 400);
    const { error } = await db.rpc("coach_push_subscribe", {
      p_actor: actor, p_team: b.teamId, p_endpoint: s.endpoint, p_p256dh: s.p256dh, p_auth: s.auth,
      p_lang: String(b.lang ?? "en").slice(0, 5), p_zone: String(b.timeZone ?? "").slice(0, 60),
    });
    if (!error) return json({ ok: true });
    if (error.code === "42501") return json({ error: "not_allowed" }, 403);
    logFailure("coach_push_subscribe", error);
    return json({ error: "server" }, 500);
  }
  if (b?.action === "quiet" && typeof b.endpoint === "string") {
    const { error } = await db.rpc("push_forget", { p_endpoints: [b.endpoint] });
    return error ? json({ error: "server" }, 500) : json({ ok: true });
  }
  return json({ error: "bad_request" }, 400);
}
