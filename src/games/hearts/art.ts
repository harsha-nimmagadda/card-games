/** Thorn Queen artwork: a pressed-flower album in wine cloth, botanical cards, petals and the thorn. Everything is drawn here. */
import type { Card, Suit } from '../../cards/deck';
import { drawSuit, paintBlank, roundRect, type TableSkin } from '../../cards/render';
import { INFO_H, type Layout, type Rect } from './layout';

export const C = {
  ink: '#2a1a2e',
  wine: '#4a1626',
  wineHi: '#8b2f45',
  rose: '#b8405e',
  roseHi: '#d98a9b',
  blush: '#f0cfd2',
  page: '#f3e9df',
  paper: '#fffdf6',
  stem: '#4c6b4a',
  plum: '#6d3b63',
  gold: '#c9a35a',
  dim: '#6b5562',
};
export const TITLE = "'Cormorant Infant', 'Cormorant Garamond', Georgia, serif";
export const HUD = "'Alegreya Sans', 'Segoe UI', system-ui, sans-serif";

/** Four different inks, so hearts and diamonds cannot be mixed up. */
export const SUIT_INK: Record<Suit, string> = { S: '#2a1a2e', H: '#b8284e', D: '#a8650c', C: '#3d6a3f' };

// ---------------------------------------------------------------- flowers

/** An open rose seen from above. */
export function rose(g: CanvasRenderingContext2D, x: number, y: number, r: number, color = C.rose, light = C.roseHi, turn = 0): void {
  g.save();
  g.translate(x, y);
  g.rotate(turn);
  g.lineWidth = Math.max(0.6, r * 0.05);
  g.strokeStyle = C.wine;
  const ring = (n: number, d: number, pr: number, fill: string, off: number) => {
    g.fillStyle = fill;
    for (let i = 0; i < n; i++) {
      const a = off + (i / n) * Math.PI * 2;
      g.beginPath();
      g.arc(Math.cos(a) * d * r, Math.sin(a) * d * r, pr * r, 0, Math.PI * 2);
      g.fill();
      g.stroke();
    }
  };
  ring(5, 0.56, 0.44, color, 0);
  ring(5, 0.34, 0.34, light, 0.6);
  g.beginPath();
  g.arc(0, 0, r * 0.3, 0, Math.PI * 2);
  g.fillStyle = color;
  g.fill();
  g.beginPath();
  g.arc(0, 0, r * 0.22, 0.3, Math.PI * 1.7);
  g.moveTo(r * 0.1, 0);
  g.arc(0, 0, r * 0.1, 0, Math.PI * 1.3);
  g.stroke();
  g.restore();
}

/** One pressed heart: a single petal. */
export function petal(g: CanvasRenderingContext2D, x: number, y: number, s: number, turn = 0): void {
  g.save();
  g.translate(x, y);
  g.rotate(turn);
  drawSuit(g, 'H', 0, 0, s, C.rose);
  g.beginPath();
  g.ellipse(-s * 0.2, -s * 0.16, s * 0.12, s * 0.07, -0.7, 0, Math.PI * 2);
  g.fillStyle = C.blush;
  g.fill();
  g.restore();
}

/** The queen of spades as a sign: a black thorn branch in a dark seal. */
export function thorn(g: CanvasRenderingContext2D, x: number, y: number, r: number): void {
  g.save();
  g.translate(x, y);
  g.beginPath();
  g.arc(0, 0, r, 0, Math.PI * 2);
  g.fillStyle = C.ink;
  g.fill();
  g.lineWidth = Math.max(0.8, r * 0.12);
  g.strokeStyle = C.gold;
  g.stroke();
  drawSuit(g, 'S', 0, 0, r * 1.15, C.page);
  g.restore();
}

