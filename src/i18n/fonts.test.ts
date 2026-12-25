import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import { en } from "./en"; import { sq } from "./sq"; import { mk } from "./mk"; import { de } from "./de"; import { it as italian } from "./it"; import { tr } from "./tr";

/** The letters the text font is declared for (the unicode-range lines in fonts.css). */
const css = readFileSync("src/app/fonts.css", "utf8");
const ranges = [...css.matchAll(/unicode-range:([^;]+);/g)].flatMap((m) => m[1].split(",")).map((r) => {
  const [from, to] = r.trim().replace(/^U\+/i, "").split("-");
  return [parseInt(from, 16), parseInt(to ?? from, 16)] as const;
});
const covered = (ch: string) => ranges.some(([a, b]) => ch.codePointAt(0)! >= a && ch.codePointAt(0)! <= b);

describe("text font", () => {
  // Macedonian used to fall back to the phone's own font, because neither font had Cyrillic letters.
  it("has every letter of every language", () => {
    for (const [lang, texts] of Object.entries({ en, sq, mk, de, it: italian, tr })) {
      const missing = new Set(Object.values(texts).flatMap((s) => [...s]).filter((ch) => /\p{L}|\p{N}/u.test(ch) && !covered(ch)));
      expect({ lang, missing: [...missing] }).toEqual({ lang, missing: [] });
    }
  });
});
