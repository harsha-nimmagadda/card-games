/** Diya Night artwork: the courtyard, the growing rangoli, diyas, cards, seats and labels. Everything is drawn here. */
import { CARD_RATIO, drawSuit, paintBlank, roundRect, type TableSkin } from '../../cards/render';
import type { Card, Suit } from '../../cards/deck';
import type { ChipColor } from '../../kits/chips';
import type { Layout, Rect } from './layout';

export const C = {
  plum: '#3a0f3d',
  plumHi: '#551c57',
  plumLo: '#22082a',
  gulal: '#d9366f',
  gulalHi: '#ff7fa8',
  marigold: '#f59e0b',
  peacock: '#14a098',
  flame: '#ffd166',
  cream: '#fff4dc',
  clay: '#b4532a',
  clayHi: '#dd8350',
  dim: '#d3b3cf',
};
export const HUD = "'Mukta', 'Noto Sans', 'Segoe UI', sans-serif";
export const TITLE = "'Rozha One', 'Playfair Display', Georgia, serif";

export const SUIT_INK: Record<Suit, string> = { S: '#2b1238', H: '#cf1f45', D: '#c25a00', C: '#0b6b65' };

/** Coins rather than casino chips: brass, silver, copper and enamel. */
export const COINS: ChipColor[] = [
  { value: 1000, fill: '#fff4dc', edge: '#d9366f' },
  { value: 500, fill: '#7c3aa8', edge: '#ffd166' },
  { value: 100, fill: '#14a098', edge: '#fff4dc' },
  { value: 50, fill: '#d9366f', edge: '#ffd166' },
  { value: 10, fill: '#f0b429', edge: '#8a5200' },
  { value: 1, fill: '#c06a3a', edge: '#ffd9b0' },
];

// ---------------------------------------------------------------- shapes

/** One petal pointing away from the centre, from radius a to b. */
function petal(g: CanvasRenderingContext2D, angle: number, a: number, b: number, half: number): void {
  const p = (r: number, t: number): [number, number] => [Math.cos(angle + t) * r, Math.sin(angle + t) * r];
  const m = a + (b - a) * 0.52;
  g.moveTo(...p(a, 0));
  g.quadraticCurveTo(...p(m, -half * 1.7), ...p(b, 0));
  g.quadraticCurveTo(...p(m, half * 1.7), ...p(a, 0));
}

export const RINGS = 8;
const RING_COLORS = [C.marigold, C.gulal, C.peacock, C.cream];

/** Ring `k` (0 = innermost) of a rangoli whose dark middle has radius `core`. */
export function drawRing(g: CanvasRenderingContext2D, k: number, core: number, outer: number): void {
  const step = (outer - core) / RINGS;
  const a = core + step * k;
  const b = a + step * 1.12;
  const count = 14 + k * 5;
  const color = RING_COLORS[k % RING_COLORS.length]!;
  g.beginPath();
  for (let i = 0; i < count; i++) petal(g, ((i + (k % 2) / 2) / count) * Math.PI * 2, a + step * 0.06, b, Math.PI / count);
  g.fillStyle = color;
  g.fill();
  // powder heart in each petal, and dots between the tips
  g.beginPath();
  for (let i = 0; i < count; i++) petal(g, ((i + (k % 2) / 2) / count) * Math.PI * 2, a + step * 0.22, a + step * 0.76, (Math.PI / count) * 0.45);
  g.fillStyle = color === C.cream ? C.gulal : C.cream;
  g.globalAlpha *= 0.75;
  g.fill();
  g.globalAlpha /= 0.75;
  g.beginPath();
  for (let i = 0; i < count; i++) {
    const t = ((i + 0.5 + (k % 2) / 2) / count) * Math.PI * 2;
    const r = a + step * 0.98;
    g.moveTo(Math.cos(t) * r + step * 0.09, Math.sin(t) * r);
    g.arc(Math.cos(t) * r, Math.sin(t) * r, step * 0.09, 0, Math.PI * 2);
  }
  g.fillStyle = C.flame;
  g.fill();
}

