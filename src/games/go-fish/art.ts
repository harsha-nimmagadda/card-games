/** Pocket Pond artwork: a picture book pond. Everything is drawn here; the fish themselves are in fish.ts. */
import { paintBlank, roundRect, type TableSkin } from '../../cards/render';
import { BODY, FINS, INK, LOOKS } from './fish';
import { INFO_H, type Layout, type Rect } from './layout';

export const C = {
  shallows: '#7fd0d6',
  deep: '#2f9aa6',
  sand: '#fdf1cf',
  goldfish: '#f2843c',
  float: '#e2574c',
  ink: INK,
  dim: '#4d6772',
  paper: '#fffaf0',
  reed: '#3f7f4f',
  shore: '#ecd9a4',
};
export const TITLE = "'Grandstander', 'Comic Sans MS', cursive";
export const TEXT = "'Averia Sans Libre', 'Trebuchet MS', sans-serif";

type G = CanvasRenderingContext2D;

// ---------------------------------------------------------------- text

export interface LabelOpts {
  color?: string;
  align?: CanvasTextAlign;
  max?: number;
  title?: boolean;
  /** Outline behind the letters. */
  halo?: string;
}

const font = (size: number, title: boolean | undefined) => `${title ? 800 : 700} ${size}px ${title ? TITLE : TEXT}`;

export function label(g: G, text: string, x: number, y: number, size: number, o: LabelOpts = {}): void {
  g.font = font(size, o.title);
  g.textAlign = o.align ?? 'center';
  g.textBaseline = 'middle';
  const yy = y + size * (o.title ? 0.1 : 0.04);
  if (o.halo) {
    g.strokeStyle = o.halo;
    g.lineWidth = size * 0.24;
    g.lineJoin = 'round';
    g.strokeText(text, x, yy, o.max);
  }
  g.fillStyle = o.color ?? C.ink;
  g.fillText(text, x, yy, o.max);
}

export const measure = (g: G, text: string, size: number, title = false): number => {
  g.font = font(size, title);
  return g.measureText(text).width;
};

/** Narrow a little if need be; a much longer text is cut short instead of being crushed. */
export function clip(g: G, text: string, size: number, max: number, title = false): string {
  let t = text;
  while (t.length > 2 && measure(g, t, size, title) > max * 1.12) t = `${t.replace(/…$/, '').slice(0, -1).trimEnd()}…`;
  return t;
}

// ---------------------------------------------------------------- fish

const paths = new Map<string, Path2D>();
const path = (d: string): Path2D => {
  let p = paths.get(d);
  if (!p) paths.set(d, (p = new Path2D(d)));
  return p;
};

/** `w` = length of the fish. `flip`: it looks to the right. */
export function drawFish(g: G, rank: string, x: number, y: number, w: number, o: { flip?: boolean; turn?: number; number?: boolean } = {}): void {
  const f = LOOKS[rank];
  if (!f) return;
  const k = w / 96;
  g.save();
  g.translate(x, y);
  if (o.turn) g.rotate(o.turn);
  g.save();
  g.scale(o.flip ? -k : k, k);
  g.lineJoin = 'round';
  g.strokeStyle = INK;
  g.lineWidth = 2.5;
  g.fillStyle = f.fin;
  g.fill(path(FINS));
  g.stroke(path(FINS));
  g.fillStyle = f.body;
  g.fill(path(BODY));
  for (const m of f.marks) {
    g.fillStyle = m.fill;
    g.fill(path(m.d));
  }
  g.stroke(path(BODY));
  g.fillStyle = '#fff';
  g.beginPath();
  g.arc(-27, -5, 5.5, 0, Math.PI * 2);
  g.fill();
  g.stroke();
  g.fillStyle = INK;
  g.beginPath();
  g.arc(-28.5, -5, 2, 0, Math.PI * 2);
  g.fill();
  g.restore();
  if (o.number !== false) label(g, rank === 'T' ? '10' : rank, (o.flip ? -3 : 3) * k, k, 32 * k, { title: true, color: '#fff', halo: INK });
  g.restore();
}

// ---------------------------------------------------------------- cards

