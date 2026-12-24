/** Where everything lies on the desk. Pure maths: no canvas, so it can be tested at any size. */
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
  /** Name cards by seat; mine is the last one. */
  plates: Rect[];
  /** The typed statement. */
  sheet: Rect;
  pile: Rect;
  pileW: number;
  /** Case log, if there is room for it. */
  log: Rect | null;
  hint: Rect;
  hand: Rect;
  /** Ranks per row. */
  cols: number;
  handW: number;
  lift: number;
  fits: boolean;
}

export const INFO_H = 24;
const PLATE = 40;
const SHEET = 138;
const HAND_W = 46;
const LIFT = 13;
const HINT = 21;
const LINE = 19;

export function computeLayout(w: number, h: number, n: number, me: Seat): Layout {
  let last!: Layout;
  for (let u = 1.6; u >= 0.56; u -= 0.02) {
    last = attempt(w, h, n, me, u);
    if (last.fits) return last;
  }
  return last;
}

function attempt(w: number, h: number, n: number, me: Seat, u: number): Layout {
  const compact = h < 400 && w > h * 1.2;
  const m = 6;
  const g = 5;
  const top = INFO_H + 6;
  const wide = w >= 700 && !compact;
  const cols = compact || w >= 13 * (HAND_W * u + 9) ? 13 : 7;
  const handW = Math.min(HAND_W * u, (w - 2 * m) / cols - (compact ? 4 : 7));
  const lift = LIFT * u;
  const rowH = handW * CARD_RATIO + lift;
  const handH = rowH * (cols === 13 ? 1 : 2) + (cols === 13 ? 0 : 3);
  const plates: Rect[] = [];
  const place = (x: number, y: number, pw: number, ph: number, per: number) => {
    for (let i = 0; i < n; i++) plates[(me + 1 + i) % n] = { x: x + (i % per) * (pw + g), y: y + Math.floor(i / per) * (ph + g), w: pw, h: ph };
  };
  const pileW = 40 * u;
  const info: Rect = { x: 36, y: 0, w: w - 72, h: INFO_H };
  if (compact) {
    const free = h - top - m - handH - g;
    const ph = Math.min(PLATE * u, (free - 2 * g) / 3);
    const pw = Math.min(118 * u, (w * 0.44) / 2);
    place(m, top, pw, ph, 2);
    const px = m + 2 * pw + g + 8;
    const pileBox = pileW * 1.9;
    const hintH = HINT * u;
    const sheet = { x: px, y: top, w: w - m - pileBox - 4 - px, h: free - hintH - 3 };
    return {
      u, compact, info, plates, sheet, pileW, log: null, cols, handW, lift,
      pile: { x: w - m - pileBox, y: top, w: pileBox, h: sheet.h },
      hint: { x: px, y: top + sheet.h + 3, w: w - m - px, h: hintH },
      hand: { x: m, y: h - m - handH, w: w - 2 * m, h: handH },
      fits: ph >= 30 * Math.min(1, u) && sheet.h >= 100 * u && sheet.w >= 190 * u && handW >= 24,
    };
  }
  const span = Math.min(w - 2 * m, 1040);
  const x0 = (w - span) / 2;
  const per = wide ? n : n === 4 ? 4 : 3;
  const rows = Math.ceil(n / per);
  const pw = Math.min(170 * u, (span - (per - 1) * g) / per);
  const ph = PLATE * u;
  const platesH = rows * ph + (rows - 1) * g;
  const sheetH = SHEET * u;
  const hintH = HINT * u;
  const used = platesH + sheetH + hintH + handH;
  const free = h - top - m - used;
  // The log gets what is left over, unless it has a column of its own.
  const lines = wide ? 0 : Math.min(4, Math.floor((free - 5 * 7) / (LINE * u)));
  const logH = lines >= 2 ? lines * LINE * u + 6 : 0;
  const gaps = logH ? 5 : 4;
  const gap = Math.min(20 * u, Math.max(4, (free - logH) / gaps));
  let y = top + Math.max(0, (free - logH - gap * (gaps - 1)) / 2);
  place((w - per * pw - (per - 1) * g) / 2, y, pw, ph, per);
  y += platesH + gap;
  const pileBox = pileW * 1.9;
  const side = wide ? Math.min(270 * u, span * 0.29) : 0;
  const sheetW = wide ? span - pileBox - side - 24 : span - pileBox - 4;
  const sheet = { x: wide ? x0 + pileBox + 12 : x0, y, w: sheetW, h: sheetH };
  const pile = { x: wide ? x0 : x0 + sheetW + 4, y, w: pileBox, h: sheetH };
  let log: Rect | null = wide ? { x: x0 + span - side, y, w: side, h: sheetH } : null;
  y += sheetH + gap;
  const hint = { x: m, y, w: w - 2 * m, h: hintH };
  y += hintH + gap;
  if (logH) {
    log = { x: x0, y, w: span, h: logH };
    y += logH + gap;
  }
  return { u, compact, info, plates, sheet, pile, pileW, log, hint, cols, handW, lift, hand: { x: m, y: Math.min(y, h - m - handH), w: w - 2 * m, h: handH }, fits: free >= 16 && pw >= 82 * Math.min(1, u) && sheetW >= 230 * Math.min(1, u) && handW >= 30 };
}

export const LOG_LINE = LINE;

/** One place per rank in my hand, centred; `x`, `y` is the middle of the card at rest. */
export function handSlots(L: Layout, n: number): { x: number; y: number }[] {
  const step = Math.min(L.hand.w / L.cols, L.handW * 1.5);
  const ch = L.handW * CARD_RATIO;
  const rows = Math.ceil(n / L.cols);
  // A single row of two stands at the bottom, near the thumb.
  const all = L.cols === 13 ? 1 : 2;
  const top = L.hand.y + (all - rows) * (ch + L.lift + 3) * 0.5;
  const first = rows > 1 ? Math.ceil(n / 2) : n;
  return Array.from({ length: n }, (_, i) => {
    const row = i < first ? 0 : 1;
    const inRow = row === 0 ? first : n - first;
    const k = row === 0 ? i : i - first;
    return { x: L.hand.x + L.hand.w / 2 + (k - (inRow - 1) / 2) * step, y: top + row * (ch + L.lift + 3) + L.lift + ch / 2 };
  });
}

/** Typewriter keys to choose the rank to claim, on the sheet: 7 and 6. */
export function rankKeys(L: Layout): Rect[] {
  const s = L.sheet;
  const top = s.y + s.h * 0.35;
  const kh = (s.h * 0.61) / 2;
  const kw = Math.min((s.w - 10) / 7, 60 * L.u);
  return Array.from({ length: 13 }, (_, i) => {
    const row = i < 7 ? 0 : 1;
    const n = row ? 6 : 7;
    return { x: s.x + s.w / 2 + ((row ? i - 7 : i) - n / 2) * kw + 2, y: top + row * kh + 2, w: kw - 4, h: kh - 4 };
  });
}

/** The cards of a called claim, laid out on the sheet. */
export function proofSpots(L: Layout, n: number): { x: number; y: number; w: number }[] {
  const s = L.sheet;
  const w = Math.min(52 * L.u, (s.h * 0.56) / CARD_RATIO);
  const step = Math.min(w * 1.12, (s.w - w - 16) / Math.max(1, n - 1));
  return Array.from({ length: n }, (_, i) => ({ x: s.x + s.w / 2 + (i - (n - 1) / 2) * step, y: s.y + s.h * 0.57, w }));
}