/** An oil lamp. `flame`: 0 = out (a wisp of smoke), 1 = burning, up to 1.6 for the player whose turn it is. */
export function drawDiya(g: CanvasRenderingContext2D, x: number, y: number, s: number, flame: number): void {
  if (flame > 0) {
    if (flame > 1) {
      g.fillStyle = 'rgba(255,209,102,.22)';
      g.beginPath();
      g.arc(x, y - s * 0.55, s * 1.05 * (flame - 0.2), 0, Math.PI * 2);
      g.fill();
    }
    const f = s * 0.78 * flame;
    const drop = (k: number, color: string) => {
      g.beginPath();
      g.moveTo(x, y - f * 1.5 * k - s * 0.05);
      g.quadraticCurveTo(x + f * 0.72 * k, y - f * 0.42 * k, x, y - s * 0.02);
      g.quadraticCurveTo(x - f * 0.72 * k, y - f * 0.42 * k, x, y - f * 1.5 * k - s * 0.05);
      g.fillStyle = color;
      g.fill();
    };
    drop(1, '#ff8a1f');
    drop(0.72, C.flame);
    drop(0.4, '#fffbe8');
  } else {
    g.beginPath();
    g.moveTo(x, y - s * 0.1);
    g.bezierCurveTo(x + s * 0.4, y - s * 0.5, x - s * 0.4, y - s * 0.7, x + s * 0.05, y - s * 1.15);
    g.lineWidth = s * 0.12;
    g.strokeStyle = 'rgba(255,244,220,.4)';
    g.stroke();
  }
  // clay bowl with a painted rim
  g.beginPath();
  g.moveTo(x - s, y - s * 0.12);
  g.quadraticCurveTo(x - s * 0.7, y + s * 0.72, x, y + s * 0.72);
  g.quadraticCurveTo(x + s * 0.7, y + s * 0.72, x + s, y - s * 0.12);
  g.quadraticCurveTo(x, y + s * 0.26, x - s, y - s * 0.12);
  g.fillStyle = C.clay;
  g.fill();
  g.lineWidth = s * 0.16;
  g.strokeStyle = C.clayHi;
  g.beginPath();
  g.moveTo(x - s, y - s * 0.12);
  g.quadraticCurveTo(x, y + s * 0.26, x + s, y - s * 0.12);
  g.stroke();
  g.fillStyle = C.cream;
  for (const k of [-0.42, 0, 0.42]) {
    g.beginPath();
    g.arc(x + k * s, y + s * (0.42 - Math.abs(k) * 0.3), s * 0.08, 0, Math.PI * 2);
    g.fill();
  }
}

// ---------------------------------------------------------------- cards

