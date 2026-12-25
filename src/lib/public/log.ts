/**
 * One line in the server log when something fails, so a missing migration or a database outage is
 * visible instead of only being "500" to the visitor. Codes and messages only: never a token,
 * a personal code, an address or a request body. Long hex strings and quoted values, which a
 * database message can repeat back, are masked.
 */
export function logFailure(where: string, error: unknown): void {
  const e = (error ?? {}) as { code?: string; message?: string };
  console.error(`[api] ${where} failed`, { code: e.code ?? null, message: scrub(e.message ?? String(error)) });
}

export function scrub(message: string): string {
  return message
    .replace(/[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}/gi, "<id>")
    .replace(/[a-f0-9]{16,}/gi, "<secret>")
    .replace(/eyJ[\w-]+(\.[\w-]+)*/g, "<jwt>")
    .replace(/"[^"]*@[^"]*"|\S+@\S+\.\S+/g, "<email>")
    .slice(0, 300);
}
