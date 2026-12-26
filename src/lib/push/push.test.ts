import { createDecipheriv, createECDH, createHmac, randomBytes } from "node:crypto";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { generateVAPIDKeys } from "web-push";
import { buildMessage, wallClock, type DuePush } from "./message";
import { deliverDue, isPushService, readSubscription, sealed } from "./send";

const rpc = vi.fn();
vi.mock("@/lib/supabase/server", () => ({ serviceClient: () => ({ rpc }) }));

const browser = createECDH("prime256v1"); browser.generateKeys();
const secret = randomBytes(16);
const due = (over: Partial<DuePush> = {}, payload: Partial<DuePush["payload"]> = {}): DuePush => ({
  endpoint: "https://fcm.googleapis.com/fcm/send/abc", p256dh: browser.getPublicKey("base64url"), auth: secret.toString("base64url"),
  lang: "en", timeZone: "Europe/Skopje", kind: "ask", coach: false, team: "FC Treska",
  payload: { event: "match", id: "1", opponent: "Vardar", startsAt: "2027-01-09T15:00:00Z", place: "City pitch", ...payload }, ...over,
});

describe("what a reminder says", () => {
  it("uses the player's language and clock", () => {
    expect(buildMessage(due())).toEqual({ title: "Can you play?", body: "FC Treska – Vardar\nSat, 9 Jan, 16:00, City pitch\nTap to answer.", url: "/me", tag: "match-1" });
    expect(buildMessage(due({ lang: "de", kind: "moved" })).title).toBe("Neue Zeit: FC Treska – Vardar");
    expect(buildMessage(due({ lang: "mk", timeZone: "America/New_York" })).body).toContain("10:00");
    expect(buildMessage(due({ kind: "ask" }, { event: "training", kind: "tactical", opponent: undefined })).title).toBe("Are you coming to training?");
  });
  it("does not ask when there is nothing to answer", () => {
    expect(buildMessage(due({ kind: "cancelled" })).body).not.toContain("Tap to answer");
    expect(buildMessage(due({ kind: "soon" })).body).not.toContain("Tap to answer");
  });
  it("tells the coach who dropped out and opens the match", () => {
    const m = buildMessage(due({ kind: "dropout", coach: true, lang: "xx" }, { player: "Ana", answer: "no" }));
    expect(m).toMatchObject({ title: "Ana can't play after all", url: "/matches/1" });
    expect(buildMessage(due({ kind: "dropout", coach: true }, { player: "Ana", answer: "maybe" })).title).toBe("Ana is now a maybe");
  });
  it("leaves no placeholder in any language", () => {
    for (const lang of ["en", "sq", "mk", "de", "it", "tr"]) for (const kind of ["new", "ask", "soon", "moved", "cancelled", "dropout"] as const) {
      const m = buildMessage(due({ lang, kind }, { player: "Ana" }));
      expect(m.title + m.body).not.toMatch(/[{}]|push\.|undefined/);
    }
  });
  it("reads the wall clock in summer, winter and with an unknown zone", () => {
    expect(wallClock("2027-07-01T17:30:00Z", "Europe/Skopje").getHours()).toBe(19);
    expect(wallClock("2027-01-01T17:30:00Z", "Europe/Skopje").getHours()).toBe(18);
    expect(wallClock("2027-01-01T17:30:00Z", "No/Where")).toEqual(new Date("2027-01-01T17:30:00Z"));
  });
});

describe("where the server may send to", () => {
  it.each(["https://fcm.googleapis.com/fcm/send/x", "https://updates.push.services.mozilla.com/wpush/v2/x", "https://web.push.apple.com/x", "https://wns2-by3p.notify.windows.com/w/?token=x"])("allows %s", (u) => expect(isPushService(u)).toBe(true));
  it.each(["http://fcm.googleapis.com/x", "https://fcm.googleapis.com.evil.test/x", "https://evil.test/fcm.googleapis.com", "https://localhost/x", "https://169.254.169.254/latest", "https://fcm.googleapis.com:8443/x", "https://a@fcm.googleapis.com/x", "file:///etc/passwd", "", null, 5, `https://fcm.googleapis.com/${"x".repeat(1000)}`])("refuses %j", (u) => expect(isPushService(u)).toBe(false));
  it("takes only complete subscriptions", () => {
    const keys = { p256dh: due().p256dh, auth: due().auth };
    expect(readSubscription({ endpoint: due().endpoint, keys })).toEqual({ endpoint: due().endpoint, ...keys });
    for (const bad of [null, "x", {}, { endpoint: due().endpoint }, { endpoint: "https://evil.test/", keys }, { endpoint: due().endpoint, keys: { ...keys, auth: "'; drop" } }]) expect(readSubscription(bad)).toBeNull();
  });
});