/** Court cards: a peacock feather (J), a lotus (Q) and a crown (K). */
function court(g: CanvasRenderingContext2D, rank: string, s: number, ink: string): void {
  if (rank === 'Q') {
    for (const [a, l, c] of [[-1.05, 0.46, C.gulal], [1.05, 0.46, C.gulal], [-0.55, 0.56, C.gulalHi], [0.55, 0.56, C.gulalHi], [0, 0.66, C.gulal]] as const) {
      g.save();
      g.translate(0, s * 0.3);
      g.beginPath();
      petal(g, a - Math.PI / 2, 0, l * s * 1.2, 0.34);
      g.fillStyle = c;
      g.fill();
      g.lineWidth = s * 0.03;
      g.strokeStyle = ink;
      g.stroke();
      g.restore();
    }
    g.beginPath();
    g.moveTo(-s * 0.45, s * 0.38);
    g.quadraticCurveTo(0, s * 0.52, s * 0.45, s * 0.38);
    g.lineWidth = s * 0.07;
    g.strokeStyle = C.peacock;
    g.stroke();
  } else if (rank === 'K') {
    g.beginPath();
    g.moveTo(-0.42 * s, 0.32 * s);
    g.lineTo(-0.46 * s, -0.06 * s);
    g.quadraticCurveTo(-0.3 * s, -0.02 * s, -0.24 * s, -0.22 * s);
    g.quadraticCurveTo(-0.08 * s, -0.16 * s, 0, -0.48 * s);
    g.quadraticCurveTo(0.08 * s, -0.16 * s, 0.24 * s, -0.22 * s);
    g.quadraticCurveTo(0.3 * s, -0.02 * s, 0.46 * s, -0.06 * s);
    g.lineTo(0.42 * s, 0.32 * s);
    g.closePath();
    g.fillStyle = C.marigold;
    g.fill();
    g.lineWidth = s * 0.04;
    g.strokeStyle = ink;
    g.stroke();
    g.fillStyle = ink;
    g.fillRect(-0.42 * s, 0.17 * s, 0.84 * s, 0.05 * s);
    for (const [x, y, c] of [[-0.24, 0.03, C.peacock], [0, -0.08, C.gulal], [0.24, 0.03, C.peacock]] as const) {
      g.beginPath();
      g.arc(x * s, y * s, 0.07 * s, 0, Math.PI * 2);
      g.fillStyle = c;
      g.fill();
    }
  } else {
    g.lineCap = 'round';
    g.lineWidth = s * 0.05;
    g.strokeStyle = C.peacock;
    g.beginPath();
    g.moveTo(-0.3 * s, 0.5 * s);
    g.quadraticCurveTo(-0.1 * s, 0.2 * s, 0.06 * s, -0.1 * s);
    g.stroke();
    const eye = (r: number, c: string) => {
      g.beginPath();
      petal(g, -1.05, -r * 0.7, r * 1.15, 0.9);
      g.ellipse(0.1 * s, -0.17 * s, r * 0.8, r, 0.45, 0, Math.PI * 2);
      g.fillStyle = c;
      g.fill();
    };
    eye(0.36 * s, C.peacock);
    eye(0.24 * s, C.marigold);
    eye(0.14 * s, ink);
  }
}

/** Big corner rank, readable even in the row behind a name plate. */
export function paintFace(g: CanvasRenderingContext2D, card: Card, w: number, h: number): void {
  paintBlank(g, w, h);
  const suit = card[1] as Suit;
  const ink = SUIT_INK[suit];
  const label = card[0] === 'T' ? '10' : card[0]!;
  g.textAlign = 'center';
  g.textBaseline = 'alphabetic';
  g.fillStyle = ink;
  g.font = `400 ${w * 0.5}px ${TITLE}`;
  g.fillText(label, w * 0.28, w * 0.46, w * 0.44);
  drawSuit(g, suit, w * 0.28, w * 0.66, w * 0.26, ink);
  if ('JQK'.includes(label)) {
    g.save();
    g.translate(w * 0.63, h * 0.68);
    court(g, label, w * 0.58, ink);
    g.restore();
    return;
  }
  // the suit in a small rangoli
  g.save();
  g.translate(w * 0.62, h * 0.69);
  g.beginPath();
  for (let i = 0; i < 10; i++) petal(g, (i / 10) * Math.PI * 2, w * 0.17, w * (label === 'A' ? 0.35 : 0.31), 0.26);
  g.fillStyle = label === 'A' ? C.marigold : 'rgba(245,158,11,.38)';
  g.fill();
  g.restore();
  drawSuit(g, suit, w * 0.62, h * 0.69, w * 0.34, ink);
}

function paintBack(g: CanvasRenderingContext2D, w: number, h: number): void {
  paintBlank(g, w, h);
  const m = w * 0.06;
  roundRect(g, m, m, w - 2 * m, h - 2 * m, w * 0.08);
  g.fillStyle = C.gulal;
  g.fill();
  g.save();
  g.clip();
  g.translate(w / 2, h / 2);
  for (const [r0, r1, n, c] of [[0.42, 0.86, 18, '#a81f52'], [0.2, 0.47, 12, C.marigold], [0.05, 0.24, 8, C.cream]] as const) {
    g.beginPath();
    for (let i = 0; i < n; i++) petal(g, (i / n) * Math.PI * 2, w * r0, w * r1, Math.PI / n);
    g.fillStyle = c;
    g.fill();
  }
  g.restore();
  roundRect(g, m, m, w - 2 * m, h - 2 * m, w * 0.08);
  g.lineWidth = Math.max(0.8, w * 0.025);
  g.strokeStyle = C.flame;
  g.stroke();
}