function leaf(g: CanvasRenderingContext2D, x: number, y: number, len: number, angle: number, color: string): void {
  g.save();
  g.translate(x, y);
  g.rotate(angle);
  g.beginPath();
  g.moveTo(0, 0);
  g.quadraticCurveTo(len * 0.5, -len * 0.32, len, 0);
  g.quadraticCurveTo(len * 0.5, len * 0.32, 0, 0);
  g.fillStyle = color;
  g.fill();
  g.restore();
}

/** What grows on the cards: rosebud (hearts), lily (diamonds), clover (clubs), bramble (spades). */
function plant(g: CanvasRenderingContext2D, suit: Suit, s: number): void {
  const ink = SUIT_INK[suit];
  g.lineCap = 'round';
  g.lineJoin = 'round';
  g.strokeStyle = suit === 'S' ? C.ink : C.stem;
  g.lineWidth = s * 0.05;
  g.beginPath();
  g.moveTo(0, 0.55 * s);
  g.quadraticCurveTo(suit === 'S' ? 0.2 * s : 0.08 * s, 0.2 * s, 0, -0.06 * s);
  g.stroke();
  if (suit !== 'S') {
    leaf(g, 0.03 * s, 0.36 * s, 0.32 * s, -0.5, C.stem);
    leaf(g, 0.04 * s, 0.28 * s, 0.3 * s, Math.PI + 0.55, C.stem);
  }
  if (suit === 'H') rose(g, 0, -0.18 * s, 0.32 * s, ink);
  else if (suit === 'D') {
    for (const a of [-0.8, 0.8, -0.4, 0.4, 0]) {
      g.save();
      g.translate(0, 0.02 * s);
      g.rotate(a);
      g.beginPath();
      g.moveTo(0, 0);
      g.quadraticCurveTo(0.16 * s, -0.3 * s, 0, -0.5 * s);
      g.quadraticCurveTo(-0.16 * s, -0.3 * s, 0, 0);
      g.fillStyle = a === 0 ? '#e2a548' : ink;
      g.fill();
      g.lineWidth = s * 0.018;
      g.strokeStyle = C.paper;
      g.stroke();
      g.restore();
    }
  } else if (suit === 'C') {
    drawSuit(g, 'C', 0, -0.2 * s, 0.56 * s, ink);
  } else {
    g.beginPath();
    for (const [x, y, d] of [[0.1, 0.32, 1], [0.1, 0.12, -1], [0.05, -0.02, 1]] as const) {
      g.moveTo((x - 0.02) * s, (y + 0.07) * s);
      g.lineTo((x + d * 0.17) * s, (y - 0.02) * s);
      g.lineTo((x - 0.02) * s, (y - 0.05) * s);
    }
    g.fillStyle = C.ink;
    g.fill();
    drawSuit(g, 'S', 0, -0.26 * s, 0.5 * s, ink);
  }
}

/** Court cards: the plant with a garden glove-pin (J), a crown of petals (Q) or a gold frame and crown (K). */
function court(g: CanvasRenderingContext2D, rank: string, suit: Suit, s: number): void {
  g.fillStyle = C.gold;
  g.strokeStyle = C.wine;
  g.lineWidth = s * 0.025;
  g.lineJoin = 'round';
  g.save();
  g.translate(0, -0.62 * s);
  g.beginPath();
  if (rank === 'K') {
    g.moveTo(-0.26 * s, 0.12 * s);
    for (const [x, y] of [[-0.3, -0.14], [-0.13, 0], [0, -0.2], [0.13, 0], [0.3, -0.14], [0.26, 0.12]] as const) g.lineTo(x * s, y * s);
    g.closePath();
  } else if (rank === 'Q') {
    for (let i = 0; i < 5; i++) {
      const x = (i - 2) * 0.12 * s;
      g.moveTo(x + 0.075 * s, 0);
      g.arc(x, -Math.cos((i - 2) * 0.6) * 0.08 * s, 0.075 * s, 0, Math.PI * 2);
    }
    g.rect(-0.3 * s, 0.02 * s, 0.6 * s, 0.08 * s);
  } else {
    g.moveTo(-0.22 * s, 0.09 * s);
    g.quadraticCurveTo(-0.2 * s, -0.16 * s, 0.06 * s, -0.12 * s);
    g.quadraticCurveTo(0.2 * s, -0.1 * s, 0.22 * s, 0.09 * s);
    g.closePath();
    g.moveTo(0.1 * s, -0.1 * s);
    g.quadraticCurveTo(0.3 * s, -0.3 * s, 0.36 * s, -0.14 * s);
  }
  g.fill();
  g.stroke();
  g.restore();
  g.save();
  g.translate(0, 0.06 * s);
  plant(g, suit, s * 0.92);
  g.restore();
}