export function paintFace(g: G, rank: string, w: number, h: number): void {
  paintBlank(g, w, h, C.paper);
  g.save();
  roundRect(g, w * 0.07, h * 0.42, w * 0.86, h * 0.52, w * 0.09);
  g.fillStyle = C.shallows;
  g.fill();
  g.clip();
  g.fillStyle = C.deep;
  g.beginPath();
  g.moveTo(0, h * 0.86);
  g.quadraticCurveTo(w * 0.25, h * 0.79, w * 0.5, h * 0.86);
  g.quadraticCurveTo(w * 0.75, h * 0.92, w, h * 0.85);
  g.lineTo(w, h);
  g.lineTo(0, h);
  g.fill();
  g.restore();
  drawFish(g, rank, w * 0.49, h * 0.69, w * 0.76, { number: false });
  label(g, rank === 'T' ? '10' : rank, w * 0.5, h * 0.215, w * 0.6, { title: true, max: w * 0.8 });
}

function paintBack(g: G, w: number, h: number): void {
  paintBlank(g, w, h, C.deep);
  g.save();
  roundRect(g, w * 0.09, w * 0.09, w * 0.82, h - w * 0.18, w * 0.09);
  g.clip();
  g.fillStyle = C.shallows;
  g.fillRect(0, 0, w, h);
  g.strokeStyle = '#fff';
  g.globalAlpha = 0.7;
  g.lineWidth = Math.max(1, w * 0.035);
  for (let i = 0; i < 5; i++) {
    const y = h * (0.16 + i * 0.18);
    g.beginPath();
    g.moveTo(-w * 0.1, y);
    for (let k = 0; k < 4; k++) g.quadraticCurveTo(w * (0.02 + k * 0.3), y + (k % 2 ? 1 : -1) * w * 0.1, w * (0.2 + k * 0.3), y);
    g.stroke();
  }
  g.restore();
  drawFloat(g, w / 2, h / 2, w * 0.24);
}

export const SKIN: TableSkin = {
  id: 'pocket-pond',
  face: C.paper,
  edge: C.ink,
  radius: 0.13,
  rankFont: TITLE,
  font: TEXT,
  text: C.ink,
  accent: C.float,
  plate: C.paper,
  back: paintBack,
};

// ---------------------------------------------------------------- things in the water

export function drawFloat(g: G, x: number, y: number, r: number): void {
  g.lineWidth = Math.max(1.2, r * 0.16);
  g.strokeStyle = C.ink;
  g.lineCap = 'round';
  g.beginPath();
  g.moveTo(x, y - r);
  g.lineTo(x, y - r * 1.9);
  g.stroke();
  g.beginPath();
  g.arc(x, y, r, 0, Math.PI * 2);
  g.fillStyle = '#fff';
  g.fill();
  g.beginPath();
  g.arc(x, y, r, Math.PI, 0);
  g.fillStyle = C.float;
  g.fill();
  g.beginPath();
  g.arc(x, y, r, 0, Math.PI * 2);
  g.moveTo(x - r, y);
  g.lineTo(x + r, y);
  g.stroke();
}

/** Rings on the water; t 0..1. */
export function drawRings(g: G, x: number, y: number, size: number, t: number): void {
  if (t <= 0 || t >= 1) return;
  g.save();
  g.globalAlpha = 1 - t;
  g.strokeStyle = '#fff';
  g.lineWidth = 2.5;
  for (const k of [0.4, 0.7, 1]) {
    g.beginPath();
    g.ellipse(x, y, size * k * (0.3 + t), size * k * 0.36 * (0.3 + t), 0, 0, Math.PI * 2);
    g.stroke();
  }
  g.restore();
}

/** Drops flying up; t 0..1. */
export function drawSplash(g: G, x: number, y: number, size: number, t: number): void {
  if (t <= 0 || t >= 1) return;
  g.fillStyle = '#fff';
  for (let i = 0; i < 7; i++) {
    const a = (i - 3) * 0.33;
    g.beginPath();
    g.arc(x + Math.sin(a) * size * 1.6 * t, y - Math.cos(a) * size * (3.2 * t - 3.2 * t * t), Math.max(0.5, size * 0.13 * (1 - t * 0.6)), 0, Math.PI * 2);
    g.fill();
  }
  drawRings(g, x, y, size * 1.2, t);
}

/** A fish far down, only its shape. */
export function drawShadow(g: G, x: number, y: number, w: number, flip: boolean): void {
  g.save();
  g.translate(x, y);
  g.scale(((flip ? -1 : 1) * w) / 96, w / 96);
  g.fillStyle = 'rgba(29,59,74,.2)';
  g.fill(path(BODY));
  g.restore();
}

