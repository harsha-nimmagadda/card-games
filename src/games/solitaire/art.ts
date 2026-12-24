/** Window Seat artwork: linen cloth, soft paper cards with large corners, moss-green backs. Everything is drawn here. */
import type { Card, Suit } from '../../cards/deck';
import { drawSuit, paintBlank, roundRect, type TableSkin } from '../../cards/render';
import type { Layout, Rect } from './layout';

export const C = {
  linen: '#d9cdb4',
  linenHi: '#e8dfc9',
  thread: '#c3b494',
  moss: '#6b7f5e',
  mossDeep: '#475740',
  rain: '#7d98a0',
  brick: '#a8492f',
  ink: '#33302a',
  paper: '#fbf6ea',
  wood: '#8a6a48',
  woodDeep: '#5f4730',
  lamp: '#ffd27a',
  dim: '#5e5747',
};
export const TITLE = "'Averia Serif Libre', Georgia, serif";
export const HUD = "'Bitter', Georgia, serif";

/** Red and dark must be told apart at a glance; within a colour the two suits still differ a little. */
export const SUIT_INK: Record<Suit, string> = { S: '#33302a', C: '#3a4a33', H: '#a8372a', D: '#b4541b' };

// ---------------------------------------------------------------- cards

/** King: a teapot with a crown for a lid. Queen: a steaming cup. Jack: an open book. `s` = size, centred. */
function court(g: CanvasRenderingContext2D, rank: string, suit: Suit, s: number): void {
  const ink = SUIT_INK[suit];
  g.lineWidth = s * 0.045;
  g.lineJoin = 'round';
  g.lineCap = 'round';
  g.strokeStyle = ink;
  g.fillStyle = suit === 'H' || suit === 'D' ? '#f3d9c4' : '#d9ddc9';
  if (rank === 'K') {
    g.beginPath(); // handle and spout
    g.ellipse(0.4 * s, 0.12 * s, 0.16 * s, 0.17 * s, 0, -1.4, 1.5);
    g.moveTo(-0.32 * s, 0.24 * s);
    g.quadraticCurveTo(-0.5 * s, 0.16 * s, -0.54 * s, -0.12 * s);
    g.lineTo(-0.42 * s, -0.1 * s);
    g.quadraticCurveTo(-0.4 * s, 0.04 * s, -0.3 * s, 0.06 * s);
    g.stroke();
    g.beginPath();
    g.ellipse(0, 0.14 * s, 0.38 * s, 0.3 * s, 0, 0, Math.PI * 2);
    g.fill();
    g.stroke();
    g.beginPath(); // crown lid
    g.moveTo(-0.22 * s, -0.16 * s);
    for (const [x, y] of [[-0.26, -0.44], [-0.12, -0.3], [0, -0.52], [0.12, -0.3], [0.26, -0.44], [0.22, -0.16]] as const) g.lineTo(x * s, y * s);
    g.closePath();
    g.fillStyle = '#e2b352';
    g.fill();
    g.stroke();
  } else if (rank === 'Q') {
    g.beginPath(); // steam
    for (const x of [-0.14, 0.1]) {
      g.moveTo(x * s, -0.18 * s);
      g.bezierCurveTo((x - 0.12) * s, -0.3 * s, (x + 0.12) * s, -0.38 * s, x * s, -0.52 * s);
    }
    g.stroke();
    g.beginPath();
    g.ellipse(0.36 * s, 0.08 * s, 0.13 * s, 0.13 * s, 0, -1.6, 1.8);
    g.stroke();
    g.beginPath();
    g.moveTo(-0.36 * s, -0.1 * s);
    g.lineTo(0.36 * s, -0.1 * s);
    g.quadraticCurveTo(0.34 * s, 0.36 * s, 0, 0.36 * s);
    g.quadraticCurveTo(-0.34 * s, 0.36 * s, -0.36 * s, -0.1 * s);
    g.closePath();
    g.fill();
    g.stroke();
    g.beginPath();
    g.moveTo(-0.42 * s, 0.44 * s);
    g.lineTo(0.42 * s, 0.44 * s);
    g.stroke();
  } else {
    for (const d of [-1, 1]) {
      g.beginPath();
      g.moveTo(0, -0.24 * s);
      g.quadraticCurveTo(d * 0.24 * s, -0.4 * s, d * 0.5 * s, -0.28 * s);
      g.lineTo(d * 0.5 * s, 0.32 * s);
      g.quadraticCurveTo(d * 0.24 * s, 0.2 * s, 0, 0.36 * s);
      g.closePath();
      g.fill();
      g.stroke();
    }
    g.beginPath(); // lines on the left page
    for (const y of [-0.12, 0, 0.12]) {
      g.moveTo(-0.38 * s, (y - 0.02) * s);
      g.lineTo(-0.14 * s, y * s);
    }
    g.lineWidth = s * 0.03;
    g.stroke();
  }
  drawSuit(g, suit, rank === 'J' ? 0.26 * s : 0, (rank === 'J' ? 0.02 : 0.13) * s, (rank === 'J' ? 0.27 : 0.3) * s, ink);
}