/** `pale`: cannot be played now, faded like an old page. */
export function paintFace(g: CanvasRenderingContext2D, card: Card, w: number, h: number, pale = false): void {
  const suit = card[1] as Suit;
  const queen = card === 'QS';
  paintBlank(g, w, h, queen ? C.ink : suit === 'H' ? '#fff1f0' : C.paper);
  const text = card[0] === 'T' ? '10' : card[0]!;
  const ink = queen ? C.page : SUIT_INK[suit];
  if (queen) {
    // the one dark card of the album
    roundRect(g, w * 0.05, w * 0.05, w * 0.9, h - w * 0.1, w * 0.05);
    g.lineWidth = Math.max(0.8, w * 0.02);
    g.strokeStyle = C.gold;
    g.stroke();
  }
  g.fillStyle = ink;
  g.textAlign = 'center';
  g.textBaseline = 'alphabetic';
  g.font = `700 ${w * (text === '10' ? 0.42 : 0.52)}px ${TITLE}`;
  g.fillText(text, w * 0.21, w * 0.42, w * 0.36);
  drawSuit(g, suit, w * 0.21, w * 0.6, w * 0.27, ink);
  g.save();
  g.translate(w * 0.62, h * 0.58);
  const s = w * 0.62;
  if (queen) {
    g.strokeStyle = C.roseHi;
    g.lineWidth = s * 0.05;
    g.lineCap = 'round';
    g.beginPath();
    g.moveTo(-0.28 * s, 0.6 * s);
    g.bezierCurveTo(0.5 * s, 0.4 * s, -0.42 * s, -0.1 * s, 0.14 * s, -0.4 * s);
    g.stroke();
    g.beginPath();
    for (const [x, y, dx, dy] of [[0.07, 0.36, 0.22, 0.08], [-0.02, 0.18, -0.22, 0], [-0.08, -0.04, -0.2, -0.12], [0.02, -0.2, 0.22, -0.02]] as const) {
      g.moveTo((x - 0.04) * s, (y + 0.06) * s);
      g.lineTo((x + dx) * s, (y + dy) * s);
      g.lineTo((x + 0.03) * s, (y - 0.06) * s);
    }
    g.fillStyle = C.roseHi;
    g.fill();
    g.save();
    g.translate(0.12 * s, -0.05 * s);
    g.scale(1.1, 1.1);
    drawSuit(g, 'S', 0, -0.42 * s, 0.4 * s, C.page);
    g.restore();
  } else if ('JQK'.includes(text)) court(g, text, suit, s);
  else plant(g, suit, s);
  g.restore();
  if (!pale) return;
  roundRect(g, 0.5, 0.5, w - 1, h - 1, w * 0.07);
  g.fillStyle = 'rgba(226,212,204,.66)';
  g.fill();
}