// ---------------------------------------------------------------- the pond

const wavy = (g: G, x0: number, x1: number, y: number, amp: number) => {
  const n = Math.max(2, Math.round((x1 - x0) / 74));
  const s = (x1 - x0) / n;
  for (let i = 0; i < n; i++) g.quadraticCurveTo(x0 + s * (i + 0.5), y + (i % 2 ? -amp : amp), x0 + s * (i + 1), y);
};

function lily(g: G, x: number, y: number, r: number, flower: boolean): void {
  g.fillStyle = '#5fa85a';
  g.strokeStyle = C.reed;
  g.lineWidth = 1.5;
  g.beginPath();
  g.moveTo(x, y);
  g.ellipse(x, y, r, r * 0.45, 0, 0.5, Math.PI * 2 + 0.05);
  g.closePath();
  g.fill();
  g.stroke();
  if (!flower) return;
  g.fillStyle = '#f9d3dd';
  for (const a of [-0.7, 0, 0.7]) {
    g.beginPath();
    g.ellipse(x - r * 0.2 + Math.sin(a) * r * 0.24, y - r * 0.25, r * 0.12, r * 0.3, a, 0, Math.PI * 2);
    g.fill();
  }
}

function reeds(g: G, x: number, y: number, k: number, side: 1 | -1): void {
  g.strokeStyle = C.reed;
  g.lineCap = 'round';
  g.lineWidth = 4 * k;
  for (const [dx, len, lean] of [[0, 62, 5], [9, 84, 9], [19, 52, 14]] as const) {
    g.beginPath();
    g.moveTo(x + side * dx * k, y);
    g.quadraticCurveTo(x + side * dx * k, y - len * 0.6 * k, x + side * (dx + lean) * k, y - len * k);
    g.stroke();
  }
  g.fillStyle = '#8a5a35';
  g.beginPath();
  g.ellipse(x + side * 18 * k, y - 84 * k, 4.5 * k, 12 * k, side * 0.2, 0, Math.PI * 2);
  g.fill();
}

export function paintPond(g: G, w: number, h: number, L: Layout): void {
  const p = L.pond;
  g.fillStyle = C.sand;
  g.fillRect(0, 0, w, h);
  // freckles in the sand
  g.fillStyle = C.shore;
  for (let i = 0; i < 60; i++) {
    g.beginPath();
    g.arc((i * 137.5) % w, INFO_H + ((i * 61.7) % h), 1.4, 0, Math.PI * 2);
    g.fill();
  }
  // water, with a wet edge
  for (const [color, d] of [[C.shore, -5], [C.shallows, 0]] as const) {
    g.fillStyle = color;
    g.beginPath();
    if (L.compact) {
      const x = p.x - 5 + d;
      const bottom = L.hand.y - 5 + d;
      g.moveTo(w, 0);
      g.lineTo(x + 14, 0);
      g.quadraticCurveTo(x - 4, bottom * 0.3, x + 3, bottom * 0.6);
      g.quadraticCurveTo(x, bottom, x - 24, bottom);
      g.lineTo(0, bottom);
      g.lineTo(0, h);
      g.lineTo(w, h);
    } else {
      const y = p.y - 3 + d;
      g.moveTo(0, y);
      wavy(g, 0, w, y, 5);
      g.lineTo(w, h);
      g.lineTo(0, h);
    }
    g.fill();
  }
  // light on the water
  g.strokeStyle = 'rgba(255,255,255,.55)';
  g.lineWidth = 2;
  g.lineCap = 'round';
  const a = L.water;
  for (let i = 0; i < 7; i++) {
    const x = a.x + a.w * (0.06 + ((i * 0.37) % 0.86));
    const y = a.y + a.h * (0.12 + ((i * 0.29) % 0.8));
    g.beginPath();
    g.moveTo(x, y);
    g.quadraticCurveTo(x + 7, y - 4, x + 14, y);
    g.quadraticCurveTo(x + 21, y + 4, x + 28, y);
    g.stroke();
  }
  const deep = L.compact ? L.hand.y - 2 : L.plates[L.me]!.y + L.plates[L.me]!.h * 0.5;
  const k = Math.min(1.3, Math.max(0.6, a.h / 90));
  lily(g, a.x + a.w - 22 * k, a.y + a.h - 12 * k, 17 * k, true);
  lily(g, a.x + 20 * k, a.y + a.h - 9 * k, 14 * k, false);
  g.fillStyle = C.deep;
  g.beginPath();
  g.moveTo(0, deep);
  wavy(g, 0, w, deep, 7);
  g.lineTo(w, h);
  g.lineTo(0, h);
  g.fill();
  if (w >= 700) {
    reeds(g, 10, h, 1.8, 1);
    reeds(g, w - 10, h, 1.8, -1);
  }
}

