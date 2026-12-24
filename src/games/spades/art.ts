/** Late Set artwork: a jazz record sleeve in navy and orange. Everything is drawn here. */
import type { Card, Suit } from '../../cards/deck';
import { drawSuit, paintBlank, roundRect, type TableSkin } from '../../cards/render';
import { INFO_H, type Layout, type Rect } from './layout';

export const C = {
  navy: '#16324f',
  deep: '#0e2236',
  orange: '#f08a24',
  orangeHi: '#ffb35c',
  sleeve: '#f4ecd8',
  paper: '#fffdf6',
  smoke: '#9db4cc',
  ink: '#1c1c22',
  dim: '#57606b',
  red: '#b3261e',
};
export const TITLE = "'Staatliches', 'Oswald', Impact, sans-serif";
export const HUD = "'Cabin', 'Segoe UI', system-ui, sans-serif";

/** Four different inks; spades are the trumps and get dark cards of their own. */
export const SUIT_INK: Record<Suit, string> = { S: C.sleeve, H: '#c5321d', D: '#a96a00', C: '#1f7370' };

/** 0 = our side, 1 = theirs. */
export type Side = 0 | 1;
const GROUND = [C.orange, C.navy] as const;
const PRINT = [C.ink, C.sleeve] as const;

// ---------------------------------------------------------------- cards

function instrument(g: CanvasRenderingContext2D, rank: string, s: number, ink: string, ground: string): void {
  g.fillStyle = ink;
  g.strokeStyle = ink;
  g.lineCap = 'round';
  g.lineJoin = 'round';
  g.beginPath();
  if (rank === 'J') {
    // trumpet
    g.moveTo(-0.5 * s, -0.05 * s);
    g.lineTo(0.2 * s, -0.05 * s);
    g.quadraticCurveTo(0.36 * s, -0.08 * s, 0.5 * s, -0.27 * s);
    g.lineTo(0.5 * s, 0.27 * s);
    g.quadraticCurveTo(0.36 * s, 0.08 * s, 0.2 * s, 0.05 * s);
    g.lineTo(-0.5 * s, 0.05 * s);
    g.closePath();
    g.fill();
    g.lineWidth = 0.07 * s;
    g.strokeRect(-0.24 * s, 0.02 * s, 0.4 * s, 0.2 * s);
    for (const x of [-0.16, -0.04, 0.08]) g.fillRect((x - 0.035) * s, -0.27 * s, 0.07 * s, 0.24 * s);
  } else if (rank === 'Q') {
    // microphone
    g.arc(0, -0.24 * s, 0.25 * s, 0, Math.PI * 2);
    g.fill();
    g.fillRect(-0.29 * s, -0.09 * s, 0.58 * s, 0.09 * s);
    g.beginPath();
    g.moveTo(-0.14 * s, 0.04 * s);
    g.lineTo(0.14 * s, 0.04 * s);
    g.lineTo(0.07 * s, 0.55 * s);
    g.lineTo(-0.07 * s, 0.55 * s);
    g.fill();
    g.strokeStyle = ground;
    g.lineWidth = 0.035 * s;
    g.beginPath();
    for (const y of [-0.34, -0.25, -0.16]) {
      g.moveTo(-0.17 * s, y * s);
      g.lineTo(0.17 * s, y * s);
    }
    g.stroke();
  } else if (rank === 'K') {
    // piano keys under a crown of hammers
    g.fillRect(-0.44 * s, -0.12 * s, 0.88 * s, 0.6 * s);
    g.fillStyle = ground;
    for (let i = 0; i < 4; i++) g.fillRect((-0.4 + i * 0.205) * s, -0.07 * s, 0.18 * s, 0.5 * s);
    g.fillStyle = ink;
    for (let i = 0; i < 3; i++) g.fillRect((-0.265 + i * 0.205) * s, -0.07 * s, 0.11 * s, 0.28 * s);
    g.beginPath();
    g.moveTo(-0.44 * s, -0.17 * s);
    for (const [x, y] of [[-0.44, -0.46], [-0.21, -0.3], [0, -0.52], [0.21, -0.3], [0.44, -0.46], [0.44, -0.17]] as const) g.lineTo(x * s, y * s);
    g.fill();
  } else {
    // ace: the record itself
    g.arc(0, 0, 0.5 * s, 0, Math.PI * 2);
    g.fill();
    g.strokeStyle = ground;
    g.lineWidth = 0.018 * s;
    for (const r of [0.44, 0.38, 0.32]) {
      g.beginPath();
      g.arc(0, 0, r * s, 0, Math.PI * 2);
      g.stroke();
    }
    g.beginPath();
    g.arc(0, 0, 0.25 * s, 0, Math.PI * 2);
    g.fillStyle = ground;
    g.fill();
  }
}

