export interface LineupImageInput {
  title: string;
  subtitle: string;
  formation: string;
  starters: { x: number; y: number; number: number | null; name: string }[];
  bench: { number: number | null; name: string }[];
  benchTitle: string;
  footer: string;
}

const W = 1080;
const PITCH_W = 936;
const PITCH_H = 1404; // 2:3, same shape as the on-screen pitch
const FONT = 'Onest, system-ui, -apple-system, "Segoe UI", Roboto, Arial, sans-serif';
const DISPLAY = 'Oswald, "Arial Narrow", Impact, sans-serif';
// The app's palette (tailwind.config.ts); a canvas cannot read class names.
const COLOR = { ground: "#08120c", raised: "#182d21", chalk: "#f3efe3", soft: "#bcc7bd", muted: "#93a197", card: "#ffd84d", ink: "#0d1510" };

const shortName = (name: string) => {
  const parts = name.trim().split(/\s+/).filter(Boolean);
  return parts.length > 1 ? `${parts[0]} ${parts.at(-1)![0]}.` : parts[0] ?? "?";
};

function fitText(ctx: CanvasRenderingContext2D, text: string, maxWidth: number): string {
  if (ctx.measureText(text).width <= maxWidth) return text;
  let t = text;
  while (t.length > 1 && ctx.measureText(t + "…").width > maxWidth) t = t.slice(0, -1);
  return t + "…";
}

/** Height needed for the whole image (the bench list wraps onto as many rows as it needs). */
export function lineupImageHeight(benchCount: number): number {
  const rows = Math.ceil(benchCount / 3);
  return 190 + PITCH_H + 60 + (benchCount ? 70 + rows * 64 : 0) + 90;
}