/** Rank and suit fill the top strip, which is all that shows of a covered card. */
export function paintFace(g: CanvasRenderingContext2D, card: Card, w: number, h: number): void {
  const suit = card[1] as Suit;
  const rank = card[0]!;
  const ink = SUIT_INK[suit];
  paintBlank(g, w, h);
  // paper grain
  g.save();
  roundRect(g, 1, 1, w - 2, h - 2, w * 0.09);
  g.clip();
  g.fillStyle = 'rgba(138,106,72,.05)';
  for (let i = 0; i < 26; i++) g.fillRect(((i * 37) % 100) * 0.01 * w, ((i * 61) % 100) * 0.01 * h, w * 0.09, Math.max(0.6, w * 0.008));
  g.restore();
  g.fillStyle = ink;
  g.textBaseline = 'alphabetic';
  g.textAlign = 'left';
  const text = rank === 'T' ? '10' : rank;
  g.font = `700 ${w * (text === '10' ? 0.43 : 0.48)}px ${TITLE}`;
  g.fillText(text, w * 0.07, w * 0.385, w * 0.5);
  drawSuit(g, suit, w * 0.78, w * 0.225, w * 0.3, ink);
  g.save();
  g.translate(w / 2, h * 0.66);
  if ('JQK'.includes(rank)) court(g, rank, suit, w * 0.66);
  else drawSuit(g, suit, 0, 0, w * (rank === 'A' ? 0.68 : 0.54), ink);
  g.restore();
}

/** Moss cloth with a woven border and a small sprig. */
function paintBack(g: CanvasRenderingContext2D, w: number, h: number): void {
  paintBlank(g, w, h, C.linenHi);
  const m = w * 0.05;
  roundRect(g, m, m, w - 2 * m, h - 2 * m, w * 0.07);
  g.fillStyle = C.moss;
  g.fill();
  g.save();
  g.clip();
  g.strokeStyle = 'rgba(51,48,42,.16)';
  g.lineWidth = Math.max(0.5, w * 0.012);
  g.beginPath();
  for (let i = 0; i < h; i += w * 0.05) {
    g.moveTo(0, i);
    g.lineTo(w, i);
    if (i < w) {
      g.moveTo(i, 0);
      g.lineTo(i, h);
    }
  }
  g.stroke();
  g.restore();
  g.strokeStyle = C.linenHi;
  g.lineWidth = Math.max(0.8, w * 0.02);
  roundRect(g, m * 2.4, m * 2.4, w - 4.8 * m, h - 4.8 * m, w * 0.04);
  g.stroke();
  g.translate(w / 2, h / 2);
  g.lineCap = 'round';
  g.beginPath();
  g.moveTo(0, w * 0.3);
  g.lineTo(0, -w * 0.18);
  g.stroke();
  g.fillStyle = C.linenHi;
  for (const [x, y, a] of [[0, -0.18, -Math.PI / 2], [0, -0.02, -0.5], [0, -0.02, Math.PI + 0.5], [0, 0.14, -0.5], [0, 0.14, Math.PI + 0.5]] as const) {
    g.save();
    g.translate(x * w, y * w);
    g.rotate(a);
    g.beginPath();
    g.moveTo(0, 0);
    g.quadraticCurveTo(w * 0.1, -w * 0.09, w * 0.21, 0);
    g.quadraticCurveTo(w * 0.1, w * 0.09, 0, 0);
    g.fill();
    g.restore();
  }
}

