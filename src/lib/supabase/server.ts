import { createClient, type SupabaseClient } from "@supabase/supabase-js";
import type { NextRequest } from "next/server";

const stateless = { auth: { persistSession: false, autoRefreshToken: false, detectSessionInUrl: false } } as const;

// One client per server instance. Neither keeps a session or any per-user state, so they are safe
// to share between requests, and building them again for every request was wasted time.
let service: SupabaseClient | null = null;
let verifier: SupabaseClient | null = null;

/**
 * Server-only client with the service-role key. It bypasses RLS, so it must never be
 * imported from a client component. Only server routes use it to call narrowly scoped
 * public_* functions after validating any coach's bearer token.
 */
export function serviceClient(): SupabaseClient {
  if (service) return service;
  if (typeof window !== "undefined") throw new Error("serviceClient is server-only");
  const url = process.env.NEXT_PUBLIC_SUPABASE_URL;
  const key = process.env.SUPABASE_SERVICE_ROLE_KEY;
  if (!url || !key) throw new Error("Server is missing SUPABASE_SERVICE_ROLE_KEY");
  service = createClient(url, key, stateless);
  return service;
}

/**
 * Resolve the bearer token to a verified Supabase user before a service-role RPC.
 * With asymmetric signing keys (the default for new Supabase projects) the signature is checked
 * here, without a network request; with the older shared secret the library asks Supabase Auth.
 */
export async function requestActor(req: NextRequest): Promise<string | null> {
  const token = req.headers.get("authorization")?.match(/^Bearer\s+([\w-]+\.[\w-]+\.[\w-]+)$/i)?.[1];
  const url = process.env.NEXT_PUBLIC_SUPABASE_URL;
  const key = process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY;
  if (!token || !url || !key) return null;
  verifier ??= createClient(url, key, stateless);
  try {
    const { data, error } = await verifier.auth.getClaims(token);
    const claims = data?.claims;
    // Only a signed-in person's token counts: the public anon key is a valid JWT as well.
    if (error || !claims || claims.role !== "authenticated" || typeof claims.sub !== "string") return null;
    return claims.sub;
  } catch {
    return null; // not a JWT at all
  }
}
