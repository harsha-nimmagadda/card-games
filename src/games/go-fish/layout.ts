/** Where everything lies around the pond. Pure maths: no canvas, so it can be tested at any size. */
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
  /** Name plates by seat, mine included. */
  plates: Rect[];
  me: Seat;
  /** The water, with the speech bubbles in its upper part. */
  pond: Rect;
  question: Rect;
  answer: Rect;
  /** Free water for the line, the float and the fished card. */
  water: Rect;
  hand: Rect;
  /** Rows of cards the hand may use. */
  rows: number;
  fits: boolean;
}

/** Row at the top for the memory strip and the tips button. */
export const INFO_H = 32;
const PLATE = 46;
const MINE = 38;
const TALK = 52;
const WATER = 64;
const HAND = 128;

export function computeLayout(w: number, h: number, n: number, me: Seat): Layout {
  let last!: Layout;
  for (let u = 1.6; u >= 0.6; u -= 0.02) {
    last = attempt(w, h, n, me, u);
    if (last.fits) return last;
  }
  return last;
}

function attempt(w: number, h: number, n: number, me: Seat, u: number): Layout {
  const compact = h < 400 && w > h * 1.2;
  const m = 6;
  const g = 6;
  const top = INFO_H + 4;
  const plates: Rect[] = [];
  const seats = Array.from({ length: n - 1 }, (_, i) => (me + 1 + i) % n);
  const finish = (pond: Rect, talkH: number, hand: Rect, rows: number, fits: boolean): Layout => {
    // The question on the left, the answer on the right, a little lower: like two people talking.
    const qw = Math.min(pond.w * 0.55, 250 * u);
    const aw = Math.min(pond.w * 0.38, 180 * u);
    const mid = pond.x + pond.w / 2;
    const gap = Math.min(24, (pond.w - qw - aw) / 3);
    const x = mid - (qw + aw + gap) / 2;
    const y = pond.y + 8;
    const bh = talkH - 8;
    return {
      u, compact, plates, me, pond, hand, rows,
      question: { x, y, w: qw, h: bh },
      answer: { x: x + qw + gap, y, w: aw, h: bh },
      water: { x: pond.x, y: pond.y + talkH + 6, w: pond.w, h: pond.h - talkH - 6 },
      fits: fits && qw >= 150 * Math.min(1, u) && aw >= 96 * Math.min(1, u),
    };
  };
  if (compact) {
    const handH = 92 * u;
    const free = h - top - m - handH - g;
    const cols = n > 3 ? 2 : 1;
    const lines = Math.ceil(n / cols);
    const pw = Math.min(cols === 1 ? 190 * u : 124 * u, (w * 0.46 - g) / cols);
    const ph = Math.min(PLATE * u * 1.1, (free - (lines - 1) * g) / lines);
    [...seats, me].forEach((s, i) => (plates[s] = { x: m + (i % cols) * (pw + g), y: top + Math.floor(i / cols) * (ph + g), w: pw, h: ph }));
    const x = m + cols * (pw + g) + 8;
    const talkH = TALK * u;
    return finish({ x, y: top, w: w - m - x, h: free }, talkH, { x: m, y: h - m - handH, w: w - 2 * m, h: handH }, 1, ph >= 36 && pw >= 104 * Math.min(1, u) && free - talkH - 6 >= WATER * u);
  }
  const wide = w >= 700;
  const span = Math.min(w - 2 * m, 980);
  const x0 = (w - span) / 2;
  const per = wide ? n - 1 : n === 5 ? 2 : Math.min(3, n - 1);
  const lines = Math.ceil((n - 1) / per);
  const pw = Math.min(190 * u, (span - (per - 1) * g) / per);
  const ph = Math.max(34, PLATE * u);
  const platesH = lines * ph + (lines - 1) * g;
  seats.forEach((s, i) => {
    const row = Math.floor(i / per);
    const inRow = Math.min(per, n - 1 - row * per);
    plates[s] = { x: w / 2 + ((i % per) - inRow / 2) * (pw + g) + g / 2, y: top + row * (ph + g), w: pw, h: ph };
  });
  const mineH = MINE * u;
  const talkH = TALK * u;
  const base = HAND * u;
  const free = h - top - platesH - 10 - mineH - m - 2 * g - base - talkH - 6;
  // Spare height: first the water, then bigger cards.
  const extra = Math.max(0, free - WATER * u);
  const handH = base + Math.min(extra * 0.4, 70);
  const pondH = talkH + 6 + free - (handH - base);
  const pond = { x: x0, y: top + platesH + 10, w: span, h: pondH };
  const mine = { x: x0, y: pond.y + pondH + g, w: span, h: mineH };
  plates[me] = mine;
  return finish(pond, talkH, { x: m, y: mine.y + mineH + g, w: w - 2 * m, h: handH }, 2, free >= WATER * u && pw >= 100 * Math.min(1, u));
}

export interface Slot {
  /** Middle of the front card at rest. */
  x: number;
  y: number;
  w: number;
}

/** Cards of one rank lie on top of each other, each a little further to the right. */
export const STEP = 0.15;
export const LIFT = 0.16;
export const PIPS = 0.24;

/** One place per rank in my hand, as big as the space allows. */
export function handSlots(L: Layout, n: number): Slot[] {
  if (!n) return [];
  const a = L.hand;
  const slotW = 1 + 2 * STEP + 0.1;
  const slotH = CARD_RATIO + LIFT + PIPS;
  const size = (rows: number) => Math.min(a.w / Math.ceil(n / rows) / slotW, a.h / rows / slotH, 96 * Math.max(1, L.u));
  const rows = L.rows > 1 && size(2) > size(1) ? 2 : 1;
  const w = size(rows);
  const first = Math.ceil(n / rows);
  const step = Math.min(w * slotW * 1.12, a.w / first);
  const lineH = a.h / rows;
  return Array.from({ length: n }, (_, i) => {
    const row = i < first ? 0 : 1;
    const k = row ? i - first : i;
    const inRow = row ? n - first : first;
    return { x: a.x + a.w / 2 + (k - (inRow - 1) / 2) * step, y: a.y + row * lineH + (lineH - w * slotH) / 2 + w * (LIFT + CARD_RATIO / 2), w };
  });
}

/** The space of a slot, for touching: the raised cards, the little dots under them. */
export const slotBox = (s: Slot): Rect => ({ x: s.x - s.w * (0.5 + STEP), y: s.y - s.w * (CARD_RATIO / 2 + LIFT), w: s.w * (1 + 2 * STEP), h: s.w * (CARD_RATIO + LIFT + PIPS) });