/** Marbled endpaper: wine with fine rose lines and a gold frame. */
function paintBack(g: CanvasRenderingContext2D, w: number, h: number): void {
  paintBlank(g, w, h);
  const m = w * 0.055;
  roundRect(g, m, m, w - 2 * m, h - 2 * m, w * 0.05);
  g.fillStyle = C.wineHi;
  g.fill();
  g.save();
  g.clip();
  const t = w * 0.3;
  for (let r = 0; r * t * 0.86 < h + t; r++) for (let i = 0; i * t < w + t; i++) rose(g, i * t + (r % 2 ? t / 2 : 0), r * t * 0.86, t * 0.32, r % 2 ? C.wine : C.rose, C.roseHi, i + r);
  g.restore();
  roundRect(g, m, m, w - 2 * m, h - 2 * m, w * 0.05);
  g.lineWidth = Math.max(0.8, w * 0.025);
  g.strokeStyle = C.gold;
  g.stroke();
}

export const SKIN: TableSkin = {
  id: 'thorn-queen',
  face: C.paper,
  edge: 'rgba(74,22,38,.6)',
  radius: 0.07,
  suits: SUIT_INK,
  rankFont: TITLE,
  font: HUD,
  text: C.ink,
  accent: C.rose,
  plate: C.paper,
  back: paintBack,
};

// ---------------------------------------------------------------- the album

/** Cloth cover, page with a fine border, and pressed plants in the corners. */
export function paintAlbum(g: CanvasRenderingContext2D, w: number, h: number, L: Layout, pages: boolean): void {
  g.fillStyle = C.wine;
  g.fillRect(0, 0, w, h);
  const y = INFO_H;
  g.fillStyle = C.page;
  g.fillRect(3, y, w - 6, h - y - 3);
  // laid paper
  g.beginPath();
  for (let k = y + 7; k < h; k += 7) {
    g.moveTo(3, k + 0.5);
    g.lineTo(w - 3, k + 0.5);
  }
  g.strokeStyle = 'rgba(139,47,69,.045)';
  g.lineWidth = 1;
  g.stroke();
  g.strokeStyle = 'rgba(201,163,90,.7)';
  g.strokeRect(6.5, y + 3.5, w - 13, h - y - 10);
  if (pages) return;
  const t = L.trick;
  const r = Math.min(L.trickBox.h * 0.5, t.dx * 1.3);
  // a pressed wreath under the trick
  g.globalAlpha = 0.34;
  const n = 14;
  for (let i = 0; i < n; i++) {
    const a = (i / n) * Math.PI * 2;
    leaf(g, t.x + Math.cos(a) * r * 0.92, t.y + Math.sin(a) * r * 0.92, r * 0.32, a + 1.9, C.stem);
    leaf(g, t.x + Math.cos(a) * r * 0.92, t.y + Math.sin(a) * r * 0.92, r * 0.26, a + 0.9, C.stem);
  }
  for (const a of [0.8, 2.35, 3.9, 5.5]) rose(g, t.x + Math.cos(a) * r * 0.92, t.y + Math.sin(a) * r * 0.92, r * 0.13, C.roseHi, C.blush, a);
  // corner sprigs where there is room
  if (w > 620) {
    for (const d of [-1, 1]) {
      const x0 = d < 0 ? 26 : w - 26;
      const y0 = h - 30;
      const s = Math.min(h * 0.3, 190);
      g.save();
      g.translate(x0, y0);
      g.scale(-d, 1);
      g.beginPath();
      g.moveTo(0, 0);
      g.quadraticCurveTo(s * 0.16, -s * 0.6, s * 0.5, -s);
      g.strokeStyle = C.stem;
      g.lineWidth = 3;
      g.stroke();
      for (let i = 1; i < 6; i++) {
        const k = i / 6;
        const px = 2 * k * (1 - k) * s * 0.16 + k * k * s * 0.5;
        const py = -2 * k * (1 - k) * s * 0.6 - k * k * s;
        leaf(g, px, py, s * 0.2, -0.2, C.stem);
        leaf(g, px, py, s * 0.2, -2.3, C.stem);
      }
      rose(g, s * 0.5, -s, s * 0.13, C.roseHi, C.blush);
      g.restore();
    }
  }
  g.globalAlpha = 1;
}

