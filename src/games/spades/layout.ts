/** Where everything lies on the record sleeve. Pure maths: no canvas, so it can be tested at any size. */
import { CARD_RATIO } from '../../cards/render';
import type { Seat } from '../types';

export interface Rect {
  x: number;
  y: number;
  w: number;
  h: number;
}

export interface Layout {
  u: number;
  compact: boolean;
  info: Rect;
  /** The two big scoreboards: ours and theirs. */
  us: Rect;
  them: Rect;
  /** Name plates by seat. */
  plates: Rect[];
  /** Middle of the trick, card width and how far the four cards lie from the middle. */
  trick: { x: number; y: number; w: number; dx: number; dy: number };
  trickBox: Rect;
  hint: Rect;
  /** My cards, with room above for a raised one. */
  hand: Rect;
  handW: number;
  lift: number;
  fits: boolean;
}

export const INFO_H = 24;
const BOARD = 58;
const PLATE = 28;
/** Beside the trick: narrow, so the tricks get a line of their own. */
const SIDE = 48;
const TRICK_W = 52;
const HAND_W = 60;
const LIFT = 12;
const HINT = 21;

export function computeLayout(w: number, h: number, me: Seat): Layout {
  let last!: Layout;
  for (let u = 1.6; u >= 0.56; u -= 0.02) {
    last = attempt(w, h, me, u);
    if (last.fits) return last;
  }
  return last;
}

function attempt(w: number, h: number, me: Seat, u: number): Layout {
  const compact = h < 400 && w > h * 1.2;
  const m = 6;
  const cx = w / 2;
  const tw = TRICK_W * u;
  const th = tw * CARD_RATIO;
  const dx = tw * 1.05;
  const dy = th * 0.54;
  const box: Rect = { x: cx - dx - tw / 2, y: 0, w: dx * 2 + tw, h: dy * 2 + th };
  const plateH = PLATE * u;
  const boardH = BOARD * u;
  const handW = HAND_W * u;
  const lift = LIFT * u;
  const handH = lift + handW * CARD_RATIO;
  const rows = compact ? [Math.max(box.h, boardH + SIDE * u + plateH + 8), handH] : [boardH, plateH, box.h, HINT * u, plateH, handH];
  const top = INFO_H + 5;
  const free = h - top - m - rows.reduce((a, b) => a + b, 0);
  const minGap = 4;
  const gap = Math.min(18 * u, Math.max(minGap, free / rows.length));
  let y = top + Math.max(minGap, (free - gap * (rows.length - 1)) / 2);
  const plates: Rect[] = [];
  let hint: Rect;
  let us: Rect;
  let them: Rect;
  let sideW: number;
  let ok: boolean;
  if (compact) {
    box.y = y + (rows[0]! - box.h) / 2;
    const col = Math.min(250 * u, box.x - m - 8);
    const lx = box.x - 8 - col;
    const rx = box.x + box.w + 8;
    const y2 = y + boardH + 4;
    const y3 = y2 + SIDE * u + 4;
    sideW = (col - 5) / 2;
    us = { x: lx, y, w: col, h: boardH };
    them = { x: rx, y, w: col, h: boardH };
    plates[(me + 1) % 4] = { x: lx, y: y2, w: col, h: SIDE * u };
    plates[me] = { x: lx, y: y3, w: col, h: plateH };
    plates[(me + 2) % 4] = { x: rx, y: y2, w: sideW, h: SIDE * u };
    plates[(me + 3) % 4] = { x: rx + sideW + 5, y: y2, w: sideW, h: SIDE * u };
    hint = { x: rx, y: y3, w: col, h: plateH };
    ok = col >= 140 * Math.min(1, u);
    y += rows[0]! + gap;
  } else {
    const wide = Math.min(210 * u, w - 2 * m);
    const board = Math.min(560 * u, w - 2 * m);
    us = { x: cx - board / 2, y, w: board / 2 - 3, h: boardH };
    them = { x: cx + 3, y, w: board / 2 - 3, h: boardH };
    y += boardH + gap;
    plates[(me + 2) % 4] = { x: cx - wide / 2, y, w: wide, h: plateH };
    y += plateH + gap;
    box.y = y;
    sideW = Math.min(130 * u, cx - box.w / 2 - m - 6);
    const sy = box.y + (box.h - SIDE * u) / 2;
    plates[(me + 1) % 4] = { x: box.x - 6 - sideW, y: sy, w: sideW, h: SIDE * u };
    plates[(me + 3) % 4] = { x: box.x + box.w + 6, y: sy, w: sideW, h: SIDE * u };
    y += box.h + gap;
    hint = { x: m, y, w: w - 2 * m, h: HINT * u };
    y += hint.h + gap;
    plates[me] = { x: cx - wide / 2, y, w: wide, h: plateH };
    y += plateH + gap;
    ok = board / 2 >= 150 * Math.min(1, u);
  }
  const span = Math.min(w - 2 * m, handW * 9.4);
  const hand: Rect = { x: cx - span / 2, y, w: span, h: handH };
  const fits = ok && free >= minGap * (rows.length + 1) && sideW >= 74 * Math.min(1, u) && sideW >= 58;
  return { u, compact, info: { x: 36, y: 0, w: w - 72, h: INFO_H }, us, them, plates, trick: { x: cx, y: box.y + box.h / 2, w: tw, dx, dy }, trickBox: box, hint, hand, handW, lift, fits };
}

/** Where the card of the player `k` places after me lies in the trick. */
export function trickSpot(L: Layout, k: number): { x: number; y: number } {
  const t = L.trick;
  return { x: t.x + (k === 1 ? -t.dx : k === 3 ? t.dx : 0), y: t.y + (k === 0 ? t.dy : k === 2 ? -t.dy : 0) };
}

/** The bids to choose from, `from` (0 = Nil or 1) to 13, in the place of the trick: five to a row. */
export function bidCells(L: Layout, from: number): (Rect & { n: number })[] {
  const b = L.trickBox;
  const cw = b.w / 5;
  const ch = b.h / 3;
  return Array.from({ length: 14 - from }, (_, i) => {
    const row = Math.floor(i / 5);
    const inRow = Math.min(5, 14 - from - row * 5);
    return { n: from + i, x: b.x + ((5 - inRow) * cw) / 2 + (i % 5) * cw + 1.5, y: b.y + row * ch + 1.5, w: cw - 3, h: ch - 3 };
  });
}

export const handStep = (L: Layout, n: number): number => (n > 1 ? Math.min(L.handW * 0.78, (L.hand.w - L.handW) / (n - 1)) : 0);

export interface BackLayout {
  u: number;
  head: Rect;
  us: Rect;
  them: Rect;
}

/** After a hand: the back of the sleeve, one side per team. */
export function backLayout(w: number, h: number): BackLayout {
  const m = 8;
  const top = INFO_H + 8;
  const headH = Math.min(78, Math.max(44, h * 0.17));
  const y = top + headH + 4;
  const bw = Math.min(w - 2 * m, 760);
  const ph = Math.min(h - m - y, 330);
  const oy = y + (h - m - y - ph) / 3;
  const cw = bw / 2 - 4;
  return { u: Math.max(0.8, Math.min(1.35, ph / 215, cw / 165)), head: { x: m, y: top, w: w - 2 * m, h: headH }, us: { x: (w - bw) / 2, y: oy, w: cw, h: ph }, them: { x: w / 2 + 4, y: oy, w: cw, h: ph } };
}
