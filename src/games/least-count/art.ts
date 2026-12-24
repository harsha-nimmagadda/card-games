/** Light Hand artwork: mint-tiled greengrocer's shop, hanging dial scale, price-tag cards. Everything is drawn here. */
import { isJoker, type Card, type Suit } from '../../cards/deck';
import { CARD_RATIO, drawSuit, paintBlank, roundRect, type TableSkin } from '../../cards/render';
import { INFO_H, type Layout, type Rect } from './layout';

export const C = {
  ink: '#1c2f36',
  slate: '#23404a',
  mint: '#cfe9dc',
  mintHi: '#e2f3ea',
  mintLo: '#8fcab0',
  pine: '#1f6b50',
  cream: '#f7f3e6',
  white: '#fffdf6',
  red: '#c22f35',
  orange: '#e4573d',
  sun: '#ffd35c',
  steel: '#dbe3df',
  dim: '#4c666d',
};
export const TITLE = "'Lilita One', 'Arial Rounded MT Bold', 'Trebuchet MS', sans-serif";
export const HUD = "'Nunito', 'Segoe UI', system-ui, sans-serif";

export const SUIT_INK: Record<Suit, string> = { S: '#1c1c22', H: '#c22f35', D: '#c4570c', C: '#1f6b50' };

/** The needle turns through three quarters of the dial, from 0 at the lower left. */
const A0 = Math.PI * 0.75;
const SWEEP = Math.PI * 1.5;
export const DIAL_MAX = 60;

// ---------------------------------------------------------------- cards

/** Court cards are the grand things on the stall: a chilli (J), a pomegranate (Q) and a pineapple (K). */
function produce(g: CanvasRenderingContext2D, rank: string, s: number, ink: string): void {
  g.lineJoin = 'round';
  g.lineCap = 'round';
  g.strokeStyle = C.ink;
  g.lineWidth = s * 0.045;
  if (rank === 'J') {
    g.beginPath();
    g.moveTo(-0.16 * s, -0.26 * s);
    g.bezierCurveTo(0.3 * s, -0.34 * s, 0.34 * s, 0.16 * s, -0.3 * s, 0.46 * s);
    g.bezierCurveTo(0.02 * s, 0.14 * s, -0.1 * s, 0.02 * s, -0.16 * s, -0.26 * s);
    g.fillStyle = ink;
    g.fill();
    g.stroke();
    g.beginPath();
    g.moveTo(0.02 * s, -0.27 * s);
    g.quadraticCurveTo(0.02 * s, -0.42 * s, 0.17 * s, -0.47 * s);
    g.lineWidth = s * 0.09;
    g.strokeStyle = C.pine;
    g.stroke();
  } else if (rank === 'Q') {
    g.beginPath();
    g.moveTo(-0.15 * s, -0.25 * s);
    for (const [x, y] of [[-0.21, -0.46], [-0.07, -0.36], [0, -0.48], [0.07, -0.36], [0.21, -0.46], [0.15, -0.25]] as const) g.lineTo(x * s, y * s);
    g.closePath();
    g.fillStyle = ink;
    g.fill();
    g.stroke();
    g.beginPath();
    g.arc(0, 0.1 * s, 0.37 * s, 0, Math.PI * 2);
    g.fill();
    g.stroke();
    g.beginPath();
    g.ellipse(0.05 * s, 0.13 * s, 0.2 * s, 0.23 * s, 0.3, 0, Math.PI * 2);
    g.fillStyle = C.cream;
    g.fill();
    g.fillStyle = C.red;
    for (const [x, y] of [[-0.03, 0.02], [0.1, 0.02], [-0.06, 0.15], [0.05, 0.13], [0.16, 0.14], [0.01, 0.26], [0.12, 0.26]] as const) {
      g.beginPath();
      g.arc(x * s, y * s, 0.043 * s, 0, Math.PI * 2);
      g.fill();
    }
  } else {
    g.fillStyle = C.pine;
    for (const a of [-0.75, 0.75, -0.38, 0.38, 0]) {
      g.save();
      g.translate(0, -0.1 * s);
      g.rotate(a);
      g.beginPath();
      g.moveTo(-0.08 * s, 0);
      g.quadraticCurveTo(-0.09 * s, -0.24 * s, 0, -0.42 * s);
      g.quadraticCurveTo(0.09 * s, -0.24 * s, 0.08 * s, 0);
      g.fill();
      g.stroke();
      g.restore();
    }
    g.beginPath();
    g.ellipse(0, 0.17 * s, 0.27 * s, 0.33 * s, 0, 0, Math.PI * 2);
    g.fillStyle = C.sun;
    g.fill();
    g.save();
    g.clip();
    g.beginPath();
    for (let i = -4; i <= 4; i++) {
      g.moveTo((i * 0.14 - 0.4) * s, -0.2 * s);
      g.lineTo((i * 0.14 + 0.4) * s, 0.55 * s);
      g.moveTo((i * 0.14 + 0.4) * s, -0.2 * s);
      g.lineTo((i * 0.14 - 0.4) * s, 0.55 * s);
    }
    g.strokeStyle = ink;
    g.lineWidth = s * 0.025;
    g.stroke();
    g.restore();
    g.beginPath();
    g.ellipse(0, 0.17 * s, 0.27 * s, 0.33 * s, 0, 0, Math.PI * 2);
    g.strokeStyle = C.ink;
    g.lineWidth = s * 0.045;
    g.stroke();
  }
}

