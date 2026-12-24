/** Salon 21 artwork: lacquer room, jade fan, white gloves, cards, brass counters, badges. Everything is drawn here. */
import { CARD_RATIO, drawSuit, paintBlank, roundRect, type TableSkin } from '../../cards/render';
import type { Card, Suit } from '../../cards/deck';
import type { ChipColor } from '../../kits/chips';
import type { HandResult } from './engine';
import type { Layout, Rect } from './layout';

export const C = {
  lacquer: '#101513',
  lacquerHi: '#1c1c22',
  jade: '#0f4a3c',
  jadeHi: '#17634f',
  jadeLo: '#0a342a',
  brass: '#c9a35a',
  brassHi: '#f0d595',
  brassLo: '#7d602c',
  ivory: '#f4ead2',
  white: '#fffdf6',
  red: '#a3322b',
  redHi: '#ff9a8a',
  dim: '#b9b49f',
};
export const HUD = "'Josefin Sans', 'Century Gothic', 'Segoe UI', sans-serif";
export const TITLE = "'Limelight', 'Playfair Display', Georgia, serif";

export const SUIT_INK: Record<Suit, string> = { S: '#15181c', H: '#b3202a', D: '#b85410', C: '#0b5a46' };

export const CHIPS: ChipColor[] = [
  { value: 25000, fill: '#fffdf6', edge: '#a3322b' },
  { value: 5000, fill: '#c9a35a', edge: '#101513' },
  { value: 1000, fill: '#e8dcc0', edge: '#101513' },
  { value: 500, fill: '#5b3a86', edge: '#f0d595' },
  { value: 100, fill: '#23272b', edge: '#f0d595' },
  { value: 50, fill: '#c46a1c', edge: '#fffdf6' },
  { value: 25, fill: '#1c8066', edge: '#fffdf6' },
  { value: 10, fill: '#2d5fa8', edge: '#fffdf6' },
  { value: 5, fill: '#c22f35', edge: '#fffdf6' },
  { value: 1, fill: '#f4ead2', edge: '#7d602c' },
];

export const cardHeight = (w: number): number => w * CARD_RATIO;

/** `n` straight rays from (x, y), a deco sunburst. */
function rays(g: CanvasRenderingContext2D, x: number, y: number, r0: number, r1: number, from: number, to: number, n: number): void {
  for (let i = 0; i <= n; i++) {
    const a = from + ((to - from) * i) / n;
    g.moveTo(x + Math.cos(a) * r0, y + Math.sin(a) * r0);
    g.lineTo(x + Math.cos(a) * r1, y + Math.sin(a) * r1);
  }
}

// ---------------------------------------------------------------- cards

