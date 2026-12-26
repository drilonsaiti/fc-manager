/** "Who am I" for a club, remembered on this phone only. A convenience, never proof of identity. */
export interface Remembered { id: string; code: string | null; team?: string }

const PREFIX = "fcm:me:";
const LAST = "fcm:me-last";

function parse(raw: string | null): Remembered | null {
  try {
    const v = JSON.parse(raw ?? "null") as Remembered | null;
    if (!v || typeof v.id !== "string") return null;
    return { id: v.id, code: typeof v.code === "string" ? v.code : null, ...(typeof v.team === "string" ? { team: v.team } : {}) };
  } catch { return null; }
}

export function readMemory(teamId: string): Remembered | null {
  try { return parse(localStorage.getItem(PREFIX + teamId)); } catch { return null; }
}
export function writeMemory(teamId: string, v: Remembered): boolean {
  try { localStorage.setItem(PREFIX + teamId, JSON.stringify(v)); return true; } catch { return false; }
}
export function forgetMemory(teamId: string): void {
  try { localStorage.removeItem(PREFIX + teamId); } catch { /* ignore */ }
}

export interface RememberedClub { teamId: string; code: string; team: string }

/** Every club this phone has a personal link for; the one looked at last comes first. */
export function rememberedClubs(): RememberedClub[] {
  try {
    const last = localStorage.getItem(LAST), out: RememberedClub[] = [];
    for (let i = 0; i < localStorage.length; i++) {
      const key = localStorage.key(i);
      if (!key?.startsWith(PREFIX)) continue;
      const v = parse(localStorage.getItem(key));
      if (v?.code) out.push({ teamId: key.slice(PREFIX.length), code: v.code, team: v.team ?? "" });
    }
    return out.sort((a, b) => Number(b.teamId === last) - Number(a.teamId === last) || a.team.localeCompare(b.team));
  } catch { return []; }
}
export function rememberLast(teamId: string): void {
  try { localStorage.setItem(LAST, teamId); } catch { /* ignore */ }
}

/** The personal code in whatever someone pasted: their page, an event link, or the bare code. */
export function codeFrom(text: string): string | null {
  const s = text.trim();
  return s.match(/[#?&][kp]=([a-f0-9]{20})(?![a-f0-9])/)?.[1] ?? (/^[a-f0-9]{20}$/.test(s) ? s : null);
}
