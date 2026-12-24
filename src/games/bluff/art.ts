/** Tall Story artwork: an interview room at night. Everything is drawn here. */
import type { Card, Suit } from '../../cards/deck';
import { drawSuit, paintBlank, roundRect, type TableSkin } from '../../cards/render';
import { INFO_H, type Layout, type Rect } from './layout';

export const C = {
  room: '#1d2125',
  desk: '#33302b',
  deskHi: '#4a4337',
  lamp: '#ffe2a3',
  paper: '#ece5d3',
  white: '#f8f4e8',
  folder: '#cfae74',
  stamp: '#b3261e',
  green: '#1f6b45',
  ink: '#23211f',
  dim: '#5d574c',
  back: '#2f4858',
};
export const TITLE = "'Rubik Dirt', 'Impact', sans-serif";
export const TYPE = "'Courier Prime', 'Courier New', monospace";

export const SUIT_INK: Record<Suit, string> = { S: '#23211f', H: '#b3261e', D: '#9a5b00', C: '#1c5f6b' };

// ---------------------------------------------------------------- cards

/** Suspects behind the court cards: a hat, a bob and a beard, in front of a height chart. */
function suspect(g: CanvasRenderingContext2D, rank: string, s: number, ink: string): void {
  g.strokeStyle = ink;
  g.globalAlpha = 0.35;
  g.lineWidth = s * 0.02;
  g.beginPath();
  for (const y of [-0.42, -0.2, 0.02, 0.24]) {
    g.moveTo(-0.5 * s, y * s);
    g.lineTo(0.5 * s, y * s);
  }
  g.stroke();
  g.globalAlpha = 1;
  g.fillStyle = ink;
  g.beginPath();
  g.ellipse(0, 0.5 * s, 0.42 * s, 0.26 * s, 0, Math.PI, 0);
  g.fill();
  if (rank === 'Q') {
    g.beginPath();
    g.ellipse(0, -0.08 * s, 0.31 * s, 0.33 * s, 0, 0, Math.PI * 2);
    g.fill();
  }
  g.fillStyle = C.white;
  g.beginPath();
  g.ellipse(0, -0.04 * s, 0.19 * s, 0.25 * s, 0, 0, Math.PI * 2);
  g.fill();
  g.lineWidth = s * 0.035;
  g.strokeStyle = ink;
  g.stroke();
  g.fillStyle = ink;
  for (const x of [-0.075, 0.075]) {
    g.beginPath();
    g.arc(x * s, -0.05 * s, 0.028 * s, 0, Math.PI * 2);
    g.fill();
  }
  if (rank === 'J') {
    g.fillRect(-0.34 * s, -0.24 * s, 0.68 * s, 0.07 * s);
    g.fillRect(-0.2 * s, -0.46 * s, 0.4 * s, 0.25 * s);
  } else if (rank === 'Q') {
    g.beginPath();
    g.ellipse(0, -0.26 * s, 0.21 * s, 0.09 * s, 0, 0, Math.PI * 2);
    g.fill();
  } else {
    g.beginPath();
    g.moveTo(-0.19 * s, 0.02 * s);
    g.quadraticCurveTo(0, 0.02 * s, 0.19 * s, 0.02 * s);
    g.quadraticCurveTo(0.17 * s, 0.32 * s, 0, 0.33 * s);
    g.quadraticCurveTo(-0.17 * s, 0.32 * s, -0.19 * s, 0.02 * s);
    g.fill();
    g.beginPath();
    g.moveTo(-0.22 * s, -0.22 * s);
    for (const [x, y] of [[-0.24, -0.46], [-0.11, -0.33], [0, -0.5], [0.11, -0.33], [0.24, -0.46], [0.22, -0.22]] as const) g.lineTo(x * s, y * s);
    g.fill();
  }
}

/** An ace is a clear fingerprint. */
function print(g: CanvasRenderingContext2D, s: number, ink: string): void {
  g.strokeStyle = ink;
  g.lineWidth = s * 0.045;
  g.lineCap = 'round';
  for (let i = 0; i < 5; i++) {
    const r = 0.08 + i * 0.095;
    g.beginPath();
    g.ellipse(0, 0.02 * s, r * 0.78 * s, r * s, 0, Math.PI * (0.78 - i * 0.03), Math.PI * (2.2 + i * 0.05));
    g.stroke();
  }
}