export function drawLineup(ctx: CanvasRenderingContext2D, input: LineupImageInput): void {
  const H = lineupImageHeight(input.bench.length);
  ctx.fillStyle = COLOR.ground;
  ctx.fillRect(0, 0, W, H);

  // header
  ctx.textAlign = "center";
  ctx.textBaseline = "alphabetic";
  ctx.fillStyle = COLOR.chalk;
  ctx.font = `600 58px ${DISPLAY}`;
  ctx.fillText(fitText(ctx, input.title.toUpperCase(), W - 80), W / 2, 84);
  ctx.fillStyle = COLOR.soft;
  ctx.font = `400 30px ${FONT}`;
  ctx.fillText(fitText(ctx, input.subtitle, W - 80), W / 2, 130);
  ctx.fillStyle = COLOR.card;
  ctx.font = `600 36px ${DISPLAY}`;
  ctx.fillText(input.formation, W / 2, 176);

  // pitch
  const px = (W - PITCH_W) / 2;
  const py = 200;
  ctx.save();
  ctx.beginPath();
  ctx.roundRect(px, py, PITCH_W, PITCH_H, 28);
  ctx.clip();
  for (let i = 0; i < 10; i++) {
    ctx.fillStyle = i % 2 ? "#195f37" : "#14522e";
    ctx.fillRect(px, py + (PITCH_H / 10) * i, PITCH_W, PITCH_H / 10 + 1);
  }
  ctx.restore();

  ctx.strokeStyle = "rgba(243,239,227,.55)";
  ctx.lineWidth = 4;
  const sx = PITCH_W / 100, sy = PITCH_H / 150;
  const rect = (x: number, y: number, w: number, h: number) => ctx.strokeRect(px + x * sx, py + y * sy, w * sx, h * sy);
  rect(3, 3, 94, 144);
  ctx.beginPath(); ctx.moveTo(px + 3 * sx, py + 75 * sy); ctx.lineTo(px + 97 * sx, py + 75 * sy); ctx.stroke();
  ctx.beginPath(); ctx.arc(px + 50 * sx, py + 75 * sy, 10 * sx, 0, Math.PI * 2); ctx.stroke();
  rect(22, 3, 56, 22); rect(36, 3, 28, 9); rect(22, 125, 56, 22); rect(36, 138, 28, 9);

  // players
  for (const p of input.starters) {
    const cx = px + (p.x / 100) * PITCH_W;
    const cy = py + (p.y / 100) * PITCH_H;
    ctx.beginPath();
    ctx.arc(cx, cy, 38, 0, Math.PI * 2);
    ctx.fillStyle = COLOR.chalk;
    ctx.shadowColor = "rgba(0,0,0,.45)"; ctx.shadowBlur = 12; ctx.shadowOffsetY = 4;
    ctx.fill();
    ctx.shadowColor = "transparent"; ctx.shadowBlur = 0; ctx.shadowOffsetY = 0;
    ctx.fillStyle = COLOR.ink;
    ctx.font = `600 38px ${DISPLAY}`;
    ctx.textBaseline = "middle";
    ctx.fillText(p.number != null ? String(p.number) : "•", cx, cy + 2);

    ctx.font = `600 27px ${FONT}`;
    const label = fitText(ctx, shortName(p.name), 170);
    const tw = ctx.measureText(label).width + 22;
    ctx.fillStyle = "rgba(8,18,12,.72)";
    ctx.beginPath(); ctx.roundRect(cx - tw / 2, cy + 46, tw, 40, 10); ctx.fill();
    ctx.fillStyle = COLOR.chalk;
    ctx.fillText(label, cx, cy + 67);
  }

  // bench
  let y = py + PITCH_H + 60;
  if (input.bench.length) {
    ctx.textBaseline = "alphabetic";
    ctx.textAlign = "left";
    ctx.fillStyle = COLOR.soft;
    ctx.font = `600 28px ${FONT}`;
    ctx.fillText(input.benchTitle, px, y + 20);
    y += 50;
    const colW = PITCH_W / 3;
    input.bench.forEach((b, i) => {
      const x = px + (i % 3) * colW;
      const yy = y + Math.floor(i / 3) * 64;
      ctx.fillStyle = COLOR.raised;
      ctx.beginPath(); ctx.roundRect(x, yy, colW - 14, 52, 12); ctx.fill();
      ctx.fillStyle = COLOR.chalk;
      ctx.font = `500 28px ${DISPLAY}`;
      ctx.textBaseline = "middle";
      ctx.fillText(b.number != null ? String(b.number) : "–", x + 14, yy + 27);
      ctx.font = `500 26px ${FONT}`;
      ctx.fillText(fitText(ctx, shortName(b.name), colW - 90), x + 62, yy + 27);
    });
  }

  ctx.textAlign = "center";
  ctx.textBaseline = "alphabetic";
  ctx.fillStyle = COLOR.muted;
  ctx.font = `400 24px ${FONT}`;
  ctx.fillText(input.footer, W / 2, H - 36);
}

/**
 * A canvas does not wait for fonts: it draws with whatever is there. So ask for the exact letters first
 * (Cyrillic and letters such as ë or ş are separate files). Without a connection the device's own font is used.
 */
async function loadFonts(input: LineupImageInput): Promise<void> {
  const names = [...input.starters, ...input.bench].map((p) => p.name).join("");
  await Promise.all([
    document.fonts.load("600 58px Oswald", input.title.toUpperCase() + input.formation + "0123456789"),
    document.fonts.load("500 28px Oswald", "0123456789"),
    document.fonts.load("600 27px Onest", names + input.subtitle + input.benchTitle + input.footer),
  ]).catch(() => { /* drawn with the device's font */ });
}

/** Renders the lineup to a PNG. Browser only. */
export async function lineupImageBlob(input: LineupImageInput): Promise<Blob> {
  await loadFonts(input);
  const canvas = document.createElement("canvas");
  canvas.width = W;
  canvas.height = lineupImageHeight(input.bench.length);
  const ctx = canvas.getContext("2d");
  if (!ctx) throw new Error("canvas unavailable");
  drawLineup(ctx, input);
  return new Promise((resolve, reject) => canvas.toBlob((b) => (b ? resolve(b) : reject(new Error("toBlob failed"))), "image/png"));
}

export function imageFileName(team: string, opponent: string): string {
  const slug = (s: string) => s.toLowerCase().replace(/[^\p{L}\p{N}]+/gu, "-").replace(/^-|-$/g, "");
  return `lineup-${slug(team)}-vs-${slug(opponent)}.png`;
}