/** `pale`: cannot be played now, printed faintly. */
export function paintFace(g: CanvasRenderingContext2D, card: Card, w: number, h: number, pale = false): void {
  const suit = card[1] as Suit;
  const trump = suit === 'S';
  const ground = trump ? C.navy : C.paper;
  const ink = SUIT_INK[suit];
  paintBlank(g, w, h, ground);
  const text = card[0] === 'T' ? '10' : card[0]!;
  g.fillStyle = ink;
  g.textAlign = 'center';
  g.textBaseline = 'alphabetic';
  g.font = `400 ${w * 0.5}px ${TITLE}`;
  g.fillText(text, w * 0.21, w * 0.45, w * 0.36);
  drawSuit(g, suit, w * 0.21, w * 0.64, w * 0.28, ink);
  g.save();
  g.translate(w * 0.64, h * 0.62);
  if ('AJQK'.includes(text)) {
    instrument(g, text, w * 0.56, trump ? C.orange : ink, ground);
    if (text === 'A') drawSuit(g, suit, 0, 0, w * 0.17, trump ? C.orange : ink);
  } else drawSuit(g, suit, 0, 0, w * 0.5, trump ? C.smoke : ink);
  g.restore();
  if (!pale) return;
  roundRect(g, 0.5, 0.5, w - 1, h - 1, w * 0.05);
  g.fillStyle = trump ? 'rgba(190,196,196,.62)' : 'rgba(222,213,193,.68)';
  g.fill();
}

function paintBack(g: CanvasRenderingContext2D, w: number, h: number): void {
  paintBlank(g, w, h, C.navy);
  g.beginPath();
  g.arc(w / 2, h / 2, w * 0.36, 0, Math.PI * 2);
  g.fillStyle = C.orange;
  g.fill();
}

export const SKIN: TableSkin = {
  id: 'late-set',
  face: C.paper,
  edge: 'rgba(28,28,34,.7)',
  radius: 0.05,
  suits: SUIT_INK,
  rankFont: TITLE,
  font: HUD,
  text: C.ink,
  accent: C.orange,
  plate: C.paper,
  back: paintBack,
};

// ---------------------------------------------------------------- the sleeve

/** Cream sleeve with the record under the trick. The label turns orange once spades are open. */
export function paintSleeve(g: CanvasRenderingContext2D, w: number, h: number, L: Layout, open: boolean, back: boolean): void {
  g.fillStyle = C.deep;
  g.fillRect(0, 0, w, h);
  g.fillStyle = C.sleeve;
  g.fillRect(3, INFO_H, w - 6, h - INFO_H - 3);
  g.save();
  g.beginPath();
  g.rect(3, INFO_H, w - 6, h - INFO_H - 3);
  g.clip();
  // big soft blocks of the cover design
  if (back || w > 620) {
    g.fillStyle = 'rgba(240,138,36,.16)';
    g.beginPath();
    g.arc(w * 0.06, h * 0.98, Math.min(w, h) * 0.42, 0, Math.PI * 2);
    g.fill();
    g.fillStyle = 'rgba(22,50,79,.1)';
    for (let i = 0; i < 6; i++) g.fillRect(w - 26 - i * 22, INFO_H, 12, h * (0.3 + 0.11 * ((i * 5) % 6)));
  }
  if (!back) {
    const t = L.trick;
    const r = Math.min(L.trickBox.h * 0.52, L.trickBox.w * 0.52);
    g.beginPath();
    g.arc(t.x, t.y, r, 0, Math.PI * 2);
    g.fillStyle = C.ink;
    g.fill();
    g.strokeStyle = 'rgba(157,180,204,.22)';
    g.lineWidth = 1;
    for (let k = 0.44; k < 0.97; k += 0.075) {
      g.beginPath();
      g.arc(t.x, t.y, r * k, 0, Math.PI * 2);
      g.stroke();
    }
    g.beginPath();
    g.arc(t.x, t.y, r * 0.34, 0, Math.PI * 2);
    g.fillStyle = open ? C.orange : C.smoke;
    g.fill();
    drawSuit(g, 'S', t.x, t.y, r * 0.3, C.ink);
  }
  g.restore();
}