/** The joker weighs nothing: a feather. */
export function feather(g: CanvasRenderingContext2D, s: number, color: string): void {
  g.save();
  g.rotate(0.5);
  g.beginPath();
  g.moveTo(0, 0.3 * s);
  g.bezierCurveTo(-0.3 * s, 0.1 * s, -0.24 * s, -0.32 * s, 0, -0.52 * s);
  g.bezierCurveTo(0.24 * s, -0.32 * s, 0.3 * s, 0.1 * s, 0, 0.3 * s);
  g.fillStyle = color;
  g.fill();
  g.lineWidth = s * 0.035;
  g.lineCap = 'round';
  g.strokeStyle = C.ink;
  g.stroke();
  g.beginPath();
  g.moveTo(0, -0.36 * s);
  g.lineTo(0, 0.52 * s);
  for (const y of [-0.12, 0.04, 0.18]) {
    g.moveTo(0, y * s);
    g.lineTo(-0.15 * s, (y - 0.13) * s);
    g.moveTo(0, y * s);
    g.lineTo(0.15 * s, (y - 0.13) * s);
  }
  g.stroke();
  g.restore();
}

/** `weight` gets a price tag whenever the rank does not say it already: faces, aces and everything that weighs 0. */
export function paintFace(g: CanvasRenderingContext2D, card: Card, weight: number, w: number, h: number): void {
  paintBlank(g, w, h);
  const joker = isJoker(card);
  const suit = card[1] as Suit;
  const ink = joker ? C.slate : SUIT_INK[suit];
  const text = joker ? '★' : card[0] === 'T' ? '10' : card[0]!;
  g.textAlign = 'center';
  g.textBaseline = 'alphabetic';
  g.fillStyle = ink;
  g.font = `400 ${w * (text === '10' ? 0.4 : 0.46)}px ${TITLE}`;
  g.fillText(text, w * 0.24, w * 0.44, w * 0.4);
  if (!joker) drawSuit(g, suit, w * 0.24, w * 0.62, w * 0.25, ink);
  g.save();
  g.translate(w * 0.65, h * 0.52);
  if (joker) feather(g, w * 0.72, C.mintLo);
  else if ('JQK'.includes(text)) produce(g, text, w * 0.58, ink);
  else drawSuit(g, suit, 0, 0, w * 0.46, ink);
  g.restore();
  if (String(weight) !== text) {
    const tw = w * 0.36;
    const th = w * 0.25;
    const y = h - w * 0.07 - th;
    g.beginPath();
    g.moveTo(w * 0.06, y + th / 2);
    g.lineTo(w * 0.13, y);
    g.lineTo(w * 0.06 + tw, y);
    g.lineTo(w * 0.06 + tw, y + th);
    g.lineTo(w * 0.13, y + th);
    g.closePath();
    g.fillStyle = weight === 0 ? C.pine : C.sun;
    g.fill();
    g.lineWidth = Math.max(0.8, w * 0.02);
    g.strokeStyle = C.ink;
    g.stroke();
    g.fillStyle = weight === 0 ? C.white : C.ink;
    g.font = `400 ${w * 0.23}px ${TITLE}`;
    g.fillText(String(weight), w * 0.265, y + th * 0.8);
  }
}