/** Court cards as fashion of the time: a top hat (J), a feather headband (Q) and a stepped crown (K). */
function court(g: CanvasRenderingContext2D, rank: string, s: number, ink: string): void {
  g.lineJoin = 'round';
  if (rank === 'J') {
    g.fillStyle = ink;
    g.beginPath();
    g.moveTo(-0.27 * s, -0.42 * s);
    g.quadraticCurveTo(0, -0.5 * s, 0.27 * s, -0.42 * s);
    g.lineTo(0.22 * s, 0.24 * s);
    g.lineTo(-0.22 * s, 0.24 * s);
    g.fill();
    g.beginPath();
    g.ellipse(0, 0.27 * s, 0.48 * s, 0.11 * s, 0, 0, Math.PI * 2);
    g.fill();
    g.fillStyle = C.brass;
    g.fillRect(-0.235 * s, 0.06 * s, 0.47 * s, 0.11 * s);
  } else if (rank === 'Q') {
    g.lineWidth = s * 0.035;
    g.strokeStyle = ink;
    for (const [a, l] of [[-0.75, 0.62], [-0.38, 0.74], [0, 0.8], [0.38, 0.74], [0.75, 0.62]] as const) {
      g.save();
      g.translate(0, 0.32 * s);
      g.rotate(a);
      g.beginPath();
      g.moveTo(0, -0.12 * s);
      g.quadraticCurveTo(0.17 * s, -l * s * 0.72, 0, -l * s);
      g.quadraticCurveTo(-0.17 * s, -l * s * 0.72, 0, -0.12 * s);
      g.fillStyle = a === 0 ? C.brass : C.ivory;
      g.fill();
      g.stroke();
      g.beginPath();
      g.moveTo(0, -0.12 * s);
      g.lineTo(0, -l * s * 0.8);
      g.stroke();
      g.restore();
    }
    g.fillStyle = ink;
    roundRect(g, -0.42 * s, 0.24 * s, 0.84 * s, 0.13 * s, 0.06 * s);
    g.fill();
    g.fillStyle = C.brassHi;
    for (const x of [-0.28, -0.14, 0, 0.14, 0.28]) {
      g.beginPath();
      g.arc(x * s, 0.305 * s, 0.035 * s, 0, Math.PI * 2);
      g.fill();
    }
  } else {
    g.fillStyle = C.brass;
    g.strokeStyle = ink;
    g.lineWidth = s * 0.04;
    g.beginPath();
    g.moveTo(-0.44 * s, 0.34 * s);
    for (const [x, y] of [[-0.44, -0.1], [-0.27, -0.1], [-0.27, -0.27], [-0.1, -0.27], [0, -0.5], [0.1, -0.27], [0.27, -0.27], [0.27, -0.1], [0.44, -0.1], [0.44, 0.34]] as const) g.lineTo(x * s, y * s);
    g.closePath();
    g.fill();
    g.stroke();
    g.beginPath();
    rays(g, 0, 0.34 * s, 0.16 * s, 0.5 * s, -Math.PI * 0.85, -Math.PI * 0.15, 6);
    g.stroke();
  }
}

export function paintFace(g: CanvasRenderingContext2D, card: Card, w: number, h: number): void {
  paintBlank(g, w, h);
  const suit = card[1] as Suit;
  const ink = SUIT_INK[suit];
  const label = card[0] === 'T' ? '10' : card[0]!;
  const court_ = 'JQK'.includes(label);
  // stepped brass corners
  g.lineWidth = Math.max(0.6, w * 0.014);
  g.strokeStyle = C.brass;
  const m = w * 0.05;
  g.beginPath();
  g.moveTo(w - m - w * 0.22, m);
  g.lineTo(w - m, m);
  g.lineTo(w - m, m + w * 0.22);
  g.moveTo(m, h - m - w * 0.22);
  g.lineTo(m, h - m);
  g.lineTo(m + w * 0.22, h - m);
  g.stroke();
  g.textAlign = 'center';
  g.textBaseline = 'alphabetic';
  g.fillStyle = ink;
  g.font = `400 ${w * 0.42}px ${TITLE}`;
  g.fillText(label, w * 0.26, w * 0.42, w * 0.4);
  drawSuit(g, suit, w * 0.26, w * 0.62, w * 0.24, ink);
  g.save();
  g.translate(w * 0.61, h * 0.66);
  if (court_) court(g, label, w * 0.58, ink);
  else {
    // a small fan of rays opens behind the suit; the ace gets a full sunburst
    g.beginPath();
    if (label === 'A') rays(g, 0, 0, w * 0.22, w * 0.36, 0, Math.PI * 2 * (19 / 20), 19);
    else rays(g, 0, w * 0.04, w * 0.23, w * 0.33, -Math.PI, 0, 8);
    g.lineWidth = w * 0.02;
    g.stroke();
    drawSuit(g, suit, 0, 0, w * (label === 'A' ? 0.4 : 0.36), ink);
  }
  g.restore();
}

