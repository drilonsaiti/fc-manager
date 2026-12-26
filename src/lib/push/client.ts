/** Reminders in the browser. Off (and the switch hidden) unless the site has a key for them. */
export const PUSH_KEY = process.env.NEXT_PUBLIC_VAPID_PUBLIC_KEY ?? "";

/** "install": an iPhone only allows this for pages opened from the Home Screen. */
export type PushSupport = "ready" | "install" | "none";

export const isAppleMobile = (): boolean =>
  /iPhone|iPad|iPod/.test(navigator.userAgent) || (navigator.platform === "MacIntel" && navigator.maxTouchPoints > 1);

export function pushSupport(): PushSupport {
  if (!PUSH_KEY) return "none";
  if ("serviceWorker" in navigator && "PushManager" in window && "Notification" in window) return "ready";
  return isAppleMobile() ? "install" : "none";
}

function keyBytes(base64url: string): Uint8Array<ArrayBuffer> {
  const raw = atob(base64url.replace(/-/g, "+").replace(/_/g, "/").padEnd(Math.ceil(base64url.length / 4) * 4, "="));
  const out = new Uint8Array(raw.length);
  for (let i = 0; i < raw.length; i++) out[i] = raw.charCodeAt(i);
  return out;
}

export async function currentSubscription(): Promise<PushSubscription | null> {
  if (pushSupport() !== "ready" || Notification.permission !== "granted") return null;
  const reg = await navigator.serviceWorker.getRegistration("/");
  return (await reg?.pushManager.getSubscription()) ?? null;
}

/** Asks for permission (must follow a tap) and returns this device's address; null when refused. */
export async function subscribe(): Promise<PushSubscription | null> {
  if ((await Notification.requestPermission()) !== "granted") return null;
  await navigator.serviceWorker.register("/sw.js", { scope: "/" });
  const reg = await navigator.serviceWorker.ready;
  const applicationServerKey = keyBytes(PUSH_KEY);
  const old = await reg.pushManager.getSubscription();
  // The site got new keys: a subscription made with the old ones would never receive anything.
  const oldKey = old?.options.applicationServerKey;
  if (old && oldKey && new Uint8Array(oldKey).join() !== applicationServerKey.join()) await old.unsubscribe();
  else if (old) return old;
  return reg.pushManager.subscribe({ userVisibleOnly: true, applicationServerKey });
}

/** Which people on this device switched reminders on ("player:<id>", "coach:<club>"). */
const KEY = "fcm:reminders";
export function reminderScopes(): string[] {
  try { const v: unknown = JSON.parse(localStorage.getItem(KEY) ?? "[]"); return Array.isArray(v) ? v.filter((x): x is string => typeof x === "string") : []; } catch { return []; }
}
export function setReminderScopes(scopes: string[]): void {
  try { localStorage.setItem(KEY, JSON.stringify([...new Set(scopes)])); } catch { /* ignore */ }
}
