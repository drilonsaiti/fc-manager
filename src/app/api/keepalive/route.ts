import { NextResponse } from "next/server";
import { serviceClient } from "@/lib/supabase/server";

export const dynamic = "force-dynamic";

/**
 * Touches the database so the free Supabase project is not paused for inactivity. Open to anyone,
 * so a good answer is cached for a minute: calling it in a loop does not reach the database.
 */
export async function GET() {
  try {
    const db = serviceClient();
    const { error } = await db.from("teams").select("id", { head: true }).limit(1);
    // Housekeeping while we are here: close challenges whose date has passed (ignored when the
    // discovery migrations are not installed).
    await db.rpc("expire_challenges");
    return NextResponse.json({ ok: !error }, { status: error ? 500 : 200, headers: { "Cache-Control": error ? "no-store" : "public, s-maxage=60" } });
  } catch {
    return NextResponse.json({ ok: false }, { status: 500 });
  }
}
