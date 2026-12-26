import { generateRequestDetails } from "web-push";
import { serviceClient } from "@/lib/supabase/server";
import { logFailure } from "@/lib/public/log";
import { buildMessage, type DuePush } from "./message";

/** Reminders exist only when the keys are set; without them the switch is not even shown. */
export function vapid(): { subject: string; publicKey: string; privateKey: string } | null {
  const publicKey = process.env.NEXT_PUBLIC_VAPID_PUBLIC_KEY, privateKey = process.env.VAPID_PRIVATE_KEY;
  if (!publicKey || !privateKey) return null;
  return { subject: process.env.VAPID_SUBJECT || process.env.NEXT_PUBLIC_SITE_URL || "mailto:admin@example.com", publicKey, privateKey };
}

/**
 * The address comes from the visitor's browser and our server will call it, so only the push
 * services of the browsers are accepted. Anything else could point the server at an address
 * inside its own network.
 */
const SERVICES = [/^fcm\.googleapis\.com$/, /(^|\.)push\.services\.mozilla\.com$/, /(^|\.)push\.apple\.com$/, /(^|\.)notify\.windows\.com$/];
export function isPushService(endpoint: unknown): endpoint is string {
  if (typeof endpoint !== "string" || endpoint.length > 1000) return false;
  try {
    const u = new URL(endpoint);
    return u.protocol === "https:" && u.port === "" && u.username === "" && u.password === "" && SERVICES.some((s) => s.test(u.hostname));
  } catch { return false; }
}

export type Deliver = (p: DuePush, body: string) => Promise<number>;

/** The message, encrypted for that one browser and signed with the site's key. */
export function sealed(p: DuePush, body: string): { url: string; init: RequestInit } {
  const r = generateRequestDetails({ endpoint: p.endpoint, keys: { p256dh: p.p256dh, auth: p.auth } }, body,
    { vapidDetails: vapid()!, TTL: 12 * 3600, urgency: p.kind === "new" ? "normal" : "high" });
  const headers = Object.fromEntries(Object.entries(r.headers).filter(([k]) => k !== "Content-Length").map(([k, v]) => [k, String(v)]));
  return { url: r.endpoint, init: { method: "POST", headers, body: new Uint8Array(r.body!) } };
}

const deliver: Deliver = async (p, body) => {
  const { url, init } = sealed(p, body);
  return (await fetch(url, { ...init, redirect: "error", signal: AbortSignal.timeout(8000) })).status;
};

/** Sends everything that is due now. Returns how many arrived; never throws. */
export async function deliverDue(send: Deliver = deliver): Promise<number> {
  if (!vapid()) return 0;
  try {
    const db = serviceClient();
    const { data, error } = await db.rpc("push_due", { p_limit: 200 });
    if (error) { logFailure("push_due", error); return 0; }
    const list = ((data ?? []) as DuePush[]).filter((p) => isPushService(p.endpoint));
    const gone: string[] = [];
    let sent = 0;
    // A few at a time: enough for a big squad, without opening hundreds of connections at once.
    for (let i = 0; i < list.length; i += 20) {
      await Promise.all(list.slice(i, i + 20).map(async (p) => {
        try {
          const status = await send(p, JSON.stringify(buildMessage(p)));
          if (status === 404 || status === 410) gone.push(p.endpoint); // uninstalled, or switched off in the browser
          else if (status >= 200 && status < 300) sent++;
          else logFailure("push service", new Error(`status ${status}`));
        } catch (e) { logFailure("push service", e); }
      }));
    }
    if (gone.length) await db.rpc("push_forget", { p_endpoints: gone });
    return sent;
  } catch (e) {
    logFailure("reminders", e);
    return 0;
  }
}

/** What a browser's subscription looks like when it reaches us; null when it is not one. */
export function readSubscription(v: unknown): { endpoint: string; p256dh: string; auth: string } | null {
  const s = v as { endpoint?: unknown; keys?: { p256dh?: unknown; auth?: unknown } } | null;
  const { p256dh, auth } = s?.keys ?? {};
  if (!isPushService(s?.endpoint) || typeof p256dh !== "string" || typeof auth !== "string") return null;
  if (!/^[\w-]{80,100}=?$/.test(p256dh) || !/^[\w-]{16,40}={0,2}$/.test(auth)) return null;
  return { endpoint: s.endpoint, p256dh, auth };
}
