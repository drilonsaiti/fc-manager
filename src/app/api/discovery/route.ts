import { NextResponse, type NextRequest } from "next/server";
import { serviceClient } from "@/lib/supabase/server";
import { PUBLIC_DISCOVERY_ENABLED } from "@/lib/config/features";
import { logFailure } from "@/lib/public/log";
import { clientIp, pageNumber, visitorKey } from "@/lib/public/validate";

export const dynamic = "force-dynamic";
// Only successful answers are shared from the CDN cache; an error (e.g. a database hiccup) must not
// be served to everyone for the next 30 seconds.
const json = (body: unknown, status = 200) => NextResponse.json(body, {
  status, headers: { "Cache-Control": status === 200 ? "public, s-maxage=30, stale-while-revalidate=120" : "no-store" },
});
const DAY = 86_400_000;
const LISTS = new Set(["directory", "matches", "challenges"]);
const text = (v: string | null, max = 80) => v?.trim().slice(0, max) || null;
/** A date from the filter boxes (YYYY-MM-DD), as the start of that day or of the day after. */
const day = (v: string | null, plusDays = 0): string | null => {
  if (!v || !/^20\d{2}-\d{2}-\d{2}$/.test(v)) return null;
  const at = Date.parse(`${v}T00:00:00.000Z`);
  return Number.isFinite(at) ? new Date(at + plusDays * DAY).toISOString() : null;
};

/** Searches per visitor per minute. The page itself needs three per filter change. */
const SEARCHES_PER_MINUTE = 120;

export async function GET(req: NextRequest) {
  if (!PUBLIC_DISCOVERY_ENABLED) return json({ error: "not_found" }, 404);
  const q = req.nextUrl.searchParams;
  const action = q.get("action") ?? "";
  if (!LISTS.has(action)) return json({ error: "bad_request" }, 400);

  // These searches are open to everyone and every new search text misses the CDN cache, so each
  // visitor is limited (skipped when the address is unknown, so visitors never share one counter).
  const salt = process.env.LINK_HASH_SALT ?? process.env.PUBLIC_LINK_SALT;
  const ip = clientIp(req.headers);
  try {
    const { data, error } = await serviceClient().rpc("public_discover", {
      p_key: salt && ip ? `disc:${visitorKey(ip, salt)}` : null, p_max: SEARCHES_PER_MINUTE,
      p_kind: action,
      p_query: text(q.get("q")), p_format: text(q.get("format"), 16),
      p_area: text(q.get("area")), p_level: text(q.get("level"), 24),
      p_from: day(q.get("from")) ?? new Date().toISOString(),
      p_to: day(q.get("to"), 1) ?? new Date(Date.now() + 90 * DAY).toISOString(),
      p_limit: pageNumber(q.get("limit"), 30, 1, 100), p_offset: pageNumber(q.get("offset"), 0, 0, 5000),
    });
    if (error) { logFailure(`discovery ${action}`, error); return json({ error: "server" }, 500); }
    const result = data as { limited?: boolean; data?: unknown[] };
    if (result.limited) return json({ error: "rate_limited" }, 429);
    return json({ data: result.data ?? [] });
  } catch (e) {
    logFailure(`discovery ${action}`, e);
    return json({ error: "server" }, 500);
  }
}