export function paintFace(g: CanvasRenderingContext2D, card: Card, w: number, h: number): void {
  const suit = card[1] as Suit;
  const ink = SUIT_INK[suit];
  paintBlank(g, w, h, C.white);
  const text = card[0] === 'T' ? '10' : card[0]!;
  g.fillStyle = ink;
  g.textAlign = 'center';
  g.textBaseline = 'alphabetic';
  g.font = `700 ${w * 0.54}px ${TYPE}`;
  g.fillText(text, w * 0.25, w * 0.44, w * 0.42);
  drawSuit(g, suit, w * 0.78, w * 0.26, w * 0.25, ink);
  g.save();
  g.translate(w * 0.5, h * 0.66);
  if ('JQK'.includes(text)) suspect(g, text, w * 0.72, ink);
  else if (text === 'A') print(g, w * 0.62, ink);
  else drawSuit(g, suit, 0, 0, w * 0.56, ink);
  g.restore();
}

function paintBack(g: CanvasRenderingContext2D, w: number, h: number): void {
  paintBlank(g, w, h, C.back);
  g.strokeStyle = C.paper;
  g.lineWidth = Math.max(0.8, w * 0.025);
  g.strokeRect(w * 0.1, w * 0.1, w * 0.8, h - w * 0.2);
  g.fillStyle = C.paper;
  g.textAlign = 'center';
  g.textBaseline = 'middle';
  g.font = `400 ${w * 0.72}px ${TITLE}`;
  g.fillText('?', w / 2, h * 0.53);
}

export const SKIN: TableSkin = {
  id: 'tall-story',
  face: C.white,
  edge: 'rgba(20,18,16,.75)',
  radius: 0.06,
  suits: SUIT_INK,
  rankFont: TYPE,
  font: TYPE,
  text: C.paper,
  accent: C.stamp,
  plate: C.paper,
  back: paintBack,
};

// ---------------------------------------------------------------- the desk

export function paintDesk(g: CanvasRenderingContext2D, w: number, h: number, L: Layout): void {
  g.fillStyle = C.desk;
  g.fillRect(0, 0, w, h);
  // boards
  g.strokeStyle = 'rgba(0,0,0,.22)';
  g.lineWidth = 1.5;
  g.beginPath();
  for (let y = INFO_H + 44; y < h; y += 74) {
    g.moveTo(0, y);
    g.lineTo(w, y);
  }
  g.stroke();
  const s = L.sheet;
  const cx = s.x + s.w / 2;
  const cy = s.y + s.h / 2;
  const light = g.createRadialGradient(cx, cy, 10, cx, cy, Math.max(w * 0.62, h * 0.55));
  light.addColorStop(0, 'rgba(255,226,163,.42)');
  light.addColorStop(0.55, 'rgba(255,226,163,.13)');
  light.addColorStop(1, 'rgba(0,0,0,.3)');
  g.fillStyle = light;
  g.fillRect(0, 0, w, h);
  g.fillStyle = C.room;
  g.fillRect(0, 0, w, INFO_H);
  // folder under the statement, with its tab
  g.fillStyle = 'rgba(0,0,0,.3)';
  g.fillRect(s.x - 1, s.y + 3, s.w + 5, s.h + 3);
  g.fillStyle = C.folder;
  roundRect(g, s.x - 3, s.y - 3, s.w + 6, s.h + 6, 4);
  g.fill();
  sheetOf(g, s);
  // paper clip
  g.strokeStyle = '#8b8f94';
  g.lineWidth = 2;
  roundRect(g, s.x + 12, s.y - 6, 8, 22, 4);
  g.stroke();
  if (L.log) sheetOf(g, L.log);
}

/** Lined paper. */
function sheetOf(g: CanvasRenderingContext2D, r: Rect): void {
  g.fillStyle = C.paper;
  g.fillRect(r.x, r.y, r.w, r.h);
  g.strokeStyle = 'rgba(47,72,88,.13)';
  g.lineWidth = 1;
  g.beginPath();
  for (let y = r.y + 22; y < r.y + r.h - 4; y += 19) {
    g.moveTo(r.x + 4, y + 0.5);
    g.lineTo(r.x + r.w - 4, y + 0.5);
  }
  g.stroke();
}

// ---------------------------------------------------------------- labels

export interface LabelOpts {
  color?: string;
  align?: CanvasTextAlign;
  bold?: boolean;
  max?: number;
  font?: string;
}

export function label(g: CanvasRenderingContext2D, text: string, x: number, y: number, size: number, o: LabelOpts = {}): void {
  g.font = `${o.font === TITLE ? 400 : o.bold === false ? 400 : 700} ${size}px ${o.font ?? TYPE}`;
  g.textAlign = o.align ?? 'center';
  g.textBaseline = 'middle';
  g.fillStyle = o.color ?? C.ink;
  g.fillText(text, x, y + size * 0.06, o.max);
}