export const SKIN: TableSkin = {
  id: 'window-seat',
  face: C.paper,
  edge: 'rgba(95,71,48,.55)',
  radius: 0.09,
  suits: SUIT_INK,
  rankFont: TITLE,
  font: HUD,
  text: C.ink,
  accent: C.brick,
  plate: C.paper,
  back: paintBack,
};

/** Blurred once into a small bitmap, then only stretched: the shadow under lifted cards. */
let soft: HTMLCanvasElement | null = null;
export function drawLift(g: CanvasRenderingContext2D, x: number, y: number, w: number, h: number): void {
  if (!soft) {
    soft = document.createElement('canvas');
    soft.width = 96;
    soft.height = 128;
    const s = soft.getContext('2d')!;
    s.shadowColor = 'rgba(51,40,24,.75)';
    s.shadowBlur = 14;
    s.shadowOffsetX = 200;
    s.fillRect(-184, 16, 64, 96);
  }
  g.drawImage(soft, x - w * 0.75, y - h / 2 - w * 0.12, w * 1.5, h + w * 0.55);
}

// ---------------------------------------------------------------- the seat

const mix = (a: string, b: string, t: number): string => {
  const n = (s: string, i: number) => parseInt(s.slice(1 + i * 2, 3 + i * 2), 16);
  return `#${[0, 1, 2].map((i) => Math.round(n(a, i) + (n(b, i) - n(a, i)) * t).toString(16).padStart(2, '0')).join('')}`;
};

/** Linen in the light of the hour (`p` 0..1), pile places, sill. Leaves a hole where the window is. */
export function paintSeat(g: CanvasRenderingContext2D, w: number, h: number, L: Layout, p: number): void {
  const warm = Math.max(0, Math.min(1, (p - 0.35) / 0.4));
  const late = Math.max(0, (p - 0.75) / 0.25);
  g.fillStyle = mix(mix('#d8d0bd', '#e2d2ad', warm), '#cdbd9f', late);
  g.fillRect(0, 0, w, h);
  g.lineWidth = 0.7;
  for (const [alpha, off, up] of [[0.55, 0, false], [0.35, 1.5, true]] as const) {
    g.globalAlpha = alpha;
    g.strokeStyle = C.thread;
    g.beginPath();
    for (let i = off; i < (up ? w : h); i += 5) {
      g.moveTo(up ? i : 0, up ? 0 : i);
      g.lineTo(up ? i : w, up ? h : i);
    }
    g.stroke();
  }
  g.globalAlpha = 1;
  // The panes throw their light across the cloth.
  g.save();
  g.fillStyle = mix('#ffffff', '#ffd89a', Math.max(warm, late));
  g.globalAlpha = 0.13;
  const s = Math.max(w, h) * 0.2;
  const fromLeft = L.window.x < w / 2 || L.shape === 'tall';
  g.translate(fromLeft ? w * 0.2 : w * 0.8, L.shape === 'tall' ? L.info.y + L.info.h : 0);
  g.transform(1, 0, fromLeft ? 0.45 : -0.45, 1, 0, 0);
  for (const [i, j] of [[0, 0], [1, 0], [0, 1], [1, 1]] as const) g.fillRect((i - (fromLeft ? 0 : 2)) * s * 1.1, j * s * 1.25 + s * 0.15, s, s * 1.15);
  g.restore();

  const place = (x: number, y: number) => {
    roundRect(g, x - L.cw / 2 + 1, y - L.ch / 2 + 1, L.cw - 2, L.ch - 2, L.cw * 0.09);
    g.fillStyle = 'rgba(95,71,48,.13)';
    g.fill();
    g.setLineDash([4, 4]);
    g.lineWidth = 1.4;
    g.strokeStyle = 'rgba(95,71,48,.6)';
    g.stroke();
    g.setLineDash([]);
  };
  for (const c of [L.stock, ...L.home, ...L.cols]) place(c.x, c.y);
  if (L.wasteStep.x === 0) place(L.waste.x, L.waste.y);
  else {
    const x = L.waste.x - L.cw / 2 + 1;
    roundRect(g, x, L.waste.y - L.ch / 2 + 1, L.cw + 2 * L.wasteStep.x - 2, L.ch - 2, L.cw * 0.09);
    g.fillStyle = 'rgba(95,71,48,.09)';
    g.fill();
  }

  const win = L.window;
  const sill = L.info;
  const frame = L.shape === 'tall' ? 0 : 5;
  g.fillStyle = C.wood;
  if (frame) roundRect(g, win.x - frame, win.y - frame, win.w + 2 * frame, win.h + sill.h + frame, 4);
  else {
    g.beginPath();
    g.rect(sill.x, sill.y, sill.w, sill.h);
  }
  g.fill();
  g.fillStyle = 'rgba(255,240,210,.22)';
  g.fillRect(sill.x - frame, sill.y, sill.w + 2 * frame, 2);
  g.fillStyle = 'rgba(51,40,24,.3)';
  g.fillRect(sill.x - frame, sill.y + sill.h - 2, sill.w + 2 * frame, 2);
  g.clearRect(win.x, win.y, win.w, win.h);
}