/** Overlapping deco fans in brass on lacquer. */
function paintBack(g: CanvasRenderingContext2D, w: number, h: number): void {
  paintBlank(g, w, h);
  const m = w * 0.055;
  roundRect(g, m, m, w - 2 * m, h - 2 * m, w * 0.05);
  g.fillStyle = C.jadeLo;
  g.fill();
  g.save();
  g.clip();
  const r = w * 0.22;
  g.lineWidth = Math.max(0.6, w * 0.016);
  for (let row = 0; row * r * 0.55 < h + r * 2; row++) {
    for (let x = row % 2 ? r : 0; x < w + r; x += r * 2) {
      const y = row * r * 0.55 + r * 0.4;
      g.beginPath();
      g.arc(x, y, r, 0, Math.PI * 2);
      g.fillStyle = row % 2 ? C.jade : C.jadeLo;
      g.fill();
      for (const k of [1, 0.68, 0.36]) {
        g.moveTo(x + r * k, y);
        g.arc(x, y, r * k, 0, Math.PI * 2);
      }
      g.strokeStyle = C.brass;
      g.stroke();
    }
  }
  g.restore();
  roundRect(g, m, m, w - 2 * m, h - 2 * m, w * 0.05);
  g.strokeStyle = C.brass;
  g.lineWidth = Math.max(0.8, w * 0.025);
  g.stroke();
}

export const SKIN: TableSkin = {
  id: 'salon-21',
  face: '#fffdf6',
  edge: 'rgba(8,12,10,.6)',
  radius: 0.07,
  suits: SUIT_INK,
  rankFont: TITLE,
  font: HUD,
  text: C.ivory,
  accent: C.brassHi,
  plate: C.lacquer,
  back: paintBack,
};

// ---------------------------------------------------------------- room and table

/** Black lacquer with the jade table opening like a fan from the dealer's hands. */
export function paintSalon(g: CanvasRenderingContext2D, w: number, h: number, L: Layout): void {
  g.fillStyle = C.lacquer;
  g.fillRect(0, 0, w, h);
  // stepped deco lines in the lacquer
  g.strokeStyle = 'rgba(201,163,90,.13)';
  g.lineWidth = 1;
  g.beginPath();
  const t = 44;
  for (let y = 0; y < h + t; y += t) for (let x = (Math.round(y / t) % 2) * t; x < w + t * 2; x += t * 2) for (const r of [t, t * 0.66, t * 0.33]) {
    g.moveTo(x + r, y + t);
    g.arc(x, y + t, r, 0, Math.PI, true);
  }
  g.stroke();

  const cx = L.compact ? w / 2 : L.dealerBox.x + L.dealerBox.w / 2;
  const cy = -h * 0.12;
  const R = L.hand.y + (L.compact ? L.hand.h * 0.4 : L.hand.h * 0.62) - cy;
  const stretch = Math.max(1, (w * (L.compact ? 0.78 : 0.56)) / R);
  g.save();
  g.translate(cx, cy);
  g.scale(stretch, 1);
  const ribs = 17;
  const a0 = Math.PI * 0.03;
  const a1 = Math.PI * 0.97;
  const step = (a1 - a0) / ribs;
  const leaf = (r: number, bulge: number) => {
    g.beginPath();
    g.moveTo(0, 0);
    g.lineTo(Math.cos(a0) * r, Math.sin(a0) * r);
    for (let i = 0; i < ribs; i++) {
      const mid = a0 + step * (i + 0.5);
      const end = a0 + step * (i + 1);
      g.quadraticCurveTo(Math.cos(mid) * r * bulge, Math.sin(mid) * r * bulge, Math.cos(end) * r, Math.sin(end) * r);
    }
    g.closePath();
  };
  leaf(R + 9, 1.06);
  g.fillStyle = C.brassLo;
  g.fill();
  leaf(R + 5, 1.06);
  g.fillStyle = C.brass;
  g.fill();
  leaf(R, 1.06);
  const jade = g.createRadialGradient(0, 0, R * 0.15, 0, 0, R);
  jade.addColorStop(0, C.jadeHi);
  jade.addColorStop(0.65, C.jade);
  jade.addColorStop(1, C.jadeLo);
  g.fillStyle = jade;
  g.fill();
  // folds: one side of each leaf is a little darker
  g.beginPath();
  for (let i = 0; i < ribs; i++) {
    const a = a0 + step * i;
    g.moveTo(0, 0);
    g.lineTo(Math.cos(a) * R, Math.sin(a) * R);
    g.lineTo(Math.cos(a + step / 2) * R * 1.02, Math.sin(a + step / 2) * R * 1.02);
    g.closePath();
  }
  g.fillStyle = 'rgba(0,0,0,.09)';
  g.fill();
  g.beginPath();
  rays(g, 0, 0, R * 0.2, R, a0, a1, ribs);
  g.strokeStyle = 'rgba(240,213,149,.2)';
  g.lineWidth = 1;
  g.stroke();
  g.beginPath();
  g.arc(0, 0, R * 0.955, a0, a1);
  g.strokeStyle = 'rgba(240,213,149,.35)';
  g.stroke();
  g.restore();
}

