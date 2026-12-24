/** Where everything lies on the album page. Pure maths: no canvas, so it can be tested at any size. */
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

export const INFO_H = 23;
const PLATE = 42;
const TRICK_W = 53;
const HAND_W = 60;
/** Beside the trick: narrow, so the score gets a line of its own. */
export const TALL = 60;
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
  const handW = HAND_W * u;
  const lift = LIFT * u;
  const handH = lift + handW * CARD_RATIO;
  const rows = compact ? [box.h, handH] : [plateH, box.h, HINT * u, plateH, handH];
  const top = INFO_H + 4;
  const free = h - top - m - rows.reduce((a, b) => a + b, 0);
  const minGap = compact ? 5 : 4;
  const gap = Math.min(20 * u, Math.max(minGap, free / rows.length));
  let y = top + Math.max(minGap, (free - gap * (rows.length - 1)) / 2);
  const side = cx - box.w / 2 - m;
  const plates: Rect[] = [];
  let hint: Rect;
  let sideW: number;
  if (compact) {
    box.y = y;
    const inner = Math.min(130 * u, (side - 12) / 2);
    sideW = inner;
    const left = box.x - 6;
    const right = box.x + box.w + 6;
    const mid = box.y + (box.h - plateH) / 2;
    plates[(me + 1) % 4] = { x: left - inner * 2 - 6, y: mid, w: inner, h: plateH };
    plates[(me + 3) % 4] = { x: right + inner + 6, y: mid, w: inner, h: plateH };
    plates[(me + 2) % 4] = { x: right, y: box.y, w: inner, h: plateH };
    plates[me] = { x: left - inner, y: box.y + box.h - plateH, w: inner, h: plateH };
    hint = { x: right, y: box.y + box.h - plateH, w: inner, h: plateH };
    y += box.h + gap;
  } else {
    const wide = Math.min(170 * u, w - 2 * m);
    plates[(me + 2) % 4] = { x: cx - wide / 2, y, w: wide, h: plateH };
    y += plateH + gap;
    box.y = y;
    sideW = Math.min(130 * u, side - 6);
    const tall = TALL * u;
    const sy = box.y + (box.h - tall) / 2;
    plates[(me + 1) % 4] = { x: box.x - 6 - sideW, y: sy, w: sideW, h: tall };
    plates[(me + 3) % 4] = { x: box.x + box.w + 6, y: sy, w: sideW, h: tall };
    y += box.h + gap;
    hint = { x: m, y, w: w - 2 * m, h: HINT * u };
    y += hint.h + gap;
    plates[me] = { x: cx - wide / 2, y, w: wide, h: plateH };
    y += plateH + gap;
  }
  const span = Math.min(w - 2 * m, handW * 9.4);
  const hand: Rect = { x: cx - span / 2, y, w: span, h: handH };
  const fits = free >= minGap * (rows.length + 1) && sideW >= 74 * Math.min(1, u) && sideW >= 58;
  return { u, compact, info: { x: 36, y: 0, w: w - 72, h: INFO_H }, plates, trick: { x: cx, y: box.y + box.h / 2, w: tw, dx, dy }, trickBox: box, hint, hand, handW, lift, fits };
}

/** Where the card of the player `k` places after me lies in the trick. */
export function trickSpot(L: Layout, k: number): { x: number; y: number } {
  const t = L.trick;
  return { x: t.x + (k === 1 ? -t.dx : k === 3 ? t.dx : 0), y: t.y + (k === 0 ? t.dy : k === 2 ? -t.dy : 0) };
}

/** The three places for the cards to pass, side by side in the middle. */
export const passSpots = (L: Layout): { x: number; y: number }[] => [-1, 0, 1].map((i) => ({ x: L.trick.x + i * L.trick.dx, y: L.trick.y }));

export const handStep = (L: Layout, n: number): number => (n > 1 ? Math.min(L.handW * 0.78, (L.hand.w - L.handW) / (n - 1)) : 0);

export interface PagesLayout {
  u: number;
  head: Rect;
  rows: Rect[];
}

/** After a hand: a heading and four album strips, two by two where there is little height. */
export function pagesLayout(w: number, h: number): PagesLayout {
  const m = 6;
  const top = INFO_H + 6;
  const headH = Math.min(66, Math.max(42, h * 0.15));
  const y0 = top + headH + 4;
  const room = h - m - y0;
  const cols = room / 4 < 50 && w > 430 ? 2 : 1;
  const per = 4 / cols;
  const rowH = Math.min(92, room / per);
  const boardW = Math.min(w - 2 * m, cols === 1 ? 560 : 860);
  const colW = boardW / cols;
  const oy = y0 + Math.max(0, (room - rowH * per) / 3);
  const rows = [0, 1, 2, 3].map((i) => ({ x: (w - boardW) / 2 + Math.floor(i / per) * colW + 2, y: oy + (i % per) * rowH + 2, w: colW - 4, h: rowH - 5 }));
  return { u: Math.max(0.78, Math.min(1.4, rowH / 60, colW / 300)), head: { x: m, y: top, w: w - 2 * m, h: headH }, rows };
}
