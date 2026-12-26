import { NextResponse, type NextRequest } from "next/server";
import { serviceClient } from "@/lib/supabase/server";
import { logFailure } from "@/lib/public/log";
import { readSubscription, vapid } from "@/lib/push/send";
import { clientIp, isCode, originAllowed, visitorKey } from "@/lib/public/validate";

export const dynamic = "force-dynamic";

const json = (body: unknown, status = 200) => NextResponse.json(body, { status, headers: { "Cache-Control": "no-store" } });
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const STATUS: Record<string, number> = { not_found: 404, rate_limited: 429, invalid: 400 };

/** The private code (header, so it stays out of access logs) and a hashed key for rate limits. */
function visitor(req: NextRequest): { code: string; client: string } | NextResponse {
  const code = req.headers.get("x-player-code");
  if (!code || !isCode(code)) return json({ error: "not_found" }, 404);
  const salt = process.env.LINK_HASH_SALT ?? process.env.PUBLIC_LINK_SALT;
  if (!salt) { logFailure("player page", new Error("LINK_HASH_SALT is not set")); return json({ error: "server" }, 500); }
  return { code, client: visitorKey(clientIp(req.headers), salt) };
}

async function call(name: string, args: Record<string, unknown>) {
  try {
    const { data, error } = await serviceClient().rpc(name, args);
    if (error) { logFailure(name, error); return json({ error: "server" }, 500); }
    const problem = (data as { error?: string } | null)?.error;
    return problem ? json({ error: problem }, STATUS[problem] ?? 500) : json(data);
  } catch (e) {
    logFailure(name, e);
    return json({ error: "server" }, 500);
  }
}

/** Everything on the player's own page. */
export async function GET(req: NextRequest) {
  const v = visitor(req);
  return v instanceof NextResponse ? v : call("public_player_home", { p_code: v.code, p_client: v.client });
}

/** Absences and reminders. Answers to matches and trainings go through /api/public/<token> as before. */
export async function POST(req: NextRequest) {
  if (!originAllowed(req.headers.get("origin"), req.headers.get("host"))) return json({ error: "forbidden" }, 403);
  const v = visitor(req);
  if (v instanceof NextResponse) return v;
  let b: Record<string, unknown>;
  try { b = (await req.json()) as Record<string, unknown>; } catch { return json({ error: "bad_request" }, 400); }
  const date = (x: unknown): x is string => typeof x === "string" && x.length <= 40 && Number.isFinite(Date.parse(x));
  switch (b?.action) {
    case "away":
      if (!date(b.from) || !date(b.to) || (b.note != null && (typeof b.note !== "string" || b.note.length > 80))) return json({ error: "bad_request" }, 400);
      return call("public_add_absence", { p_code: v.code, p_from: b.from, p_to: b.to, p_note: b.note ?? "", p_client: v.client });
    case "back":
      if (typeof b.id !== "string" || !UUID.test(b.id)) return json({ error: "bad_request" }, 400);
      return call("public_remove_absence", { p_code: v.code, p_absence: b.id, p_client: v.client });
    case "remind": {
      const s = readSubscription(b.subscription);
      if (!s || !vapid()) return json({ error: "bad_request" }, 400);
      return call("public_push_subscribe", {
        p_code: v.code, p_endpoint: s.endpoint, p_p256dh: s.p256dh, p_auth: s.auth,
        p_lang: String(b.lang ?? "en").slice(0, 5), p_zone: String(b.timeZone ?? "").slice(0, 60), p_client: v.client,
      });
    }
    case "quiet":
      if (typeof b.endpoint !== "string") return json({ error: "bad_request" }, 400);
      return call("push_forget", { p_endpoints: [b.endpoint] });
    default: return json({ error: "bad_request" }, 400);
  }
}
