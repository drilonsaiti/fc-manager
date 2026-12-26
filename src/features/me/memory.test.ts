import { beforeEach, describe, expect, it, vi } from "vitest";
import { codeFrom, forgetMemory, readMemory, rememberLast, rememberedClubs, writeMemory } from "./memory";

const CODE = "0123456789abcdef0123", TOKEN = "0123456789abcdef0123456789abcdef";

describe("the personal code in a pasted link", () => {
  it.each([
    [`https://x.app/me#k=${CODE}`, CODE], [`  https://x.app/a/${TOKEN}#p=${CODE}\n`, CODE], [`https://x.app/a/${TOKEN}?p=${CODE}`, CODE],
    [`FC Treska: your page https://x.app/me#k=${CODE}`, CODE], [CODE, CODE],
    [`https://x.app/a/${TOKEN}`, null], [TOKEN, null], ["", null], ["https://evil.test/#k=<script>", null], [`#k=${TOKEN}`, null],
  ])("%j", (text, want) => expect(codeFrom(text)).toBe(want));
});

describe("clubs on this phone", () => {
  beforeEach(() => {
    const m = new Map<string, string>();
    vi.stubGlobal("localStorage", { getItem: (k: string) => m.get(k) ?? null, setItem: (k: string, v: string) => void m.set(k, v), removeItem: (k: string) => void m.delete(k), key: (i: number) => [...m.keys()][i] ?? null, get length() { return m.size; } });
  });
  it("keeps one entry per club, the last one first, and only those with a code", () => {
    writeMemory("a", { id: "1", code: CODE, team: "Alpha" }); writeMemory("b", { id: "2", code: CODE, team: "Beta" });
    writeMemory("c", { id: "3", code: null });
    localStorage.setItem("fcm:me:broken", "{"); localStorage.setItem("fcm:team", "a");
    expect(rememberedClubs().map((c) => c.team)).toEqual(["Alpha", "Beta"]);
    rememberLast("b");
    expect(rememberedClubs().map((c) => c.team)).toEqual(["Beta", "Alpha"]);
    forgetMemory("b");
    expect(rememberedClubs()).toHaveLength(1);
    expect(readMemory("c")).toEqual({ id: "3", code: null });
  });
  it("reads what older versions stored", () => {
    localStorage.setItem("fcm:me:old", JSON.stringify({ id: "9", code: CODE }));
    expect(readMemory("old")).toEqual({ id: "9", code: CODE });
  });
  it("survives a browser that blocks storage", () => {
    vi.stubGlobal("localStorage", new Proxy({}, { get() { throw new Error("blocked"); } }));
    expect(rememberedClubs()).toEqual([]); expect(writeMemory("a", { id: "1", code: null })).toBe(false); expect(readMemory("a")).toBeNull();
  });
});
