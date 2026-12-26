import { NextResponse, after, type NextRequest } from "next/server";
import { serviceClient } from "@/lib/supabase/server";
import { logFailure } from "@/lib/public/log";
import { deliverDue, vapid } from "@/lib/push/send";
import { clientIp, isCode, isToken, originAllowed, validateSubmission, visitorKey } from "@/lib/public/validate";

export const dynamic = "force-dynamic";

const noStore = { "Cache-Control": "no-store" };
const json = (body: unknown, status = 200) => NextResponse.json(body, { status, headers: noStore });

/**
 * The event behind a public link: title, time, place and the squad's names. Nothing private.
 * A personal code comes in the x-player-code header, not in the address: addresses end up in access
 * logs, headers do not. Those requests use ?personal=1 so the CDN never mixes the two answers up.
 */
export async function GET(req: NextRequest, { params }: { params: Promise<{ token: string }> }) {
  const { token } = await params;
  if (!isToken(token)) return json({ error: "not_found" }, 404);
  // ?p= is still read for pages that were already open when this version was deployed.
  const code = req.headers.get("x-player-code") ?? req.nextUrl.searchParams.get("p");
  if (code !== null && !isCode(code)) return json({ error: "not_found" }, 404);
  const personal = code !== null || req.nextUrl.searchParams.has("personal");
  try {
    const { data, error } = await serviceClient().rpc("public_get_event", { p_token: token, p_code: code });
    if (error) { logFailure("public_get_event", error); return json({ error: "server" }, 500); }
    if (!data) return json({ error: "not_found" }, 404);
    // The generic link is the same for everyone, so a short shared cache absorbs the burst when it lands
    // in a group chat. A personal link carries a secret and is never cached.
    return NextResponse.json(data, { headers: { "Cache-Control": personal ? "no-store" : "public, s-maxage=10, stale-while-revalidate=30" } });
  } catch (e) {
    logFailure("public link", e);
    return json({ error: "server" }, 500);
  }
}

/**
 * A player answers. Layers, cheapest first:
 *  1. same-origin check, 2. shape check, 3. honeypot + time trap (bots get a fake success),
 *  4. database: roster membership, open/closed and per-device / per-link rate limits.
 */
export async function POST(req: NextRequest, { params }: { params: Promise<{ token: string }> }) {
  const { token } = await params;

  if (!originAllowed(req.headers.get("origin"), req.headers.get("host"))) return json({ error: "forbidden" }, 403);

  let body: unknown;
  try { body = await req.json(); } catch { return json({ error: "bad_request" }, 400); }

  const verdict = validateSubmission(token, body);
  if (verdict.kind === "invalid") return json({ error: "bad_request" }, 400);
  if (verdict.kind === "bot") return json({ ok: true }); // look successful, write nothing

  const salt = process.env.LINK_HASH_SALT ?? process.env.PUBLIC_LINK_SALT; // old name still works
  if (!salt) { logFailure("public answer", new Error("LINK_HASH_SALT is not set")); return json({ error: "server" }, 500); }

  try {
    const { data, error } = await serviceClient().rpc("public_submit_response", {
      p_token: verdict.token,
      p_player: verdict.playerId,
      p_status: verdict.status,
      p_client: visitorKey(clientIp(req.headers), salt),
      p_code: verdict.code,
    });
    if (error) { logFailure("public_submit_response", error); return json({ error: "server" }, 500); }
    const result = data as { ok?: boolean; error?: string };
    if (result.ok) {
      // Somebody who had said yes drops out: tell the coach now, after the player has their answer.
      if (verdict.status !== "yes" && vapid()) after(() => deliverDue());
      return json({ ok: true });
    }
    switch (result.error) {
      case "bad_player": case "bad_status": return json({ error: "bad_request" }, 400);
      case "closed": return json({ error: "closed" }, 409);
      case "rate_limited": return json({ error: "rate_limited" }, 429);
      case "not_found": return json({ error: "not_found" }, 404);
      default: return json({ error: "server" }, 500);
    }
  } catch (e) {
    logFailure("public answer", e);
    return json({ error: "server" }, 500);
  }
}