/** Ruffing cuts the colours over: an orange disc spreads over the record and fades. `t` 0..1. */
export function drawCut(g: CanvasRenderingContext2D, L: Layout, t: number): void {
  g.globalAlpha = 1 - t * t;
  g.beginPath();
  g.arc(L.trick.x, L.trick.y, Math.min(L.trickBox.h, L.trickBox.w) * (0.15 + 0.42 * Math.min(1, t * 2.4)), 0, Math.PI * 2);
  g.fillStyle = C.orange;
  g.fill();
  g.globalAlpha = 1;
}

// ---------------------------------------------------------------- labels

export function label(g: CanvasRenderingContext2D, text: string, x: number, y: number, size: number, o: { color?: string; align?: CanvasTextAlign; weight?: number; max?: number; font?: string } = {}): void {
  g.font = `${o.font === TITLE ? 400 : (o.weight ?? 600)} ${size}px ${o.font ?? HUD}`;
  g.textAlign = o.align ?? 'center';
  g.textBaseline = 'middle';
  g.fillStyle = o.color ?? C.ink;
  g.fillText(text, x, y + size * 0.05, o.max);
}

export const measure = (g: CanvasRenderingContext2D, text: string, size: number, font = HUD): number => {
  g.font = `${font === TITLE ? 400 : 600} ${size}px ${font}`;
  return g.measureText(text).width;
};

/** Narrow a little if need be; a much longer text is cut short instead of being crushed. */
export function clip(g: CanvasRenderingContext2D, text: string, size: number, max: number): string {
  let t = text;
  while (t.length > 2 && measure(g, t, size) > max * 1.18) t = `${t.replace(/…$/, '').slice(0, -1).trimEnd()}…`;
  return t;
}

export function drawSlip(g: CanvasRenderingContext2D, text: string, cx: number, cy: number, size: number, max: number): void {
  const tw = Math.min(max - size * 1.3, measure(g, text, size));
  const w = tw + size * 1.3;
  const h = size * 1.6;
  g.fillStyle = C.ink;
  g.fillRect(cx - w / 2, cy - h / 2, w, h);
  g.fillStyle = C.orange;
  g.fillRect(cx - w / 2, cy - h / 2, 5, h);
  label(g, text, cx + 2, cy, size, { color: C.sleeve, max: tw });
}

/** Team colour and team pattern: stripes for us, dots for them. */
function ground(g: CanvasRenderingContext2D, r: Rect, side: Side, patternW: number): void {
  g.fillStyle = GROUND[side];
  g.fillRect(r.x, r.y, r.w, r.h);
  g.save();
  g.beginPath();
  g.rect(r.x + r.w - patternW, r.y, patternW, r.h);
  g.clip();
  const x0 = r.x + r.w - patternW;
  if (side === 0) {
    g.strokeStyle = 'rgba(28,28,34,.2)';
    g.lineWidth = 3;
    g.beginPath();
    for (let x = x0 - r.h; x < r.x + r.w; x += 8) {
      g.moveTo(x, r.y + r.h);
      g.lineTo(x + r.h, r.y);
    }
    g.stroke();
  } else {
    g.fillStyle = 'rgba(157,180,204,.32)';
    g.beginPath();
    for (let y = r.y + 5, k = 0; y < r.y + r.h; y += 7, k++)
      for (let x = x0 + 4 + (k % 2) * 4; x < r.x + r.w; x += 8) {
        g.moveTo(x + 1.6, y);
        g.arc(x, y, 1.6, 0, Math.PI * 2);
      }
    g.fill();
  }
  g.restore();
}

