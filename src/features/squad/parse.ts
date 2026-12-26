export interface SquadLine { name: string; number: number | null; phone: string | null }

const MAX_LINES = 60;

/**
 * Reads a pasted squad list, one player per line, the way people write them:
 *   "10 Enis Bardhi" · "1. Stefan" · "Bojan Miovski, 9, 070 123 456" · "Ana\t7" (from a spreadsheet)
 *   "Luan Selimi (2)" · "#5 Visar" · "[12/09, 18:20] Goce: 4 Darko" is left as the text after the colon.
 * Anything it cannot read as a name is left out; nothing is guessed.
 */
export function parseSquad(text: string): SquadLine[] {
  const out: SquadLine[] = [];
  for (const raw of text.split(/\r?\n/)) {
    if (out.length >= MAX_LINES) break;
    let line = raw.replace(/[\u200e\u200f\u202a-\u202e\ufeff]/g, "").replace(/^\[[^\]]*\]\s*[^:]{1,60}:\s*/, "").replace(/\t|;/g, ",").trim();
    let phone: string | null = null, number: number | null = null;
    // A phone number: six or more digits, with the usual separators.
    line = line.replace(/(?:^|[\s,(])(\+?\d(?:[\d\s/().-]{4,}\d))(?=$|[\s,)])/, (all, p: string) => {
      const digits = p.replace(/\D/g, "").length;
      if (digits < 6 || digits > 15) return all;
      phone = p.trim().replace(/\s+/g, " ").slice(0, 30);
      return ",";
    });
    const take = (pattern: RegExp) => {
      if (number !== null) return;
      const m = line.match(pattern);
      if (!m) return;
      number = Number(m[1]);
      line = line.replace(m[0], ",");
    };
    take(/^\s*(?:#|no\.?\s*|nr\.?\s*)?(\d{1,2})(?=$|[\s.,):–-])[.):–-]?/i);      // "10 Name", "1. Name", "#5 Name"
    take(/[(#]\s*(\d{1,2})\s*\)?\s*$/);                                         // "Name (2)", "Name #7"
    take(/(?:^|[\s,–-])(\d{1,2})\s*(?=,|$)/);                                    // "Name, 9", "Name - 9"
    const name = line.split(",").map((s) => s.replace(/^[\s\-–•*·.)]+|[\s\-–(]+$/g, "").replace(/\s+/g, " ").trim()).find((s) => /\p{L}/u.test(s));
    if (name) out.push({ name: name.slice(0, 60), number, phone });
  }
  return out;
}

const key = (name: string) => name.trim().toLocaleLowerCase().replace(/\s+/g, " ");

/** Splits a list into players that are new and names the squad (or the list itself) already has. */
export function newInSquad(list: SquadLine[], existing: string[]): { fresh: SquadLine[]; known: string[] } {
  const seen = new Set(existing.map(key));
  const fresh: SquadLine[] = [], known: string[] = [];
  for (const p of list) {
    if (seen.has(key(p.name))) known.push(p.name); else { seen.add(key(p.name)); fresh.push(p); }
  }
  return { fresh, known };
}