/** The brass-bound card shoe; (r) is its box. */
export function drawShoe(g: CanvasRenderingContext2D, r: Rect, share: number, count: number, u: number): void {
  const h = r.h - 15 * u;
  roundRect(g, r.x, r.y, r.w, h, 5 * u);
  g.fillStyle = C.lacquerHi;
  g.fill();
  g.lineWidth = 1.6;
  g.strokeStyle = C.brass;
  g.stroke();
  // cards left inside, as edges
  const iw = r.w - 10 * u;
  const ih = h - 10 * u;
  g.fillStyle = '#000';
  g.fillRect(r.x + 5 * u, r.y + 5 * u, iw, ih);
  const fill = Math.max(0.05, Math.min(1, share)) * ih;
  g.fillStyle = C.ivory;
  g.fillRect(r.x + 5 * u, r.y + 5 * u + ih - fill, iw, fill);
  g.beginPath();
  for (let y = 2.5; y < fill; y += 3) {
    g.moveTo(r.x + 5 * u, r.y + 5 * u + ih - y);
    g.lineTo(r.x + 5 * u + iw, r.y + 5 * u + ih - y);
  }
  g.strokeStyle = 'rgba(16,21,19,.35)';
  g.lineWidth = 1;
  g.stroke();
  // the cut card: a new shoe comes when the cards sink below it
  g.fillStyle = C.red;
  g.fillRect(r.x + 5 * u, r.y + 5 * u + ih * 0.75 - 1, iw, 2.4);
  label(g, `${count}`, r.x + r.w / 2, r.y + r.h - 6 * u, 12.5 * u, { weight: 600, color: C.ivory });
}

/** A white glove seen from above, fingers down. `side`: -1 = left of the cards, 1 = right. */
export function drawGlove(g: CanvasRenderingContext2D, x: number, y: number, s: number, side: -1 | 1): void {
  g.save();
  g.translate(x, y);
  g.scale(-side * s, s);
  g.rotate(-0.1);
  // black sleeve and cuff
  g.fillStyle = '#050706';
  g.fillRect(-0.36, -1.5, 0.72, 0.75);
  g.fillStyle = C.white;
  g.fillRect(-0.34, -0.82, 0.68, 0.17);
  g.fillStyle = C.brass;
  g.beginPath();
  g.arc(-0.2, -0.735, 0.055, 0, Math.PI * 2);
  g.fill();
  const shape = (extra: number, color: string) => {
    g.strokeStyle = color;
    g.fillStyle = color;
    g.lineCap = 'round';
    g.lineJoin = 'round';
    const finger = (x0: number, y0: number, x1: number, y1: number, t: number) => {
      g.lineWidth = t + extra;
      g.beginPath();
      g.moveTo(x0, y0);
      g.lineTo(x1, y1);
      g.stroke();
    };
    finger(-0.24, 0, -0.33, 0.46, 0.17);
    finger(-0.09, 0.05, -0.12, 0.62, 0.18);
    finger(0.08, 0.05, 0.09, 0.6, 0.18);
    finger(0.23, 0, 0.28, 0.46, 0.17);
    finger(0.22, -0.3, 0.5, 0.06, 0.18);
    g.lineWidth = 0.16 + extra;
    g.beginPath();
    g.moveTo(-0.23, -0.55);
    g.lineTo(0.22, -0.55);
    g.lineTo(0.24, 0.02);
    g.lineTo(-0.25, 0.02);
    g.closePath();
    g.fill();
    g.stroke();
  };
  shape(0.09, 'rgba(10,20,16,.55)');
  shape(0, C.white);
  // three stitched darts
  g.lineWidth = 0.028;
  g.strokeStyle = 'rgba(80,90,80,.45)';
  g.beginPath();
  for (const k of [-0.13, 0, 0.13]) {
    g.moveTo(k, -0.42);
    g.lineTo(k * 1.15, -0.12);
  }
  g.stroke();
  g.restore();
}