/** A small card in a rival's hand that everybody saw them take: just rank and suit. */
export function paintMini(g: CanvasRenderingContext2D, card: Card, zero: boolean, w: number, h: number): void {
  paintBlank(g, w, h, zero ? '#dff3e6' : C.white);
  g.textAlign = 'center';
  g.textBaseline = 'alphabetic';
  if (isJoker(card)) {
    g.translate(w / 2, h / 2);
    return feather(g, w * 0.95, C.mintLo);
  }
  const ink = SUIT_INK[card[1] as Suit];
  g.fillStyle = ink;
  g.font = `400 ${w * 0.68}px ${TITLE}`;
  g.fillText(card[0] === 'T' ? '10' : card[0]!, w / 2, h * 0.5, w * 0.86);
  drawSuit(g, card[1] as Suit, w / 2, h * 0.74, w * 0.44, ink);
}

/** Wrapping paper: cream with mint leaves. */
function paintBack(g: CanvasRenderingContext2D, w: number, h: number): void {
  paintBlank(g, w, h);
  const m = w * 0.06;
  roundRect(g, m, m, w - 2 * m, h - 2 * m, w * 0.07);
  g.fillStyle = C.pine;
  g.fill();
  g.save();
  g.clip();
  const t = w * 0.27;
  for (let row = 0; row * t * 0.72 < h + t; row++)
    for (let i = 0; i * t < w + t; i++) {
      g.save();
      g.translate(i * t + (row % 2 ? t / 2 : 0), row * t * 0.72);
      g.rotate(row % 2 ? 0.7 : -0.7);
      g.beginPath();
      g.moveTo(0, -t * 0.36);
      g.quadraticCurveTo(t * 0.26, 0, 0, t * 0.36);
      g.quadraticCurveTo(-t * 0.26, 0, 0, -t * 0.36);
      g.fillStyle = (row + i) % 3 ? C.mintLo : C.sun;
      g.fill();
      g.restore();
    }
  g.restore();
}

export const SKIN: TableSkin = {
  id: 'light-hand',
  face: '#fffdf6',
  edge: 'rgba(28,47,54,.75)',
  radius: 0.11,
  suits: SUIT_INK,
  rankFont: TITLE,
  font: HUD,
  text: C.ink,
  accent: C.orange,
  plate: C.white,
  back: paintBack,
};

// ---------------------------------------------------------------- shop

function paintWall(g: CanvasRenderingContext2D, w: number, h: number): void {
  g.fillStyle = C.mint;
  g.fillRect(0, 0, w, h);
  const tw = 46;
  const th = 23;
  g.beginPath();
  for (let y = INFO_H, r = 0; y < h; y += th, r++) {
    g.moveTo(0, y + 0.5);
    g.lineTo(w, y + 0.5);
    for (let x = r % 2 ? tw / 2 : 0; x < w; x += tw) {
      g.moveTo(x + 0.5, y);
      g.lineTo(x + 0.5, y + th);
    }
  }
  g.strokeStyle = 'rgba(255,255,255,.62)';
  g.lineWidth = 1.5;
  g.stroke();
  g.fillStyle = C.slate;
  g.fillRect(0, 0, w, INFO_H);
  // striped awning with a scalloped edge
  const n = Math.max(2, Math.round(w / 24 / 2) * 2 + 1);
  const s = w / n;
  for (let i = 0; i < n; i++) {
    g.beginPath();
    g.rect(i * s, INFO_H, s, 3);
    g.arc(i * s + s / 2, INFO_H + 3, s / 2, 0, Math.PI);
    g.save();
    g.clip();
    g.fillStyle = i % 2 ? C.white : C.red;
    g.fillRect(i * s, INFO_H, s, 9);
    g.restore();
  }
}