// ---------------------------------------------------------------- players

/** Little heads, one animal per seat. */
export function drawAnimal(g: G, seat: number, x: number, y: number, r: number, ring: string): void {
  g.save();
  g.translate(x, y);
  g.scale(r, r);
  g.fillStyle = ring;
  g.strokeStyle = C.ink;
  g.lineWidth = 0.1;
  g.beginPath();
  g.arc(0, 0, 1, 0, Math.PI * 2);
  g.fill();
  g.stroke();
  const oval = (cx: number, cy: number, rx: number, ry: number, fill: string, turn = 0) => {
    g.fillStyle = fill;
    g.beginPath();
    g.ellipse(cx, cy, rx, ry, turn, 0, Math.PI * 2);
    g.fill();
  };
  const tri = (fill: string, ...p: number[]) => {
    g.fillStyle = fill;
    g.beginPath();
    g.moveTo(p[0]!, p[1]!);
    g.lineTo(p[2]!, p[3]!);
    g.lineTo(p[4]!, p[5]!);
    g.fill();
  };
  const eyes = (ex: number, ey: number, e = 0.09) => {
    oval(-ex, ey, e, e * 1.2, C.ink);
    oval(ex, ey, e, e * 1.2, C.ink);
  };
  const smile = (cy: number, s = 0.2) => {
    g.lineWidth = 0.08;
    g.beginPath();
    g.arc(0, cy, s, 0.3, Math.PI - 0.3);
    g.stroke();
  };
  switch (seat % 6) {
    case 0: // frog
      oval(-0.36, -0.36, 0.27, 0.27, '#4c9a4a');
      oval(0.36, -0.36, 0.27, 0.27, '#4c9a4a');
      oval(0, 0.12, 0.7, 0.54, '#4c9a4a');
      oval(-0.36, -0.38, 0.17, 0.17, '#fff');
      oval(0.36, -0.38, 0.17, 0.17, '#fff');
      eyes(0.36, -0.36, 0.08);
      smile(0.02, 0.42);
      break;
    case 1: // duck
      oval(0, -0.02, 0.6, 0.64, '#ffe066');
      eyes(0.26, -0.16);
      oval(0, 0.22, 0.34, 0.17, '#e8762c');
      break;
    case 2: // fox
      tri('#c9541f', -0.62, -0.72, -0.08, -0.4, -0.6, 0.05);
      tri('#c9541f', 0.62, -0.72, 0.08, -0.4, 0.6, 0.05);
      oval(0, 0.04, 0.6, 0.52, '#c9541f');
      oval(-0.26, 0.24, 0.27, 0.24, '#fff');
      oval(0.26, 0.24, 0.27, 0.24, '#fff');
      eyes(0.25, -0.06);
      oval(0, 0.26, 0.12, 0.09, C.ink);
      break;
    case 3: // bear
      oval(-0.44, -0.44, 0.22, 0.22, '#8a5a35');
      oval(0.44, -0.44, 0.22, 0.22, '#8a5a35');
      oval(0, 0.05, 0.62, 0.58, '#8a5a35');
      oval(0, 0.25, 0.29, 0.23, '#ecd0a6');
      eyes(0.25, -0.07);
      oval(0, 0.17, 0.11, 0.08, C.ink);
      smile(0.2, 0.13);
      break;
    case 4: // rabbit
      oval(-0.22, -0.5, 0.14, 0.42, '#fff', -0.15);
      oval(0.22, -0.5, 0.14, 0.42, '#fff', 0.15);
      oval(-0.22, -0.48, 0.06, 0.28, '#f3a6c0', -0.15);
      oval(0.22, -0.48, 0.06, 0.28, '#f3a6c0', 0.15);
      oval(0, 0.2, 0.52, 0.47, '#fff');
      eyes(0.2, 0.12);
      oval(0, 0.28, 0.08, 0.06, '#d8568a');
      smile(0.3, 0.13);
      break;
    default: // penguin
      oval(0, 0, 0.64, 0.7, '#2b3f4c');
      oval(-0.2, 0.08, 0.28, 0.4, '#fff');
      oval(0.2, 0.08, 0.28, 0.4, '#fff');
      eyes(0.19, -0.04);
      tri('#f0a020', -0.15, 0.12, 0.15, 0.12, 0, 0.36);
  }
  g.restore();
}