export function label(g: CanvasRenderingContext2D, text: string, x: number, y: number, size: number, o: { color?: string; align?: CanvasTextAlign; max?: number; title?: boolean } = {}): void {
  g.font = `700 ${size}px ${o.title ? TITLE : HUD}`;
  g.textAlign = o.align ?? 'center';
  g.textBaseline = 'middle';
  g.fillStyle = o.color ?? C.ink;
  g.fillText(text, x, y, o.max);
}
export const measure = (g: CanvasRenderingContext2D, text: string, size: number): number => {
  g.font = `700 ${size}px ${HUD}`;
  return g.measureText(text).width;
};

/** The mark of the deal: a tick, a question mark, or a die for a deal nobody looked at. */
export function drawMark(g: CanvasRenderingContext2D, kind: 'proven' | 'unproven' | 'random', x: number, y: number, r: number): void {
  g.beginPath();
  g.arc(x, y, r, 0, Math.PI * 2);
  g.fillStyle = kind === 'proven' ? '#dfe8cf' : C.linenHi;
  g.fill();
  g.lineCap = 'round';
  g.lineJoin = 'round';
  if (kind === 'proven') {
    g.beginPath();
    g.moveTo(x - r * 0.45, y + r * 0.05);
    g.lineTo(x - r * 0.1, y + r * 0.42);
    g.lineTo(x + r * 0.5, y - r * 0.4);
    g.lineWidth = r * 0.3;
    g.strokeStyle = C.mossDeep;
    g.stroke();
  } else if (kind === 'unproven') label(g, '?', x, y + 0.5, r * 1.5, { color: C.brick });
  else {
    g.fillStyle = C.ink;
    for (const [dx, dy] of [[-0.38, -0.38], [0.38, 0.38], [0, 0], [0.38, -0.38], [-0.38, 0.38]] as const) {
      g.beginPath();
      g.arc(x + dx * r, y + dy * r, r * 0.14, 0, Math.PI * 2);
      g.fill();
    }
  }
}

/** Outline around a place. `strong`: the card would land here now. */
export function outline(g: CanvasRenderingContext2D, r: Rect, color: string, strong = true): void {
  roundRect(g, r.x - 2, r.y - 2, r.w + 4, r.h + 4, r.w * 0.1);
  g.lineWidth = strong ? 4 : 2.5;
  g.setLineDash(strong ? [] : [5, 5]);
  g.strokeStyle = color;
  g.stroke();
  g.setLineDash([]);
}

/** A stitched arrow from the card to where it could go. */
export function drawPath(g: CanvasRenderingContext2D, a: { x: number; y: number }, b: { x: number; y: number }): void {
  const cx = (a.x + b.x) / 2 + (b.y - a.y) * 0.16;
  const cy = (a.y + b.y) / 2 - (b.x - a.x) * 0.16;
  const dir = Math.atan2(b.y - cy, b.x - cx);
  g.lineCap = 'round';
  for (const [color, width] of [[C.paper, 8], [C.brick, 4]] as const) {
    g.beginPath();
    g.moveTo(a.x, a.y);
    g.quadraticCurveTo(cx, cy, b.x, b.y);
    g.lineWidth = width;
    g.strokeStyle = color;
    g.stroke();
    g.beginPath();
    g.moveTo(b.x + Math.cos(dir + 2.6) * 13, b.y + Math.sin(dir + 2.6) * 13);
    g.lineTo(b.x, b.y);
    g.lineTo(b.x + Math.cos(dir - 2.6) * 13, b.y + Math.sin(dir - 2.6) * 13);
    g.stroke();
  }
  g.lineCap = 'butt';
}