// ---------------------------------------------------------------- labels

export function label(g: CanvasRenderingContext2D, text: string, x: number, y: number, size: number, o: { color?: string; align?: CanvasTextAlign; weight?: number; max?: number; font?: string } = {}): void {
  g.font = `${o.weight ?? 700} ${size}px ${o.font ?? HUD}`;
  g.textAlign = o.align ?? 'center';
  g.textBaseline = 'middle';
  g.fillStyle = o.color ?? C.ink;
  g.fillText(text, x, y + size * 0.05, o.max);
}

export const measure = (g: CanvasRenderingContext2D, text: string, size: number): number => {
  g.font = `700 ${size}px ${HUD}`;
  return g.measureText(text).width;
};

/** A paper slip held by a photo corner on each side. */
export function drawSlip(g: CanvasRenderingContext2D, text: string, cx: number, cy: number, size: number, max: number, o: { bg?: string; fg?: string } = {}): void {
  const tw = Math.min(max - size * 1.3, measure(g, text, size));
  const w = tw + size * 1.3;
  const h = size * 1.55;
  g.fillStyle = o.bg ?? C.wine;
  g.fillRect(cx - w / 2, cy - h / 2, w, h);
  g.strokeStyle = C.gold;
  g.lineWidth = 1.2;
  g.strokeRect(cx - w / 2 + 2, cy - h / 2 + 2, w - 4, h - 4);
  label(g, text, cx, cy, size, { color: o.fg ?? C.page, max: tw });
}

/** Points of this hand as pressed petals: hearts from the left, the thorn seal at the end, then the sum. */
export function drawPetals(g: CanvasRenderingContext2D, x: number, y: number, w: number, s: number, hearts: number, queen: boolean, o: { sum?: boolean; pop?: number } = {}): void {
  const sum = hearts + (queen ? 13 : 0);
  const sumW = o.sum ? s * 1.5 : 0;
  const seal = queen ? s * 1.25 : 0;
  const room = w - sumW - seal - s;
  const step = hearts > 1 ? Math.min(s * 0.82, room / (hearts - 1)) : 0;
  for (let i = 0; i < hearts; i++) petal(g, x + s / 2 + i * step, y, s * (i === hearts - 1 ? 1 + 0.5 * (o.pop ?? 0) : 1), ((i % 3) - 1) * 0.28);
  if (queen) thorn(g, x + (hearts ? s + (hearts - 1) * step : 0) + s * 0.62, y, s * 0.56);
  if (o.sum) label(g, String(sum), x + w, y, s * 1.12, { align: 'right', weight: 800, color: sum ? C.wineHi : C.dim });
}

export interface SeatLook {
  name: string;
  score: number;
  color: string;
  turn: boolean;
  /** Small note instead of the petals (while passing). */
  note: string | null;
  hearts: number;
  queen: boolean;
  /** 1 .. 0 while a new petal settles. */
  pop: number;
  target: boolean;
}