export interface PlateLook {
  seat: number;
  name: string;
  cards: number;
  books: readonly string[];
  color: string;
  mine: boolean;
  turn: boolean;
  /** Being asked right now, or chosen to be asked. */
  asked: boolean;
  /** May be tapped to ask. */
  choice: boolean;
  compact: boolean;
}

/** Bubble outline behind a plate: thick for whose turn it is, striped for who is asked. */
export function drawPlate(g: G, r: Rect, p: PlateLook): void {
  const rad = Math.min(16, r.h * 0.34);
  if (p.asked || p.turn) {
    roundRect(g, r.x - 3, r.y - 3, r.w + 6, r.h + 6, rad + 3);
    g.fillStyle = p.asked ? C.float : '#f7c948';
    g.fill();
  }
  roundRect(g, r.x, r.y, r.w, r.h, rad);
  g.fillStyle = p.cards ? C.paper : '#e4e0d3';
  g.fill();
  g.strokeStyle = C.ink;
  g.lineWidth = p.asked || p.turn ? 2 : 1.4;
  g.stroke();
  if (p.choice && !p.asked) {
    g.save();
    g.setLineDash([6, 4]);
    g.strokeStyle = C.float;
    g.lineWidth = 3;
    g.stroke();
    g.restore();
  }
  const wideMine = p.mine && !p.compact;
  const ar = Math.min(r.h * 0.4, r.w * 0.17);
  const ax = r.x + ar + 5;
  drawAnimal(g, p.seat, ax, r.y + r.h / 2, ar, p.color);
  const x = ax + ar + 5;
  if (wideMine) {
    const end = r.x + Math.min(r.w * 0.36, r.h * 4.6);
    const size = Math.min(16, Math.max(12.5, r.h * 0.42));
    label(g, clip(g, p.name, size, end - x - 4), x, r.y + r.h / 2, size, { align: 'left', max: end - x - 4 });
    if (!p.books.length) label(g, 'No fish on the string yet', end + 6, r.y + r.h / 2, Math.min(14.5, size), { align: 'left', color: C.dim, max: r.x + r.w - end - 14 });
    else drawString(g, { x: end, y: r.y, w: r.w - (end - r.x) - 6, h: r.h }, p.books);
    return;
  }
  const room = r.x + r.w - x - 5;
  const size = Math.min(17, Math.max(12, r.h * 0.31));
  label(g, clip(g, p.name, size, room), x, r.y + r.h * 0.29, size, { align: 'left', max: room });
  const small = Math.min(15, Math.max(11.5, r.h * 0.27));
  const y = r.y + r.h * 0.7;
  const nw = p.books.length > 9 ? small * 1.3 : small * 0.75;
  // A small card back and how many of them.
  const cw = small * 0.82;
  roundRect(g, x + 1, y - cw * 0.68, cw, cw * 1.36, cw * 0.18);
  g.fillStyle = C.deep;
  g.fill();
  g.strokeStyle = C.ink;
  g.lineWidth = 1.3;
  g.stroke();
  const count = String(p.cards);
  const need = measure(g, count, small * 1.08);
  const fw = Math.max(14, Math.min(small * 1.9, room - cw - 6 - need - nw - 7));
  const left = room - (p.books.length ? fw + nw + 6 : 0) - cw - 6;
  const words = p.cards === 1 ? '1 card' : `${p.cards} cards`;
  label(g, measure(g, words, small * 1.08) <= left ? words : count, x + cw + 6, y, small * 1.08, { align: 'left', max: left });
  if (p.books.length) {
    drawFish(g, p.books[p.books.length - 1]!, r.x + r.w - 7 - nw - fw / 2, y, fw, { number: false });
    label(g, String(p.books.length), r.x + r.w - 6, y, small * 1.1, { align: 'right', title: true });
  }
}