export interface BoardLook {
  title: string;
  score: number;
  /** Tricks and bid; the bid is null while it is not complete. */
  won: number;
  bid: number | null;
  /** Bags from earlier hands and extra tricks of this one. */
  bags: number;
  extra: number;
  penalty: boolean;
  line: string;
  warn: boolean;
}

/** Ten boxes, one per bag: full at ten costs 100 points. */
export function drawBags(g: CanvasRenderingContext2D, x: number, y: number, w: number, h: number, side: Side, bags: number, extra: number): void {
  const step = w / 10;
  for (let i = 0; i < 10; i++) {
    const bx = x + i * step;
    g.lineWidth = 1;
    g.strokeStyle = PRINT[side];
    if (i < bags + extra) {
      g.fillStyle = i < bags ? PRINT[side] : side === 0 ? C.red : C.orangeHi;
      g.fillRect(bx, y, step - 2, h);
    }
    g.strokeRect(bx + 0.5, y + 0.5, step - 3, h - 1);
  }
}

export function drawBoard(g: CanvasRenderingContext2D, r: Rect, k: number, side: Side, b: BoardLook): void {
  ground(g, r, side, r.w * 0.16);
  const ink = PRINT[side];
  const big = 47 * k;
  const text = b.bid === null ? '–' : b.bid === 0 ? 'Nil' : `${b.won}/${b.bid}`;
  const bw = Math.min(r.w * 0.45, 88 * k);
  label(g, text, r.x + 7 * k, r.y + r.h * 0.53, big, { font: TITLE, color: ink, align: 'left', max: bw - 8 * k });
  const x = r.x + bw + 4 * k;
  const room = r.x + r.w - x - 6 * k;
  label(g, b.title, x, r.y + 12.5 * k, 14 * k, { align: 'left', color: ink, weight: 700 });
  label(g, String(b.score).replace('-', '−'), x + Math.min(room, 86 * k), r.y + 12.5 * k, 20 * k, { align: 'right', color: ink, font: TITLE, max: room - 36 * k });
  if (b.penalty) drawBags(g, x, r.y + 24.5 * k, Math.min(room, 86 * k), 8 * k, side, b.bags, b.extra);
  else label(g, `${b.bags + b.extra} bags`, x, r.y + 29 * k, 12.5 * k, { align: 'left', color: ink });
  const y = r.y + 45.5 * k;
  if (b.warn) {
    g.fillStyle = side === 0 ? C.ink : C.orangeHi;
    g.fillRect(x - 3 * k, y - 8 * k, room + 5 * k, 16 * k);
  }
  label(g, b.line, x, y, 12.5 * k, { align: 'left', color: b.warn ? (side === 0 ? C.orangeHi : C.ink) : ink, max: room, weight: b.warn ? 700 : 600 });
}

export interface PlateLook {
  name: string;
  note: string;
  tally: string;
  side: Side;
  turn: boolean;
}

export function drawPlate(g: CanvasRenderingContext2D, r: Rect, k: number, p: PlateLook): void {
  if (p.turn) {
    g.fillStyle = C.ink;
    g.fillRect(r.x - 5, r.y - 5, r.w + 10, r.h + 10);
    g.fillStyle = C.paper;
    g.fillRect(r.x - 2.5, r.y - 2.5, r.w + 5, r.h + 5);
  }
  const tall = r.h > 40 * k;
  ground(g, r, p.side, Math.min(r.w * 0.22, 26 * k));
  const ink = PRINT[p.side];
  const x = r.x + 7 * k;
  if (tall) {
    const size = 14 * k;
    label(g, clip(g, p.name, size, r.w - 12 * k), x, r.y + 13 * k, size, { align: 'left', color: ink, max: r.w - 12 * k });
    label(g, p.tally, x, r.y + 33 * k, 23 * k, { align: 'left', color: ink, font: TITLE });
    const tw = measure(g, p.tally, 23 * k, TITLE);
    if (p.note && r.w - tw - 20 * k > 30 * k) label(g, p.note, x + tw + 6 * k, r.y + 34 * k, 12.5 * k, { align: 'left', color: ink, max: r.w - tw - 18 * k });
    return;
  }
  const y = r.y + r.h / 2;
  const tw = measure(g, p.tally, 21 * k, TITLE);
  label(g, p.tally, r.x + r.w - 7 * k, y, 21 * k, { align: 'right', color: ink, font: TITLE });
  const nw = p.note ? measure(g, p.note, 12.5 * k) + 8 * k : 0;
  const size = 14.5 * k;
  const room = r.w - tw - nw - 22 * k;
  const name = clip(g, p.name, size, room);
  label(g, name, x, y, size, { align: 'left', color: ink, max: room });
  if (p.note) label(g, p.note, x + Math.min(room, measure(g, name, size)) + 7 * k, y, 12.5 * k, { align: 'left', color: ink, weight: 500 });
}