export const measure = (g: CanvasRenderingContext2D, text: string, size: number, font = TYPE): number => {
  g.font = `${font === TITLE ? 400 : 700} ${size}px ${font}`;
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
  const h = size * 1.7;
  g.fillStyle = C.stamp;
  g.fillRect(cx - w / 2, cy - h / 2, w, h);
  label(g, text, cx, cy, size, { color: C.white, max: tw });
}

/** Rubber stamp, slightly turned. `t` 0..1: it comes down from above. */
export function drawStamp(g: CanvasRenderingContext2D, text: string, cx: number, cy: number, size: number, color: string, t: number): void {
  if (t <= 0) return;
  g.save();
  g.translate(cx, cy);
  g.rotate(-0.13);
  const k = 1 + (1 - t) * (1 - t) * 1.6;
  g.scale(k, k);
  g.globalAlpha = Math.min(1, t * 1.8);
  const tw = measure(g, text, size, TITLE);
  const w = tw + size * 0.7;
  const h = size * 1.35;
  g.fillStyle = 'rgba(248,244,232,.9)';
  g.fillRect(-w / 2, -h / 2, w, h);
  g.strokeStyle = color;
  g.lineWidth = size * 0.1;
  g.strokeRect(-w / 2, -h / 2, w, h);
  label(g, text, 0, 0, size, { font: TITLE, color });
  g.restore();
}

export interface PlateLook {
  name: string;
  cards: string;
  note: string;
  color: string;
  turn: boolean;
  out: boolean;
  /** Whose statement is being questioned. */
  accused: boolean;
}

export function drawPlate(g: CanvasRenderingContext2D, r: Rect, p: PlateLook): void {
  const k = r.h / 40;
  if (p.turn) {
    g.fillStyle = C.lamp;
    g.fillRect(r.x - 3, r.y - 3, r.w + 6, r.h + 6);
  }
  g.fillStyle = p.out ? '#9c968a' : p.accused ? C.white : C.paper;
  g.fillRect(r.x, r.y, r.w, r.h);
  g.fillStyle = p.color;
  g.fillRect(r.x, r.y, 5 * k, r.h);
  if (p.accused) {
    g.strokeStyle = C.stamp;
    g.lineWidth = 2;
    g.strokeRect(r.x + 1, r.y + 1, r.w - 2, r.h - 2);
  }
  const x = r.x + 10 * k;
  const room = r.w - 14 * k;
  const size = 13.5 * k;
  label(g, clip(g, p.name, size, room), x, r.y + 11.5 * k, size, { align: 'left', max: room });
  const big = 19 * k;
  label(g, p.cards, x, r.y + 28.5 * k, big, { align: 'left', max: room });
  const cw = Math.min(room, measure(g, p.cards, big));
  const left = room - cw - 5 * k;
  if (p.note && left > 24 * k) label(g, p.note, r.x + r.w - 5 * k, r.y + 29.5 * k, 12 * k, { align: 'right', color: p.accused ? C.stamp : C.dim, max: left });
}

export function drawKey(g: CanvasRenderingContext2D, r: Rect, text: string, on: boolean, have: number): void {
  roundRect(g, r.x, r.y, r.w, r.h, 5);
  g.fillStyle = on ? C.stamp : C.white;
  g.fill();
  g.strokeStyle = C.ink;
  g.lineWidth = 1.3;
  g.stroke();
  const size = Math.min(r.h * 0.66, r.w * 0.6);
  label(g, text, r.x + r.w / 2, r.y + r.h * 0.46, size, { color: on ? C.white : C.ink });
  // dots: how many of them I hold
  g.fillStyle = on ? C.white : C.dim;
  const n = Math.min(have, 8);
  const step = Math.min(5, (r.w - 6) / 8);
  for (let i = 0; i < n; i++) g.fillRect(r.x + r.w / 2 + (i - (n - 1) / 2) * step - 1.2, r.y + r.h - 5, 2.4, 2.4);
}

/** "2 of 3" on a pile of equal ranks in my hand. */
export function drawBadge(g: CanvasRenderingContext2D, x: number, y: number, text: string, size: number, on: boolean): void {
  const w = measure(g, text, size) + size * 0.6;
  const h = size * 1.35;
  roundRect(g, x - w, y - h, w, h, 3);
  g.fillStyle = on ? C.stamp : C.ink;
  g.fill();
  label(g, text, x - w / 2, y - h / 2, size, { color: C.white });
}
