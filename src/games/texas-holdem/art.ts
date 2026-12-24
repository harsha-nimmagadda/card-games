/** Neon River artwork: jumbo-index cards, the roadside table, the neon rail, seats and tags. Everything is drawn here. */
import { CARD_RATIO, drawSuit, paintBlank, roundRect, type TableSkin } from '../../cards/render';
import type { Card, Suit } from '../../cards/deck';
import type { ChipColor } from '../../kits/chips';
import type { Layout, Rect } from './layout';

export const C = {
  night: '#141a26',
  nightHi: '#222b3d',
  felt: '#1c5a62',
  feltHi: '#2a7780',
  feltLo: '#123e46',
  neon: '#ff7a5c',
  neonHot: '#ffd9c9',
  rail: '#5b2320',
  railHi: '#8a3a30',
  cream: '#f3e4c4',
  amber: '#ffc56b',
  dim: '#a9b6c4',
};
export const HUD = "'Barlow Condensed', 'Arial Narrow', 'Roboto Condensed', sans-serif";
export const SIGN = "'Yellowtail', 'Brush Script MT', cursive";

export const SUIT_INK: Record<Suit, string> = { S: '#1b2438', H: '#c9302c', D: '#d2670e', C: '#1a6b4f' };

/** Colours differ by value and by number of stripes in the label beside them; the amount is always written too. */
export const CHIPS: ChipColor[] = [
  { value: 1000, fill: '#f3e4c4', edge: '#5b2320' },
  { value: 500, fill: '#6b3fa0', edge: '#f3e4c4' },
  { value: 100, fill: '#20283a', edge: '#ffc56b' },
  { value: 25, fill: '#23806a', edge: '#f3e4c4' },
  { value: 5, fill: '#d94f3a', edge: '#f3e4c4' },
  { value: 1, fill: '#5d8fb8', edge: '#f3e4c4' },
];

// ---------------------------------------------------------------- cards

/** Motel-sign emblems: a crown, a cocktail glass and a room key, drawn as bent tubes. */
function emblem(g: CanvasRenderingContext2D, rank: string, s: number): void {
  g.beginPath();
  if (rank === 'K') {
    g.moveTo(-0.42 * s, 0.28 * s);
    g.lineTo(-0.48 * s, -0.24 * s);
    g.lineTo(-0.2 * s, 0.02 * s);
    g.lineTo(0, -0.38 * s);
    g.lineTo(0.2 * s, 0.02 * s);
    g.lineTo(0.48 * s, -0.24 * s);
    g.lineTo(0.42 * s, 0.28 * s);
    g.closePath();
    g.moveTo(-0.4 * s, 0.42 * s);
    g.lineTo(0.4 * s, 0.42 * s);
  } else if (rank === 'Q') {
    g.moveTo(-0.42 * s, -0.36 * s);
    g.lineTo(0.42 * s, -0.36 * s);
    g.lineTo(0, 0.08 * s);
    g.closePath();
    g.moveTo(0, 0.08 * s);
    g.lineTo(0, 0.42 * s);
    g.moveTo(-0.24 * s, 0.42 * s);
    g.lineTo(0.24 * s, 0.42 * s);
    g.moveTo(-0.08 * s, -0.16 * s);
    g.lineTo(0.3 * s, -0.52 * s);
  } else {
    g.moveTo(0.02 * s, -0.2 * s);
    g.arc(-0.2 * s, -0.2 * s, 0.22 * s, 0, Math.PI * 2);
    g.moveTo(-0.05 * s, -0.04 * s);
    g.lineTo(0.38 * s, 0.4 * s);
    g.moveTo(0.2 * s, 0.22 * s);
    g.lineTo(0.34 * s, 0.08 * s);
    g.moveTo(0.32 * s, 0.34 * s);
    g.lineTo(0.46 * s, 0.2 * s);
  }
  g.stroke();
}