export const SKIN: TableSkin = {
  id: 'diya-night',
  face: '#fffaf0',
  edge: 'rgba(34,8,42,.6)',
  radius: 0.12,
  suits: SUIT_INK,
  rankFont: TITLE,
  font: HUD,
  text: C.cream,
  accent: C.flame,
  plate: C.plumLo,
  back: paintBack,
};

export const cardHeight = (w: number): number => w * CARD_RATIO;

// ---------------------------------------------------------------- courtyard

/** The dark middle of the rangoli has this radius. */
export const coreRadius = (L: Layout): number => L.core.w * 0.5;

export function paintCourtyard(g: CanvasRenderingContext2D, w: number, h: number, L: Layout): void {
  g.fillStyle = C.plum;
  g.fillRect(0, 0, w, h);
  // stone tiles, laid diagonally
  const t = 46 * L.u;
  g.strokeStyle = 'rgba(255,244,220,.055)';
  g.lineWidth = 1;
  g.beginPath();
  for (let x = -h; x < w + h; x += t) {
    g.moveTo(x, 0);
    g.lineTo(x + h, h);
    g.moveTo(x, 0);
    g.lineTo(x - h, h);
  }
  g.stroke();
  const cx = L.core.x + L.core.w / 2;
  const cy = L.core.y + L.core.h / 2;
  const glow = g.createRadialGradient(cx, cy, 10, cx, cy, Math.max(w, h) * 0.62);
  glow.addColorStop(0, 'rgba(245,158,11,.22)');
  glow.addColorStop(0.45, 'rgba(217,54,111,.08)');
  glow.addColorStop(1, 'rgba(18,2,24,.62)');
  g.fillStyle = glow;
  g.fillRect(0, 0, w, h);
  // faint chalk circles where the next rings will go
  const core = coreRadius(L);
  g.setLineDash([2, 6]);
  g.strokeStyle = 'rgba(255,244,220,.16)';
  for (let k = 1; k <= RINGS; k++) {
    g.beginPath();
    g.arc(cx, cy, core + ((L.rangoli - core) / RINGS) * k, 0, Math.PI * 2);
    g.stroke();
  }
  g.setLineDash([]);
}

/** The rangoli rings laid so far, painted once; only a newly blooming ring is drawn on top. */
export class Rangoli {
  private img: HTMLCanvasElement | null = null;
  private key = '';

  draw(g: CanvasRenderingContext2D, L: Layout, rings: number, bloom: number): void {
    const cx = L.core.x + L.core.w / 2;
    const cy = L.core.y + L.core.h / 2;
    const core = coreRadius(L);
    const R = L.rangoli + 4;
    const dpr = Math.min(2, window.devicePixelRatio || 1);
    const full = bloom >= 1 ? rings : rings - 1;
    const key = `${core.toFixed(1)}|${R.toFixed(1)}|${full}|${dpr}`;
    if (key !== this.key || !this.img) {
      const c = this.img ?? document.createElement('canvas');
      c.width = c.height = Math.ceil(R * 2 * dpr);
      const k = c.getContext('2d')!;
      k.setTransform(dpr, 0, 0, dpr, R * dpr, R * dpr);
      for (let i = full - 1; i >= 0; i--) drawRing(k, i, core, L.rangoli);
      k.beginPath();
      k.arc(0, 0, core, 0, Math.PI * 2);
      k.fillStyle = C.plumLo;
      k.fill();
      k.lineWidth = 3;
      k.strokeStyle = C.flame;
      k.stroke();
      this.img = c;
      this.key = key;
    }
    if (bloom < 1) {
      g.save();
      g.translate(cx, cy);
      g.globalAlpha = Math.min(1, bloom * 1.6);
      const s = 0.72 + 0.28 * (1 - Math.pow(1 - bloom, 3));
      g.scale(s, s);
      g.rotate((1 - bloom) * -0.25);
      drawRing(g, rings - 1, core, L.rangoli);
      g.restore();
    }
    g.drawImage(this.img, cx - R, cy - R, R * 2, R * 2);
  }
}

// ---------------------------------------------------------------- labels

