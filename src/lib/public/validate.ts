import { createHash } from "node:crypto";

export const MIN_ELAPSED_MS = 600;
const MAX_ELAPSED_MS = 7 * 24 * 3600 * 1000;
const TOKEN = /^[a-f0-9]{32}$/;
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const CODE = /^[a-f0-9]{20}$/;
const STATUSES = ["yes", "maybe", "no"] as const;

export type Status = (typeof STATUSES)[number];

export type Verdict =
  | { kind: "ok"; token: string; playerId: string; status: Status; code: string | null }
  | { kind: "bot" }
  | { kind: "invalid"; reason: "token" | "body" | "player" | "status" };

export const isToken = (t: string) => TOKEN.test(t);
export const isCode = (c: string) => CODE.test(c);

/**
 * Cheap, layered checks that run before the database is touched.
 *  - "invalid": malformed request → 400.
 *  - "bot": honeypot filled, or answered faster than a human can tap → we pretend it worked
 *    (200) so the sender learns nothing, and we write nothing.
 * The real protection is the unguessable token, the roster check and the rate limits in the
 * database function; these checks just remove the laziest automated traffic.
 */
export function validateSubmission(token: string, body: unknown): Verdict {
  if (!isToken(token)) return { kind: "invalid", reason: "token" };
  if (typeof body !== "object" || body === null || Array.isArray(body)) return { kind: "invalid", reason: "body" };
  const b = body as Record<string, unknown>;

  if (typeof b.playerId !== "string" || !UUID.test(b.playerId)) return { kind: "invalid", reason: "player" };
  if (typeof b.status !== "string" || !(STATUSES as readonly string[]).includes(b.status)) return { kind: "invalid", reason: "status" };

  if (b.code !== undefined && b.code !== null && (typeof b.code !== "string" || !CODE.test(b.code))) return { kind: "invalid", reason: "player" };

  // Honeypot: a field real people never see or fill.
  if (typeof b.website === "string" && b.website.trim() !== "") return { kind: "bot" };
  if (b.website !== undefined && typeof b.website !== "string") return { kind: "bot" };

  // Time trap: measured from when the page appeared to the tap.
  const elapsed = b.elapsedMs;
  if (typeof elapsed !== "number" || !Number.isFinite(elapsed) || elapsed < MIN_ELAPSED_MS || elapsed > MAX_ELAPSED_MS) {
    return { kind: "bot" };
  }

  return { kind: "ok", token, playerId: b.playerId.toLowerCase(), status: b.status as Status, code: typeof b.code === "string" ? b.code : null };
}

/**
 * A whole number from a query string, kept inside [min, max]. Anything else (empty, "abc",
 * "1.5", "1e9") becomes the fallback, so a database integer parameter never gets a bad value.
 */
export function pageNumber(raw: string | null, fallback: number, min: number, max: number): number {
  if (raw === null || !/^\d{1,9}$/.test(raw)) return fallback;
  return Math.min(max, Math.max(min, Number(raw)));
}

/** Same-site requests only. A missing Origin (curl, some native clients) is allowed; a foreign one is not. */
export function originAllowed(origin: string | null, host: string | null): boolean {
  if (!origin) return true;
  if (!host) return false;
  try { return new URL(origin).host === host; } catch { return false; }
}

/**
 * The part of an address that stands for one connection. An IPv6 connection owns a whole /64
 * (2^64 addresses) and can change address on every request, so counting single addresses would
 * let it dodge every limit. IPv4 is used as it is, also when written as ::ffff:1.2.3.4.
 */
export function networkOf(ip: string): string {
  const addr = ip.trim().toLowerCase().replace(/^\[|\]$/g, "").split("%")[0];
  const mapped = addr.match(/^(?:0*:)*:?ffff:(\d+\.\d+\.\d+\.\d+)$/);
  if (mapped) return mapped[1];
  if (!addr.includes(":")) return addr;
  const [head, tail] = addr.split("::");
  const left = head ? head.split(":") : [];
  const right = tail ? tail.split(":") : [];
  const groups = tail === undefined ? left : [...left, ...Array(Math.max(0, 8 - left.length - right.length)).fill("0"), ...right];
  return `${groups.slice(0, 4).map((g) => g.replace(/^0+(?=.)/, "")).join(":")}::/64`;
}

/** Stable per-visitor key for rate limiting. The IP is hashed with a secret salt and never stored. */
export function visitorKey(ip: string | null, salt: string): string {
  return createHash("sha256").update(`${salt}|${ip ? networkOf(ip) : "unknown"}`).digest("hex").slice(0, 32);
}

/**
 * The client address as seen by the platform's own proxy. Headers set by the proxy come first
 * (Vercel, then the common X-Real-IP). In X-Forwarded-For the left-most entries are whatever the
 * client sent, so only the right-most one (appended by the nearest proxy) is trusted; taking the
 * first one would let anyone dodge the per-device rate limit by sending a fake header.
 */
export function clientIp(headers: { get(name: string): string | null }): string | null {
  const vercel = headers.get("x-vercel-forwarded-for")?.split(",")[0].trim();
  if (vercel) return vercel;
  const real = headers.get("x-real-ip")?.trim();
  if (real) return real;
  const fwd = headers.get("x-forwarded-for");
  if (fwd) return fwd.split(",").map((s) => s.trim()).filter(Boolean).at(-1) ?? null;
  return null;
}