/** Caught fish hanging on a line. */
function drawString(g: G, r: Rect, books: readonly string[]): void {
  const y = r.y + r.h * 0.2;
  g.strokeStyle = C.ink;
  g.lineWidth = 1.4;
  g.beginPath();
  g.moveTo(r.x, y - 2);
  g.quadraticCurveTo(r.x + r.w / 2, y + 5, r.x + r.w, y - 2);
  g.stroke();
  const fw = Math.min(r.h * 1.2, (r.w / books.length) * 1.12);
  const step = Math.min(fw * 1.05, r.w / books.length);
  books.forEach((b, i) => drawFish(g, b, r.x + step * (i + 0.5), r.y + r.h * 0.58, fw));
}

// ---------------------------------------------------------------- speech bubbles

export interface Bubble {
  /** Small first line (a name, which may be cut short, and the rest) and the big second one. */
  name: string;
  small: string;
  big: string;
  tone: 'ask' | 'yes' | 'no';
  /** The speaker: the tail points there. */
  at: { x: number; y: number };
  /** 0..1 while it pops up. */
  t: number;
}

export function drawBubble(g: G, r: Rect, b: Bubble): void {
  if (b.t <= 0) return;
  const cx = r.x + r.w / 2;
  const cy = r.y + r.h / 2;
  const k = b.t >= 1 ? 1 : 0.6 + 0.4 * b.t + Math.sin(b.t * Math.PI) * 0.08;
  g.save();
  g.translate(cx, cy);
  g.scale(k, k);
  g.translate(-cx, -cy);
  g.globalAlpha = Math.min(1, b.t * 2);
  const up = b.at.y < cy;
  const tx = Math.max(r.x + r.h * 0.6, Math.min(r.x + r.w - r.h * 0.6, b.at.x));
  const ty = up ? r.y : r.y + r.h;
  const s = up ? -1 : 1;
  const lean = Math.max(-9, Math.min(9, (b.at.x - tx) * 0.2));
  const tail = () => {
    g.beginPath();
    g.moveTo(tx - 8, ty - s * 2);
    g.lineTo(tx + lean, ty + s * 9);
    g.lineTo(tx + 8, ty - s * 2);
  };
  g.fillStyle = b.tone === 'no' ? '#ffe3cf' : b.tone === 'yes' ? '#e6f5cf' : '#fff';
  g.strokeStyle = C.ink;
  g.lineWidth = 2;
  roundRect(g, r.x, r.y, r.w, r.h, r.h * 0.42);
  g.fill();
  g.stroke();
  tail();
  g.fill();
  g.stroke();
  const room = r.w - r.h * 0.5;
  const s1 = Math.max(11.5, r.h * 0.28);
  // Little room: "Kim, got" instead of "Kim, have you got".
  const small = b.name && b.small === ', have you got' && measure(g, b.name + b.small, s1) > room * 1.1 ? ', got' : b.small;
  const s2 = Math.min(r.h * 0.48, r.w * 0.19);
  const line = b.name + small;
  label(g, measure(g, line, s1) <= room * 1.1 ? line : clip(g, b.name, s1, room - measure(g, small, s1)) + small, cx, r.y + r.h * 0.27, s1, { color: C.dim, max: room });
  label(g, b.big, cx, r.y + r.h * 0.64, s2, { title: true, max: room, color: b.tone === 'no' ? '#a8362c' : C.ink });
  g.restore();
}

/** A few words on a strip of sand-coloured paper. */
export function drawNote(g: G, text: string, cx: number, cy: number, size: number, max: number): void {
  const tw = Math.min(max - size * 1.6, measure(g, text, size));
  roundRect(g, cx - tw / 2 - size * 0.8, cy - size * 0.95, tw + size * 1.6, size * 1.9, size * 0.95);
  g.fillStyle = C.sand;
  g.fill();
  g.strokeStyle = C.ink;
  g.lineWidth = 1.5;
  g.stroke();
  label(g, text, cx, cy, size, { max: tw });
}

/** Four little dots under a rank: how many of the four I hold. */
export function drawPips(g: G, x: number, y: number, w: number, have: number): void {
  const r = Math.max(2, w * 0.065);
  const step = r * 3;
  g.lineWidth = 1.3;
  g.strokeStyle = C.paper;
  for (let i = 0; i < 4; i++) {
    g.beginPath();
    g.arc(x + (i - 1.5) * step, y, r, 0, Math.PI * 2);
    g.fillStyle = i < have ? '#f7c948' : 'rgba(29,59,74,.35)';
    g.fill();
    g.stroke();
  }
}