/** Everything that stands still: tiles, awning, counter, the scale's chains and pan. */
export function paintShop(g: CanvasRenderingContext2D, w: number, h: number, L: Layout, board: boolean): void {
  paintWall(g, w, h);
  if (board) return;
  const c = L.counter;
  roundRect(g, c.x, c.y + 3, c.w, c.h, 9);
  g.fillStyle = C.pine;
  g.fill();
  roundRect(g, c.x, c.y, c.w, c.h - 1, 9);
  g.fillStyle = C.mintLo;
  g.fill();
  g.lineWidth = 2;
  g.strokeStyle = C.slate;
  g.stroke();

  // hanging scale: hook, chains and pan
  const { x, y, r } = L.dial;
  const p = L.hand;
  const pan = p.y + p.h - 9 * L.u;
  g.strokeStyle = C.slate;
  g.lineWidth = 2;
  g.beginPath();
  for (const s of [-1, 1]) {
    g.moveTo(x + s * r * 0.5, y + r * 0.7);
    g.lineTo(x + s * (p.w / 2 - 10), pan);
  }
  g.stroke();
  g.beginPath();
  g.moveTo(p.x, pan - 5 * L.u);
  g.lineTo(p.x + p.w, pan - 5 * L.u);
  g.quadraticCurveTo(p.x + p.w - 8, p.y + p.h, p.x + p.w - 30 * L.u, p.y + p.h - 1);
  g.lineTo(p.x + 30 * L.u, p.y + p.h - 1);
  g.quadraticCurveTo(p.x + 8, p.y + p.h, p.x, pan - 5 * L.u);
  g.closePath();
  g.fillStyle = C.steel;
  g.fill();
  g.stroke();
}

/** Round red scale. `value` moves the needle, `text` is the big answer to "what is my count?". */
export function drawDial(g: CanvasRenderingContext2D, x: number, y: number, r: number, value: number, limit: number, text: string, light: boolean): void {
  const at = (v: number) => A0 + SWEEP * Math.max(-0.02, Math.min(1.03, v / DIAL_MAX));
  g.beginPath();
  g.arc(x, y, r, 0, Math.PI * 2);
  g.fillStyle = C.red;
  g.fill();
  g.lineWidth = 2;
  g.strokeStyle = C.slate;
  g.stroke();
  g.beginPath();
  g.arc(x, y, r * 0.88, 0, Math.PI * 2);
  g.fillStyle = light ? '#dff3e6' : C.white;
  g.fill();
  // the zone where Show is allowed
  g.beginPath();
  g.arc(x, y, r * 0.76, A0 - 0.05, at(limit));
  g.lineWidth = r * 0.17;
  g.strokeStyle = '#2f9e63';
  g.stroke();
  g.beginPath();
  for (let v = 0; v <= DIAL_MAX; v += 5) {
    const a = at(v);
    const r0 = r * (v % 10 ? 0.77 : 0.71);
    g.moveTo(x + Math.cos(a) * r0, y + Math.sin(a) * r0);
    g.lineTo(x + Math.cos(a) * r * 0.85, y + Math.sin(a) * r * 0.85);
  }
  g.lineWidth = Math.max(1, r * 0.032);
  g.strokeStyle = C.slate;
  g.stroke();
  g.save();
  g.translate(x, y);
  g.rotate(at(value));
  g.beginPath();
  g.moveTo(r * 0.93, 0);
  g.lineTo(r * 0.52, -r * 0.1);
  g.lineTo(r * 0.52, r * 0.1);
  g.closePath();
  g.fillStyle = C.orange;
  g.fill();
  g.lineWidth = Math.max(1, r * 0.035);
  g.stroke();
  g.restore();
  label(g, text, x, y, r * (text.length > 2 ? 0.52 : 0.72), { font: TITLE, max: r });
}

// ---------------------------------------------------------------- labels

export function label(g: CanvasRenderingContext2D, text: string, x: number, y: number, size: number, o: { color?: string; align?: CanvasTextAlign; weight?: number; max?: number; font?: string } = {}): void {
  const title = o.font === TITLE;
  g.font = `${title ? 400 : (o.weight ?? 700)} ${size}px ${o.font ?? HUD}`;
  g.textAlign = o.align ?? 'center';
  g.textBaseline = 'middle';
  g.fillStyle = o.color ?? C.ink;
  g.fillText(text, x, y + size * 0.06, o.max);
}

export const measure = (g: CanvasRenderingContext2D, text: string, size: number, font = HUD): number => {
  g.font = `${font === TITLE ? 400 : 700} ${size}px ${font}`;
  return g.measureText(text).width;
};