/** Big corner index, big suit: readable at the size of an opponent's cards. */
export function paintFace(g: CanvasRenderingContext2D, card: Card, w: number, h: number): void {
  paintBlank(g, w, h);
  const suit = card[1] as Suit;
  const ink = SUIT_INK[suit];
  const label = card[0] === 'T' ? '10' : card[0]!;
  g.fillStyle = ink;
  g.textAlign = 'center';
  g.textBaseline = 'alphabetic';
  g.font = `700 ${w * 0.56}px ${HUD}`;
  const cx = w * 0.27;
  g.fillText(label, cx, w * 0.5, w * 0.46);
  drawSuit(g, suit, cx, w * 0.68, w * 0.26, ink);
  if ('JQK'.includes(label)) {
    g.save();
    g.translate(w * 0.63, h * 0.66);
    g.lineJoin = 'round';
    g.lineCap = 'round';
    g.strokeStyle = ink;
    g.globalAlpha = 0.22;
    g.lineWidth = w * 0.13;
    emblem(g, label, w * 0.52);
    g.globalAlpha = 1;
    g.lineWidth = Math.max(1, w * 0.045);
    emblem(g, label, w * 0.52);
    g.restore();
  } else {
    drawSuit(g, suit, w * 0.62, h * 0.68, w * (label === 'A' ? 0.62 : 0.5), ink);
  }
}

/** Oxblood back with a neon arrow, like a sign pointing off the highway. */
function paintBack(g: CanvasRenderingContext2D, w: number, h: number): void {
  paintBlank(g, w, h);
  const m = w * 0.07;
  roundRect(g, m, m, w - 2 * m, h - 2 * m, w * 0.07);
  g.fillStyle = C.rail;
  g.fill();
  g.save();
  g.clip();
  g.strokeStyle = 'rgba(255,122,92,.28)';
  g.lineWidth = Math.max(0.7, w * 0.03);
  for (let y = -h * 0.2; y < h * 1.2; y += w * 0.2) {
    g.beginPath();
    g.moveTo(0, y);
    g.lineTo(w / 2, y + w * 0.24);
    g.lineTo(w, y);
    g.stroke();
  }
  g.restore();
  g.fillStyle = C.rail;
  g.beginPath();
  g.ellipse(w / 2, h / 2, w * 0.29, w * 0.29, 0, 0, Math.PI * 2);
  g.fill();
  g.strokeStyle = C.amber;
  g.lineWidth = Math.max(1, w * 0.035);
  g.stroke();
  drawSuit(g, 'S', w / 2, h / 2, w * 0.3, C.cream);
}

export const SKIN: TableSkin = {
  id: 'neon-river',
  face: '#faf0da',
  edge: 'rgba(20,26,38,.55)',
  radius: 0.1,
  suits: SUIT_INK,
  rankFont: HUD,
  font: HUD,
  text: C.cream,
  accent: C.amber,
  plate: C.night,
  back: paintBack,
};

// ---------------------------------------------------------------- table

const tablePath = (g: CanvasRenderingContext2D, r: Rect, inset: number) =>
  roundRect(g, r.x + inset, r.y + inset, r.w - 2 * inset, r.h - 2 * inset, Math.min(r.w, r.h) * 0.3 - inset * 0.6);