describe("sending", () => {
  beforeEach(() => {
    const k = generateVAPIDKeys();
    vi.stubEnv("NEXT_PUBLIC_VAPID_PUBLIC_KEY", k.publicKey); vi.stubEnv("VAPID_PRIVATE_KEY", k.privateKey); vi.stubEnv("VAPID_SUBJECT", "mailto:a@b.test");
    rpc.mockReset(); vi.spyOn(console, "error").mockImplementation(() => {});
  });
  afterEach(() => { vi.unstubAllEnvs(); vi.restoreAllMocks(); });

  it("can be read by that browser, and only the text is in it", () => {
    const { url, init } = sealed(due(), JSON.stringify(buildMessage(due())));
    expect(url).toBe(due().endpoint);
    expect(init.headers).toMatchObject({ "Content-Encoding": "aes128gcm", Authorization: expect.stringMatching(/^vapid t=/), TTL: "43200" });
    // RFC 8291, the way a browser opens it.
    const raw = Buffer.from(init.body as Uint8Array), salt = raw.subarray(0, 16), idlen = raw[20], server = raw.subarray(21, 21 + idlen), cipher = raw.subarray(21 + idlen);
    const hmac = (key: Buffer, data: Buffer) => createHmac("sha256", key).update(data).digest();
    const ikm = hmac(hmac(secret, browser.computeSecret(server)), Buffer.concat([Buffer.from("WebPush: info\0"), browser.getPublicKey(), server, Buffer.from([1])]));
    const prk = hmac(salt, ikm);
    const key = hmac(prk, Buffer.from("Content-Encoding: aes128gcm\0\x01")).subarray(0, 16), nonce = hmac(prk, Buffer.from("Content-Encoding: nonce\0\x01")).subarray(0, 12);
    const d = createDecipheriv("aes-128-gcm", key, nonce); d.setAuthTag(cipher.subarray(-16));
    const text = Buffer.concat([d.update(cipher.subarray(0, -16)), d.final()]).toString().replace(/\x02\0*$/, "");
    expect(JSON.parse(text)).toEqual(buildMessage(due()));
  });

  it("counts what arrived, forgets uninstalled phones, skips addresses that are not a push service", async () => {
    const list = [due(), due({ endpoint: "https://web.push.apple.com/gone" }), due({ endpoint: "https://web.push.apple.com/busy" }), due({ endpoint: "https://10.0.0.1/inside" }), due({ endpoint: "https://web.push.apple.com/crash" })];
    rpc.mockImplementation(async (name: string) => ({ data: name === "push_due" ? list : 1, error: null }));
    const asked: string[] = [];
    const sent = await deliverDue(async (p) => { asked.push(p.endpoint); if (p.endpoint.endsWith("crash")) throw new Error("timeout"); return p.endpoint.endsWith("gone") ? 410 : p.endpoint.endsWith("busy") ? 503 : 201; });
    expect(sent).toBe(1);
    expect(asked).not.toContain("https://10.0.0.1/inside");
    expect(rpc).toHaveBeenCalledWith("push_forget", { p_endpoints: ["https://web.push.apple.com/gone"] });
  });

  it("does nothing without keys and never throws", async () => {
    rpc.mockRejectedValue(new Error("down"));
    expect(await deliverDue(async () => 201)).toBe(0);
    vi.stubEnv("VAPID_PRIVATE_KEY", ""); rpc.mockClear();
    expect(await deliverDue(async () => 201)).toBe(0);
    expect(rpc).not.toHaveBeenCalled();
  });
});