// ---------------------------------------------------------------- labels

export function label(g: CanvasRenderingContext2D, text: string, x: number, y: number, size: number, o: { color?: string; align?: CanvasTextAlign; weight?: number; max?: number; font?: string } = {}): void {
  const title = o.font === TITLE;
  g.font = `${title ? 400 : (o.weight ?? 600)} ${size}px ${o.font ?? HUD}`;
  g.textAlign = o.align ?? 'center';
  g.textBaseline = 'middle';
  g.fillStyle = o.color ?? C.ivory;
  g.fillText(text, x, y + size * (title ? 0.03 : 0.1), o.max);
}

/** Small lacquer label with stepped (deco) ends. Returns its width. */
export function drawTag(g: CanvasRenderingContext2D, text: string, cx: number, cy: number, size: number, max: number, o: { bg?: string; fg?: string; line?: string } = {}): number {
  g.font = `600 ${size}px ${HUD}`;
  const tw = Math.min(max - size * 1.1, g.measureText(text).width);
  const w = tw + size * 1.1;
  const h = size * 1.4;
  const k = size * 0.25;
  g.beginPath();
  g.moveTo(cx - w / 2 + k, cy - h / 2);
  g.lineTo(cx + w / 2 - k, cy - h / 2);
  g.lineTo(cx + w / 2, cy - h / 2 + k);
  g.lineTo(cx + w / 2, cy + h / 2 - k);
  g.lineTo(cx + w / 2 - k, cy + h / 2);
  g.lineTo(cx - w / 2 + k, cy + h / 2);
  g.lineTo(cx - w / 2, cy + h / 2 - k);
  g.lineTo(cx - w / 2, cy - h / 2 + k);
  g.closePath();
  g.fillStyle = o.bg ?? 'rgba(16,21,19,.92)';
  g.fill();
  if (o.line) {
    g.lineWidth = 1.2;
    g.strokeStyle = o.line;
    g.stroke();
  }
  label(g, text, cx, cy, size, { color: o.fg ?? C.ivory, max: tw });
  return w;
}

/**
 * Brass counter. `value` may be between two numbers while it rolls. `drop` 0..1: a bust knocks it off its hook.
 * `text` replaces the number (soft hands show both totals).
 */