export function paintTable(g: CanvasRenderingContext2D, w: number, h: number, L: Layout): void {
  g.fillStyle = C.night;
  g.fillRect(0, 0, w, h);
  // floorboards
  g.strokeStyle = 'rgba(255,255,255,.025)';
  g.lineWidth = 1;
  g.beginPath();
  for (let y = 9; y < h; y += 18) {
    g.moveTo(0, y);
    g.lineTo(w, y);
  }
  g.stroke();
  const r = L.table;
  const rail = Math.max(9, 13 * L.u);
  g.save();
  g.shadowColor = 'rgba(0,0,0,.6)';
  g.shadowBlur = 24;
  g.shadowOffsetY = 8;
  tablePath(g, r, 0);
  g.fillStyle = C.rail;
  g.fill();
  g.restore();
  tablePath(g, r, 1.5);
  g.lineWidth = 2;
  g.strokeStyle = C.railHi;
  g.stroke();
  tablePath(g, r, rail);
  const f = g.createRadialGradient(w / 2, r.y + r.h * 0.45, 10, w / 2, r.y + r.h * 0.5, Math.max(r.w, r.h) * 0.62);
  f.addColorStop(0, C.feltHi);
  f.addColorStop(0.55, C.felt);
  f.addColorStop(1, C.feltLo);
  g.fillStyle = f;
  g.fill();
  g.lineWidth = 3;
  g.strokeStyle = 'rgba(0,0,0,.35)';
  g.stroke();
  tablePath(g, r, rail + 8);
  g.setLineDash([7, 6]);
  g.lineWidth = 1.2;
  g.strokeStyle = 'rgba(243,228,196,.22)';
  g.stroke();
  g.setLineDash([]);
  // five printed places for the shared cards
  const b = L.board;
  for (let i = 0; i < 5; i++) {
    roundRect(g, b.x + i * (L.boardW + L.gap), b.y, L.boardW, b.h, L.boardW * 0.1);
    g.fillStyle = 'rgba(10,34,40,.38)';
    g.fill();
    g.lineWidth = 1.2;
    g.strokeStyle = 'rgba(243,228,196,.3)';
    g.stroke();
  }
}

/** The neon tube around the rail with its glow, painted once per size; the caller only changes its brightness. */
export class NeonRail {
  private img: HTMLCanvasElement | null = null;
  private key = '';

  draw(g: CanvasRenderingContext2D, w: number, h: number, L: Layout, light: number): void {
    const dpr = Math.min(2, window.devicePixelRatio || 1);
    const key = `${w}|${h}|${dpr}|${L.u}`;
    if (key !== this.key || !this.img) {
      const c = document.createElement('canvas');
      c.width = Math.ceil(w * dpr);
      c.height = Math.ceil(h * dpr);
      const k = c.getContext('2d')!;
      k.scale(dpr, dpr);
      const inset = Math.max(9, 13 * L.u) * 0.5;
      k.shadowColor = C.neon;
      k.shadowBlur = 22 * dpr;
      k.strokeStyle = C.neon;
      k.lineWidth = 3;
      tablePath(k, L.table, inset);
      k.stroke();
      k.shadowBlur = 8 * dpr;
      k.stroke();
      k.shadowBlur = 0;
      k.lineWidth = 1.2;
      k.strokeStyle = C.neonHot;
      k.stroke();
      this.img = c;
      this.key = key;
    }
    g.save();
    g.globalAlpha = Math.max(0, Math.min(1, light));
    g.drawImage(this.img, 0, 0, w, h);
    g.restore();
  }
}

// ---------------------------------------------------------------- labels

export function label(g: CanvasRenderingContext2D, text: string, x: number, y: number, size: number, o: { color?: string; align?: CanvasTextAlign; weight?: number; max?: number; font?: string } = {}): void {
  g.font = `${o.weight ?? 600} ${size}px ${o.font ?? HUD}`;
  g.textAlign = o.align ?? 'center';
  g.textBaseline = 'middle';
  g.fillStyle = o.color ?? C.cream;
  g.fillText(text, x, y + size * 0.04, o.max);
}

export interface SeatLook {
  name: string;
  stack: string;
  color: string;
  dealer: boolean;
  turn: boolean;
  won: boolean;
  /** Folded or out of chips. */
  faded: boolean;
  bot: boolean;
  /** 0..1 of the turn time left. */
  timer?: number;
}