export function drawSeat(g: CanvasRenderingContext2D, r: Rect, k: number, s: SeatLook): void {
  const tall = r.h > 50 * k;
  if (s.turn || s.target) {
    g.fillStyle = s.turn ? C.rose : C.gold;
    g.fillRect(r.x - 3, r.y - 3, r.w + 6, r.h + 6);
  }
  g.fillStyle = s.turn ? '#ffe9e6' : C.paper;
  g.fillRect(r.x, r.y, r.w, r.h);
  g.strokeStyle = C.wine;
  g.lineWidth = 1.3;
  g.strokeRect(r.x + 0.5, r.y + 0.5, r.w - 1, r.h - 1);
  // ribbon in the seat colour
  g.fillStyle = s.color;
  g.beginPath();
  g.moveTo(r.x + 5 * k, r.y);
  g.lineTo(r.x + 12 * k, r.y);
  g.lineTo(r.x + 12 * k, r.y + 17 * k);
  g.lineTo(r.x + 8.5 * k, r.y + 13.5 * k);
  g.lineTo(r.x + 5 * k, r.y + 17 * k);
  g.closePath();
  g.fill();
  g.lineWidth = 0.8;
  g.stroke();
  const score = String(s.score);
  const sw = score.length * 9.4 * k + 3;
  const room = r.w - (tall ? 19 * k : 22 * k + sw);
  let name = s.name;
  // Narrow a little if need be; a much longer name is cut short instead of being crushed.
  while (name.length > 2 && measure(g, name, 14 * k) > room * 1.2) name = `${name.replace(/…$/, '').slice(0, -1).trimEnd()}…`;
  label(g, name, r.x + 16 * k, r.y + 12 * k, 14 * k, { align: 'left', max: room });
  if (tall) {
    label(g, score, r.x + 6 * k, r.y + 29.5 * k, 19 * k, { align: 'left', font: TITLE, color: C.wine });
    label(g, 'in all', r.x + 6 * k + sw + 1, r.y + 30.5 * k, 12.5 * k, { align: 'left', weight: 500, color: C.dim, max: r.w - sw - 10 * k });
  } else label(g, score, r.x + r.w - 5 * k, r.y + 12 * k, 19 * k, { align: 'right', font: TITLE, color: C.wine });
  const y = r.y + r.h - 11.5 * k;
  if (s.note !== null) label(g, s.note, r.x + 6 * k, y, 12.5 * k, { align: 'left', color: C.dim, max: r.w - 12 * k });
  else if (s.hearts || s.queen) drawPetals(g, r.x + 5 * k, y, r.w - 10 * k, 12.5 * k, s.hearts, s.queen, { sum: true, pop: s.pop });
  else label(g, 'No points', r.x + 6 * k, y, 12.5 * k, { align: 'left', weight: 500, color: C.dim, max: r.w - 12 * k });
}

/** Empty place for a card. */
export function drawPlace(g: CanvasRenderingContext2D, x: number, y: number, w: number, lit: boolean): void {
  const h = w * 1.4;
  roundRect(g, x - w / 2, y - h / 2, w, h, w * 0.07);
  g.fillStyle = 'rgba(255,253,246,.72)';
  g.fill();
  g.setLineDash([5, 4]);
  g.lineWidth = lit ? 2.2 : 1.4;
  g.strokeStyle = lit ? C.rose : C.dim;
  g.stroke();
  g.setLineDash([]);
}

/** Arrow pointing the way the cards go; `angle` 0 = right. */
export function drawArrow(g: CanvasRenderingContext2D, x: number, y: number, len: number, angle: number): void {
  g.save();
  g.translate(x, y);
  g.rotate(angle);
  g.lineCap = 'round';
  g.lineJoin = 'round';
  g.lineWidth = 3;
  g.strokeStyle = C.rose;
  g.beginPath();
  g.moveTo(-len / 2, 0);
  g.lineTo(len / 2, 0);
  g.moveTo(len / 2 - 6, -6);
  g.lineTo(len / 2, 0);
  g.lineTo(len / 2 - 6, 6);
  g.stroke();
  g.restore();
}

/** Shooting the moon: the whole page blooms. `t` 0..1. */
export function drawBloom(g: CanvasRenderingContext2D, w: number, h: number, t: number): void {
  const n = 26;
  for (let i = 0; i < n; i++) {
    const a = i * 2.39996;
    const d = Math.sqrt((i + 0.5) / n);
    const x = w / 2 + Math.cos(a) * d * w * 0.56;
    const y = h / 2 + Math.sin(a) * d * h * 0.56;
    const k = Math.max(0, Math.min(1, t * 2.2 - d * 1.2));
    if (k > 0) rose(g, x, y, k * (15 + (i % 4) * 7), i % 3 ? C.roseHi : C.rose, C.blush, a);
  }
}