export function drawCounter(g: CanvasRenderingContext2D, cx: number, cy: number, h: number, value: number, o: { text?: string; active?: boolean; drop?: number } = {}): void {
  const lo = Math.floor(value);
  const roll = value - lo;
  const size = h * 0.76;
  g.save();
  g.translate(cx, cy);
  if (o.drop) {
    g.translate(0, h * 0.16 * o.drop);
    g.rotate(0.2 * o.drop);
  }
  const w = h * (o.text ? 2.3 : 1.7);
  roundRect(g, -w / 2, -h / 2, w, h, h * 0.18);
  g.fillStyle = o.drop ? C.red : o.active ? C.brassHi : C.brass;
  g.fill();
  roundRect(g, -w / 2 + h * 0.1, -h / 2 + h * 0.1, w - h * 0.2, h * 0.8, h * 0.1);
  g.fillStyle = '#0b0e0d';
  g.fill();
  if (roll > 0.001) {
    g.save();
    g.clip();
    label(g, String(lo), 0, -h * 0.8 * roll, size, { font: TITLE, color: C.ivory });
    label(g, String(lo + 1), 0, h * 0.8 * (1 - roll), size, { font: TITLE, color: C.ivory });
    g.restore();
  } else label(g, o.text ?? String(lo), 0, 0, o.text ? size * 0.88 : size, { font: TITLE, color: o.drop ? C.redHi : C.ivory, max: w - h * 0.36 });
  g.restore();
}

export const RESULT_WORD: Record<HandResult, string> = { win: 'Win', lose: 'Lose', push: 'Push', blackjack: 'Blackjack', bust: 'Bust', surrender: 'Gave up' };

/** Every result has its own word and shape: sunburst, laurel star, two equal bars, cross, half circle. */
export function drawResult(g: CanvasRenderingContext2D, result: HandResult, amount: string, cx: number, cy: number, size: number, max: number): void {
  const good = result === 'win' || result === 'blackjack';
  const word = RESULT_WORD[result];
  g.save();
  const text = amount ? `${word} ${amount}` : word;
  g.font = `700 ${size}px ${HUD}`;
  const icon = size * 1.15;
  const tw = Math.min(max - icon - size * 1.3, g.measureText(text).width);
  const w = tw + icon + size * 1.3;
  const h = size * 1.75;
  const x = cx - w / 2;
  if (result === 'blackjack') {
    g.beginPath();
    rays(g, cx, cy, h * 0.5, h * 1.25, Math.PI * 1.02, Math.PI * 1.98, 14);
    g.lineWidth = 2;
    g.strokeStyle = C.brassHi;
    g.stroke();
  }
  roundRect(g, x, cy - h / 2, w, h, good ? h / 2 : 3);
  g.fillStyle = good ? C.brassHi : result === 'push' ? C.ivory : '#3a1613';
  g.fill();
  g.lineWidth = 1.6;
  g.strokeStyle = good ? C.lacquer : result === 'push' ? C.lacquer : C.redHi;
  g.stroke();
  const ink = good || result === 'push' ? C.lacquer : '#ffd9d2';
  const ix = x + size * 0.45 + icon / 2;
  const r = icon * 0.42;
  g.fillStyle = ink;
  g.strokeStyle = ink;
  g.lineWidth = size * 0.17;
  g.beginPath();
  if (good) {
    const points = result === 'blackjack' ? 8 : 5;
    for (let i = 0; i < points * 2; i++) {
      const a = (i / (points * 2)) * Math.PI * 2 - Math.PI / 2;
      const q = i % 2 ? r * 0.48 : r * 1.1;
      g.lineTo(ix + Math.cos(a) * q, cy + Math.sin(a) * q);
    }
    g.fill();
  } else if (result === 'push') {
    g.fillRect(ix - r, cy - r * 0.62, r * 2, r * 0.42);
    g.fillRect(ix - r, cy + r * 0.2, r * 2, r * 0.42);
  } else if (result === 'surrender') {
    g.arc(ix, cy, r * 0.85, Math.PI / 2, Math.PI * 1.5);
    g.fill();
    g.beginPath();
    g.arc(ix, cy, r * 0.85, 0, Math.PI * 2);
    g.lineWidth = size * 0.1;
    g.stroke();
  } else {
    const k = r * 0.72;
    g.moveTo(ix - k, cy - k);
    g.lineTo(ix + k, cy + k);
    g.moveTo(ix + k, cy - k);
    g.lineTo(ix - k, cy + k);
    g.stroke();
  }
  label(g, text, x + icon + size * 0.72, cy, size, { align: 'left', weight: 700, color: ink, max: tw });
  g.restore();
}