/** One bid to choose. */
export function drawBid(g: CanvasRenderingContext2D, r: Rect, n: number, on: boolean): void {
  g.fillStyle = on ? C.orange : C.paper;
  g.fillRect(r.x, r.y, r.w, r.h);
  g.lineWidth = on ? 2.5 : 1.2;
  g.strokeStyle = C.ink;
  g.strokeRect(r.x + 0.5, r.y + 0.5, r.w - 1, r.h - 1);
  label(g, n === 0 ? 'Nil' : String(n), r.x + r.w / 2, r.y + r.h / 2, Math.min(r.h * 0.62, r.w * (n === 0 ? 0.6 : 0.78)), { font: TITLE, color: n === 0 && !on ? C.navy : C.ink });
}

export interface BackLook {
  title: string;
  names: string;
  lines: { text: string; value: string; bad?: boolean }[];
  delta: number;
  score: number;
  bags: number;
  penalty: boolean;
}

/** One side of the sleeve's back: how the points came about. */
export function drawBackSide(g: CanvasRenderingContext2D, r: Rect, k: number, side: Side, b: BackLook): void {
  ground(g, r, side, 0);
  const ink = PRINT[side];
  const x = r.x + 10 * k;
  const right = r.x + r.w - 10 * k;
  const room = r.w - 20 * k;
  const rows = b.lines.length;
  const foot = 62 * k;
  label(g, b.title, x, r.y + 18 * k, 25 * k, { font: TITLE, align: 'left', color: ink });
  label(g, `${b.delta >= 0 ? '+' : '−'}${Math.abs(b.delta)}`, right, r.y + 18 * k, 31 * k, { font: TITLE, align: 'right', color: ink });
  label(g, b.names, x, r.y + 38 * k, 13 * k, { align: 'left', color: ink, max: room });
  const y0 = r.y + 50 * k;
  const step = Math.min(24 * k, (r.h - foot - 50 * k) / Math.max(1, rows));
  g.fillStyle = ink;
  g.fillRect(x, y0, room, 1.5);
  b.lines.forEach((l, i) => {
    const y = y0 + step * (i + 0.55);
    const size = Math.min(14 * k, step * 0.72);
    const vw = measure(g, l.value, size);
    label(g, l.text, x, y, size, { align: 'left', color: ink, max: room - vw - 6 * k, weight: l.bad ? 700 : 600 });
    label(g, l.value, right, y, size, { align: 'right', color: ink, weight: 700 });
  });
  g.fillStyle = ink;
  g.fillRect(x, r.y + r.h - foot, room, 1.5);
  label(g, 'Total', x, r.y + r.h - foot + 18 * k, 14 * k, { align: 'left', color: ink });
  label(g, String(b.score).replace('-', '−'), right, r.y + r.h - foot + 19 * k, 29 * k, { font: TITLE, align: 'right', color: ink });
  const by = r.y + r.h - 16 * k;
  label(g, 'Bags', x, by, 13 * k, { align: 'left', color: ink });
  if (b.penalty) drawBags(g, x + 36 * k, by - 5 * k, Math.min(room - 36 * k, 120 * k), 10 * k, side, b.bags, 0);
  else label(g, String(b.bags), right, by, 14 * k, { align: 'right', color: ink });
}