export function label(g: CanvasRenderingContext2D, text: string, x: number, y: number, size: number, o: { color?: string; align?: CanvasTextAlign; weight?: number; max?: number; font?: string } = {}): void {
  g.font = `${o.weight ?? 500} ${size}px ${o.font ?? HUD}`;
  g.textAlign = o.align ?? 'center';
  g.textBaseline = 'middle';
  g.fillStyle = o.color ?? C.cream;
  g.fillText(text, x, y + size * 0.08, o.max);
}

/** Heading over the table: big letters with a dark outline, no blur. */
export function heading(g: CanvasRenderingContext2D, text: string, cx: number, cy: number, size: number, max: number, color = C.flame): void {
  g.save();
  g.font = `400 ${size}px ${TITLE}`;
  g.textAlign = 'center';
  g.textBaseline = 'middle';
  g.lineJoin = 'round';
  g.lineWidth = size * 0.3;
  g.strokeStyle = 'rgba(34,8,42,.92)';
  g.strokeText(text, cx, cy, max);
  g.fillStyle = color;
  g.fillText(text, cx, cy, max);
  g.restore();
}

export interface SeatLook {
  name: string;
  chips: string;
  color: string;
  dealer: boolean;
  /** See drawDiya. */
  flame: number;
  turn: boolean;
  won: boolean;
  faded: boolean;
}

/** Name plate with the player's lamp at the left; a scalloped edge in the seat colour. */
export function drawSeat(g: CanvasRenderingContext2D, r: Rect, s: SeatLook, u: number): void {
  const rad = r.h * 0.5;
  g.save();
  if (s.turn || s.won) {
    roundRect(g, r.x - 4, r.y - 4, r.w + 8, r.h + 8, rad + 4);
    g.fillStyle = 'rgba(255,209,102,.38)';
    g.fill();
  }
  roundRect(g, r.x, r.y, r.w, r.h, rad);
  g.fillStyle = s.faded ? '#2a0f2f' : s.turn ? C.plumHi : '#43154a';
  g.fill();
  g.lineWidth = s.turn || s.won ? 2.6 : 1.8;
  g.strokeStyle = s.turn || s.won ? C.flame : s.faded ? 'rgba(255,244,220,.22)' : s.color;
  g.stroke();
  drawDiya(g, r.x + 19 * u, r.y + r.h * 0.6, 10.5 * u, s.flame);
  const x = r.x + 35 * u;
  const max = r.w - 35 * u - (s.dealer ? 23 * u : 9 * u);
  label(g, s.name, x, r.y + r.h * 0.3, 13.5 * u, { align: 'left', weight: 600, max, color: s.faded ? C.dim : C.cream });
  label(g, s.chips, x, r.y + r.h * 0.69, 15.5 * u, { align: 'left', weight: 700, max, color: s.faded ? C.dim : C.flame });
  if (s.dealer) {
    const bx = r.x + r.w - 14 * u;
    const by = r.y + r.h / 2;
    g.beginPath();
    g.arc(bx, by, 8.5 * u, 0, Math.PI * 2);
    g.fillStyle = C.cream;
    g.fill();
    label(g, 'D', bx, by, 12.5 * u, { weight: 700, color: C.gulal });
  }
  g.restore();
}

/** Small paper label. Returns its width. */
export function drawTag(g: CanvasRenderingContext2D, text: string, cx: number, cy: number, size: number, max: number, o: { bg?: string; fg?: string; line?: string } = {}): number {
  g.save();
  g.font = `600 ${size}px ${HUD}`;
  const tw = Math.min(max - size, g.measureText(text).width);
  const w = tw + size;
  const h = size * 1.42;
  roundRect(g, cx - w / 2, cy - h / 2, w, h, h / 2);
  g.fillStyle = o.bg ?? 'rgba(34,8,42,.9)';
  g.fill();
  if (o.line) {
    g.lineWidth = 1.3;
    g.strokeStyle = o.line;
    g.stroke();
  }
  label(g, text, cx, cy, size, { weight: 600, color: o.fg ?? C.cream, max: tw });
  g.restore();
  return w;
}