export interface SeatLook {
  name: string;
  chips: string;
  color: string;
  turn: boolean;
  won: boolean;
  faded: boolean;
}

export function drawSeat(g: CanvasRenderingContext2D, r: Rect, s: SeatLook, u: number): void {
  if (s.turn || s.won) {
    roundRect(g, r.x - 3, r.y - 3, r.w + 6, r.h + 6, 7 * u);
    g.fillStyle = C.brassHi;
    g.fill();
  }
  roundRect(g, r.x, r.y, r.w, r.h, 4 * u);
  g.fillStyle = s.turn ? '#26322d' : C.lacquerHi;
  g.fill();
  g.lineWidth = 1.2;
  g.strokeStyle = s.turn || s.won ? C.lacquer : 'rgba(201,163,90,.6)';
  g.stroke();
  // seat colour: a stepped bar at the left
  g.globalAlpha = s.faded ? 0.35 : 1;
  g.fillStyle = s.color;
  g.fillRect(r.x + 4 * u, r.y + 5 * u, 3.5 * u, r.h - 10 * u);
  g.globalAlpha = 1;
  const x = r.x + 12 * u;
  const max = r.w - 16 * u;
  const k = r.h / 34;
  label(g, s.name, x, r.y + r.h * 0.3, 12.5 * k, { align: 'left', max, color: s.faded ? C.dim : C.ivory });
  label(g, s.chips, x, r.y + r.h * 0.71, 14.5 * k, { align: 'left', weight: 700, max, color: s.faded ? C.dim : C.brassHi });
}

/** One chip on the tray, seen from above, with its value. */
export function drawTrayChip(g: CanvasRenderingContext2D, value: number, text: string, x: number, y: number, r: number, off: boolean): void {
  const c = [...CHIPS].find((k) => k.value === value) ?? CHIPS[0]!;
  g.save();
  g.globalAlpha = off ? 0.32 : 1;
  g.fillStyle = 'rgba(0,0,0,.4)';
  g.beginPath();
  g.arc(x, y + r * 0.12, r, 0, Math.PI * 2);
  g.fill();
  g.fillStyle = c.fill;
  g.beginPath();
  g.arc(x, y, r, 0, Math.PI * 2);
  g.fill();
  g.strokeStyle = c.edge;
  g.lineWidth = r * 0.2;
  g.beginPath();
  for (let i = 0; i < 8; i++) {
    const a = (i / 8) * Math.PI * 2;
    g.moveTo(x + Math.cos(a - 0.17) * r * 0.9, y + Math.sin(a - 0.17) * r * 0.9);
    g.arc(x, y, r * 0.9, a - 0.17, a + 0.17);
  }
  g.stroke();
  g.beginPath();
  g.arc(x, y, r * 0.68, 0, Math.PI * 2);
  g.fillStyle = C.white;
  g.fill();
  label(g, text, x, y, r * (text.length > 3 ? 0.5 : 0.62), { font: TITLE, color: C.lacquer, max: r * 1.25 });
  g.restore();
}

/** The betting circle: a ring of brass with small rays. */
export function drawBetCircle(g: CanvasRenderingContext2D, x: number, y: number, r: number, lit: boolean): void {
  g.beginPath();
  g.arc(x, y, r, 0, Math.PI * 2);
  g.fillStyle = 'rgba(8,24,19,.75)';
  g.fill();
  g.lineWidth = 2;
  g.strokeStyle = lit ? C.brassHi : C.brass;
  g.stroke();
  g.beginPath();
  rays(g, x, y, r * 0.82, r * 0.94, 0, Math.PI * 2 * (35 / 36), 35);
  g.lineWidth = 1;
  g.stroke();
}
