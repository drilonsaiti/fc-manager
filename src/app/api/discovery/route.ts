import { NextResponse, type NextRequest } from "next/server";
import { serviceClient } from "@/lib/supabase/server";
import { PUBLIC_DISCOVERY_ENABLED } from "@/lib/config/features";
import { clientIp, pageNumber, visitorKey } from "@/lib/public/validate";

export const dynamic = "force-dynamic";
// Only successful answers are shared from the CDN cache; an error (e.g. a database hiccup) must not
// be served to everyone for the next 30 seconds.
const json = (body: unknown, status = 200) => NextResponse.json(body, {
  status, headers: { "Cache-Control": status === 200 ? "public, s-maxage=30, stale-while-revalidate=120" : "no-store" },
});
const text = (v: string | null, max = 80) => v?.trim().slice(0, max) || null;
const date = (v: string | null) => v && Number.isFinite(Date.parse(v)) ? new Date(v).toISOString() : null;
const dateEnd = (v: string | null) => {
  if (v && /^\d{4}-\d{2}-\d{2}$/.test(v)) {
    const end = new Date(`${v}T00:00:00.000Z`);
    end.setUTCDate(end.getUTCDate() + 1);
    return end.toISOString();
  }
  return date(v);
};

/** Searches per visitor per minute. The page itself needs three per filter change. */
const SEARCHES_PER_MINUTE = 120;

export async function GET(req: NextRequest) {
  if (!PUBLIC_DISCOVERY_ENABLED) return json({ error: "not_found" }, 404);
  const q = req.nextUrl.searchParams;
  const action = q.get("action");
  const db = serviceClient();

  // These searches are open to everyone and every new search text misses the CDN cache, so one
  // script could keep the database busy. Limit each visitor (skipped when the address is unknown,
  // so that visitors never share one bucket).
  const salt = process.env.LINK_HASH_SALT ?? process.env.PUBLIC_LINK_SALT;
  const ip = clientIp(req.headers);
  if (salt && ip) {
    const { data: allowed, error } = await db.rpc("public_rate_ok", {
      p_key: `disc:${visitorKey(ip, salt)}`, p_max: SEARCHES_PER_MINUTE, p_window_seconds: 60,
    });
    if (!error && allowed === false) return json({ error: "rate_limited" }, 429);
  }

  const limit = pageNumber(q.get("limit"), 30, 1, 100);
  const offset = pageNumber(q.get("offset"), 0, 0, 5000);
  let result;
  if (action === "directory") {
    result = await db.rpc("public_team_directory", {
      p_query: text(q.get("q")), p_format: text(q.get("format"), 16),
      p_area: text(q.get("area")), p_level: text(q.get("level"), 24),
      p_limit: limit, p_offset: offset,
    });
  } else if (action === "challenges") {
    result = await db.rpc("search_open_challenges", {
      p_format: text(q.get("format"), 16), p_area: text(q.get("area")),
      p_query: text(q.get("q")),
      p_from: date(q.get("from")) ?? new Date().toISOString(),
      p_to: dateEnd(q.get("to")) ?? new Date(Date.now() + 90 * 86400000).toISOString(),
      p_level: text(q.get("level"), 24),
      p_limit: limit, p_offset: offset,
    });
  } else if (action === "matches") {
    result = await db.rpc("search_upcoming_matches", {
      p_format: text(q.get("format"), 16), p_area: text(q.get("area")),
      p_query: text(q.get("q")),
      p_from: date(q.get("from")) ?? new Date().toISOString(),
      p_to: dateEnd(q.get("to")) ?? new Date(Date.now() + 90 * 86400000).toISOString(),
      p_limit: limit, p_offset: offset,
    });
  } else if (action === "profile") {
    const slug = text(q.get("slug"), 80);
    if (!slug) return json({ error: "not_found" }, 404);
    result = await db.rpc("public_team_profile", { p_slug: slug });
    if (result.data == null) return json({ error: "not_found" }, 404);
  } else if (action === "schedule") {
    const slug = text(q.get("slug"), 80);
    if (!slug) return json({ error: "not_found" }, 404);
    result = await db.rpc("public_team_schedule", {
      p_slug: slug, p_from: date(q.get("from")) ?? new Date().toISOString(),
      p_to: date(q.get("to")) ?? new Date(Date.now() + 90 * 86400000).toISOString(),
    });
  } else return json({ error: "bad_request" }, 400);
  if (result.error) return json({ error: "server" }, 500);
  return json({ data: result.data });
}