/** A name plate like a motel key tag: seat-coloured end with a punched hole, name over stack. */
export function drawSeat(g: CanvasRenderingContext2D, r: Rect, s: SeatLook, u: number): void {
  const rad = 7 * u;
  g.save();
  if (s.turn || s.won) {
    roundRect(g, r.x - 4, r.y - 4, r.w + 8, r.h + 8, rad + 4);
    g.fillStyle = s.won ? 'rgba(255,197,107,.4)' : 'rgba(255,122,92,.4)';
    g.fill();
  }
  roundRect(g, r.x, r.y, r.w, r.h, rad);
  g.fillStyle = s.faded ? '#1a2130' : C.nightHi;
  g.fill();
  g.save();
  g.clip();
  g.globalAlpha = s.faded ? 0.4 : 1;
  g.fillStyle = s.color;
  g.fillRect(r.x, r.y, 11 * u, r.h);
  g.fillStyle = C.night;
  g.beginPath();
  g.arc(r.x + 5.5 * u, r.y + r.h / 2, 2.6 * u, 0, Math.PI * 2);
  g.fill();
  if (s.timer !== undefined) {
    g.fillStyle = s.timer < 0.25 ? '#ff4d4d' : C.neon;
    g.fillRect(r.x, r.y + r.h - 3 * u, r.w * Math.max(0, Math.min(1, s.timer)), 3 * u);
  }
  g.restore();
  roundRect(g, r.x, r.y, r.w, r.h, rad);
  g.lineWidth = s.turn || s.won ? 2.5 : 1;
  g.strokeStyle = s.won ? C.amber : s.turn ? C.neon : 'rgba(243,228,196,.28)';
  g.stroke();
  const x = r.x + 17 * u;
  const right = s.dealer ? 23 * u : 6 * u;
  label(g, s.name, x, r.y + r.h * 0.3, 14.5 * u, { align: 'left', weight: 600, max: r.w - 17 * u - right, color: s.faded ? C.dim : C.cream });
  label(g, s.stack, x, r.y + r.h * 0.7, 16.5 * u, { align: 'left', weight: 700, max: r.w - 17 * u - right, color: s.faded ? C.dim : C.amber });
  if (s.dealer) {
    const bx = r.x + r.w - 13 * u;
    const by = r.y + r.h / 2;
    g.beginPath();
    g.arc(bx, by, 9 * u, 0, Math.PI * 2);
    g.fillStyle = C.cream;
    g.fill();
    g.lineWidth = 1.5 * u;
    g.strokeStyle = C.rail;
    g.stroke();
    label(g, 'D', bx, by, 13 * u, { weight: 700, color: C.rail });
  }
  g.restore();
}

/** Small ticket for an action or a result. Returns its width. */
export function drawTag(g: CanvasRenderingContext2D, text: string, cx: number, cy: number, size: number, max: number, o: { bg?: string; fg?: string; line?: string } = {}): number {
  g.save();
  g.font = `600 ${size}px ${HUD}`;
  const tw = Math.min(max - size * 0.9, g.measureText(text).width);
  const w = tw + size * 0.9;
  const h = size * 1.35;
  roundRect(g, cx - w / 2, cy - h / 2, w, h, 3);
  g.fillStyle = o.bg ?? 'rgba(20,26,38,.86)';
  g.fill();
  if (o.line) {
    g.lineWidth = 1.2;
    g.strokeStyle = o.line;
    g.stroke();
  }
  label(g, text, cx, cy, size, { weight: 600, color: o.fg ?? C.cream, max: tw });
  g.restore();
  return w;
}

/** Sign lettering with a soft tube glow (two wide strokes instead of a per-frame blur). */
export function neonText(g: CanvasRenderingContext2D, text: string, cx: number, cy: number, size: number, max: number, color = C.neon): void {
  g.save();
  g.font = `400 ${size}px ${SIGN}`;
  g.textAlign = 'center';
  g.textBaseline = 'middle';
  g.lineJoin = 'round';
  g.strokeStyle = 'rgba(20,26,38,.75)';
  g.lineWidth = size * 0.34;
  g.strokeText(text, cx, cy, max);
  g.strokeStyle = color;
  g.globalAlpha = 0.45;
  g.lineWidth = size * 0.14;
  g.strokeText(text, cx, cy, max);
  g.globalAlpha = 1;
  g.fillStyle = C.neonHot;
  g.fillText(text, cx, cy, max);
  g.restore();
}

export const cardHeight = (w: number): number => w * CARD_RATIO;