/** A price ticket with a cut corner on both left sides. Returns its width. */
export function drawTag(g: CanvasRenderingContext2D, text: string, cx: number, cy: number, size: number, max: number, o: { bg?: string; fg?: string; line?: string } = {}): number {
  const tw = Math.min(max - size * 1.2, measure(g, text, size));
  const w = tw + size * 1.2;
  const h = size * 1.42;
  const k = size * 0.32;
  g.beginPath();
  g.moveTo(cx - w / 2 + k, cy - h / 2);
  g.lineTo(cx + w / 2, cy - h / 2);
  g.lineTo(cx + w / 2, cy + h / 2);
  g.lineTo(cx - w / 2 + k, cy + h / 2);
  g.lineTo(cx - w / 2, cy + h / 2 - k);
  g.lineTo(cx - w / 2, cy - h / 2 + k);
  g.closePath();
  g.fillStyle = o.bg ?? C.cream;
  g.fill();
  if (o.line) {
    g.lineWidth = 1.3;
    g.strokeStyle = o.line;
    g.stroke();
  }
  label(g, text, cx + k * 0.3, cy, size, { color: o.fg ?? C.ink, max: tw });
  return w;
}

export interface SeatLook {
  name: string;
  line: string;
  /** Points so far as a share of the knock-out limit, or null when rounds are fixed. */
  share: number | null;
  color: string;
  turn: boolean;
  out: boolean;
}

export function drawSeat(g: CanvasRenderingContext2D, r: Rect, s: SeatLook): void {
  if (s.turn) {
    roundRect(g, r.x - 3, r.y - 3, r.w + 6, r.h + 6, 10);
    g.fillStyle = C.orange;
    g.fill();
  }
  roundRect(g, r.x, r.y, r.w, r.h, 7);
  g.fillStyle = s.out ? '#b9cfc5' : s.turn ? '#fff0c2' : C.white;
  g.fill();
  g.lineWidth = 1.6;
  g.strokeStyle = C.slate;
  g.stroke();
  const k = r.h / 35;
  const x = r.x + 7 * k;
  const max = r.w - 13 * k;
  g.beginPath();
  g.arc(x + 4 * k, r.y + 11 * k, 4 * k, 0, Math.PI * 2);
  g.fillStyle = s.color;
  g.fill();
  g.lineWidth = 1;
  g.stroke();
  label(g, s.name, x + 11 * k, r.y + 11 * k, 12.5 * k, { align: 'left', max: max - 11 * k, weight: 800, color: s.out ? C.dim : C.ink });
  label(g, s.line, x, r.y + 24 * k, 12 * k, { align: 'left', max, color: C.dim });
  if (s.share !== null && !s.out) drawShare(g, r.x + 5 * k, r.y + r.h - 4.5 * k, r.w - 10 * k, 2.6 * k, s.share);
}

/** How close to being knocked out: fills up from the left. */
export function drawShare(g: CanvasRenderingContext2D, x: number, y: number, w: number, h: number, share: number, from = share): void {
  g.fillStyle = 'rgba(28,47,54,.16)';
  g.fillRect(x, y, w, h);
  g.fillStyle = share >= 0.75 ? C.red : C.slate;
  g.fillRect(x, y, w * Math.min(1, share), h);
  if (share > from) {
    g.fillStyle = C.orange;
    g.fillRect(x + w * from, y, w * (Math.min(1, share) - from), h);
  }
}

/** The shop bell marks whoever called Show. */
export function drawBell(g: CanvasRenderingContext2D, x: number, y: number, s: number): void {
  g.beginPath();
  g.arc(x, y, s * 0.42, Math.PI, 0);
  g.lineTo(x + s * 0.55, y + s * 0.22);
  g.lineTo(x - s * 0.55, y + s * 0.22);
  g.closePath();
  g.fillStyle = C.sun;
  g.fill();
  g.lineWidth = Math.max(1, s * 0.09);
  g.lineJoin = 'round';
  g.strokeStyle = C.ink;
  g.stroke();
  g.beginPath();
  g.arc(x, y + s * 0.34, s * 0.12, 0, Math.PI * 2);
  g.fillStyle = C.ink;
  g.fill();
}

export const cardHeight = (w: number): number => w * CARD_RATIO;
