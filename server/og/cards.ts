/**
 * Modelos das imagens de prévia (1200 × 630, o tamanho que WhatsApp e redes sociais esperam).
 * Recebem só os dados prontos; quem busca e guarda é server/og/share.ts.
 */
import { Picture } from "./picture";

export const WIDTH = 1200;
export const HEIGHT = 630;

const BG = "#0b0b0e";
const PANEL = "#17171b";
const RED = "#ef4444";
const WHITE = "#ffffff";
const GRAY = "#a1a1aa";
const DIM = "#71717a";
const MARGIN = 60;

export interface SessionCardData {
  meeting: string;
  subtitle: string;
  rows: { position: string; acronym: string; name: string; value: string; color: string }[];
  footer: string;
}

export interface DriverCardData {
  name: string;
  team: string;
  color: string;
  eyebrow: string;
  tiles: { value: string; label: string }[];
  footer: string;
}

// Cor de equipe como texto sobre o fundo escuro: clareia as muito escuras (mesma ideia do site)
function readable(hex: string) {
  const h = hex.replace("#", "");
  if (!/^[0-9a-f]{6}$/i.test(h)) return WHITE;
  const rgb = [0, 2, 4].map((i) => parseInt(h.slice(i, i + 2), 16));
  const light = (0.299 * rgb[0] + 0.587 * rgb[1] + 0.114 * rgb[2]) / 255;
  if (light >= 0.45) return `#${h}`;
  const mix = Math.min(1, (0.45 - light) / 0.55 + 0.15);
  return `#${rgb.map((v) => Math.round(v + (255 - v) * mix).toString(16).padStart(2, "0")).join("")}`;
}

function frame(eyebrowRight: string) {
  const p = new Picture(WIDTH, HEIGHT, BG);
  p.rect(0, 0, WIDTH, 8, RED);
  p.text("F1DASH", MARGIN, 78, "small", RED, { spacing: 4 });
  p.text(eyebrowRight.toUpperCase(), WIDTH - MARGIN, 78, "small", GRAY, { align: "right", spacing: 2, maxWidth: 760 });
  return p;
}

export function sessionCard(data: SessionCardData) {
  const p = frame("f1dash.pages.dev");
  p.text(data.meeting.toUpperCase(), MARGIN, 172, "title", WHITE, { maxWidth: WIDTH - MARGIN * 2 });
  p.text(data.subtitle, MARGIN, 224, "body", GRAY, { maxWidth: WIDTH - MARGIN * 2 });

  data.rows.slice(0, 3).forEach((row, i) => {
    const top = 262 + i * 98;
    const base = top + 58;
    p.roundRect(MARGIN, top, WIDTH - MARGIN * 2, 84, 20, PANEL);
    p.roundRect(MARGIN + 24, top + 18, 8, 48, 4, row.color);
    p.text(row.position, MARGIN + 52, base, "big", WHITE);
    const valueWidth = p.measure(row.value, "body");
    const acronymWidth = p.text(row.acronym, MARGIN + 112, base, "big", readable(row.color));
    const nameLeft = MARGIN + 112 + acronymWidth + 18;
    p.text(row.name, nameLeft, base - 2, "body", GRAY, { maxWidth: WIDTH - MARGIN - 30 - valueWidth - 30 - nameLeft });
    p.text(row.value, WIDTH - MARGIN - 30, base - 2, "body", WHITE, { align: "right" });
  });

  p.text(data.footer, MARGIN, 596, "small", DIM, { maxWidth: WIDTH - MARGIN * 2 });
  return p.png();
}

export function driverCard(data: DriverCardData) {
  const p = frame(data.eyebrow);
  p.text(data.name.toUpperCase(), MARGIN, 172, "title", WHITE, { maxWidth: WIDTH - MARGIN * 2 });
  p.roundRect(MARGIN, 200, 10, 34, 5, data.color);
  p.text(data.team, MARGIN + 26, 228, "body", readable(data.color), { maxWidth: WIDTH - MARGIN * 2 - 26 });

  const gap = 20;
  const count = data.tiles.length;
  const tileWidth = (WIDTH - MARGIN * 2 - gap * (count - 1)) / count;
  data.tiles.forEach((tile, i) => {
    const left = MARGIN + i * (tileWidth + gap);
    p.roundRect(left, 272, tileWidth, 250, 24, PANEL);
    p.text(tile.value, left + 28, 400, "title", i === 0 ? readable(data.color) : WHITE, { maxWidth: tileWidth - 56 });
    p.text(tile.label, left + 28, 470, "body", GRAY, { maxWidth: tileWidth - 56 });
  });

  p.text(data.footer, MARGIN, 596, "small", DIM, { maxWidth: WIDTH - MARGIN * 2 });
  return p.png();
}
