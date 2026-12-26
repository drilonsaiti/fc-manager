import { describe, expect, it } from "vitest";
import { en } from "./en";
import { sq } from "./sq";
import { mk } from "./mk";
import { de } from "./de";
import { it as italian } from "./it";
import { tr } from "./tr";
import { fill } from "./index";

const placeholders = (s: string) => [...s.matchAll(/\{(\w+)\}/g)].map((m) => m[1]).sort();

describe("translations", () => {
  for (const [name, dict] of [["sq", sq], ["mk", mk], ["de", de], ["it", italian], ["tr", tr]] as const) {
    it(`${name} has exactly the English keys`, () => {
      expect(Object.keys(dict).sort()).toEqual(Object.keys(en).sort());
    });
    it(`${name} keeps the same {placeholders} as English`, () => {
      for (const key of Object.keys(en) as (keyof typeof en)[]) {
        expect(placeholders(dict[key]), key).toEqual(placeholders(en[key]));
      }
    });
    it(`${name} has no empty strings`, () => {
      for (const v of Object.values(dict)) expect(v.trim().length).toBeGreaterThan(0);
    });
  }
  // Words that really are the same in both languages. Anything else that equals the English text was forgotten.
  const SAME: Record<string, string[]> = {
    sq: ["c.live", "login.email", "me.minutes", "r.min", "s.contact.email", "st.a", "st.g", "st.min"],
    mk: [],
    de: ["c.live", "c.optional", "dash.form", "fmt.futsal", "kind.fitness", "l.formation", "level.elite", "me.training", "nav.training", "pf.name", "md.minute", "pf.position", "r.position", "tr.single", "tr.title"],
    it: ["c.live", "fmt.futsal", "login.email", "login.password", "me.minutes", "me.no", "nav.home", "pub.home", "r.assistWord", "r.min", "s.account", "s.contact.email", "st.a", "st.g", "st.min"],
    tr: ["dash.form", "fmt.futsal", "img.vs", "m.vs", "px.def", "st.a", "st.g"],
  };
  for (const [name, dict] of [["sq", sq], ["mk", mk], ["de", de], ["it", italian], ["tr", tr]] as const) {
    it(`${name} is translated completely`, () => {
      const allowed = new Set([...SAME[name], "r.pdf", "lp.tick.6", "lp.why.b3"]);
      const forgotten = (Object.keys(en) as (keyof typeof en)[]).filter((k) => dict[k] === en[k] && !allowed.has(k));
      expect(forgotten).toEqual([]);
    });
  }
  it("fills params and leaves unknown ones visible", () => {
    expect(fill("Hi {name}", { name: "Arben" })).toBe("Hi Arben");
    expect(fill("Hi {name}", {})).toBe("Hi {name}");
  });
});

describe("languages are loaded on demand", () => {
  it("falls back to English until a language is there, then uses it", async () => {
    const { loadLang, trIn } = await import("./index");
    expect(trIn("sq", "c.cancel")).toBe(en["c.cancel"]);
    await loadLang("sq");
    expect(trIn("sq", "c.cancel")).toBe(sq["c.cancel"]);
  });
  it("switches the screen language, and the last choice wins", async () => {
    const { getLang, setLang, tr: translate, trDyn } = await import("./index");
    const slow = setLang("mk"), last = setLang("tr");
    await Promise.all([slow, last]);
    expect(getLang()).toBe("tr");
    expect(translate("c.cancel")).toBe(tr["c.cancel"]);
    await setLang("en");
    expect(trDyn("c.cancel", "x")).toBe(en["c.cancel"]);
    expect(trDyn("no.such.key", "x")).toBe("x");
  });
});
