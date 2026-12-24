/** Where everything sits on the fan-shaped table. Pure maths: no canvas, so it can be tested at any size. */
import { CARD_RATIO } from '../../cards/render';
import type { Seat } from '../types';

export interface Rect {
  x: number;
  y: number;
  w: number;
  h: number;
}

export interface SeatBox {
  seat: Seat;
  /** Total or result, above the cards. */
  tag: Rect;
  cards: Rect;
  cardW: number;
  plate: Rect;
  /** Bet, under the plate. */
  bet: Rect;
}

export interface Layout {
  u: number;
  compact: boolean;
  info: Rect;
  /** Dealer's cards; the gloves rest on both sides, inside `dealerBox`. */
  dealerBox: Rect;
  dealer: Rect;
  dealerW: number;
  dealerTag: Rect;
  shoe: Rect;
  opp: SeatBox[];
  banner: Rect;
  /** My hands: counters on top, cards below. While betting: the bet circle and the chip tray. */
  hand: Rect;
  handW: number;
  counterH: number;
  me: Rect;
  bet: Rect;
  fits: boolean;
}

const INFO = 20;
const DEALER_W = 50;
const HAND_W = 58;
const GLOVE = 38;
const OPP_CARD = 29;
const OPP_H = 17 + 3 + OPP_CARD * CARD_RATIO + 4 + 34 + 2 + 16;
const BANNER = 27;
const COUNTER = 25;
const HAND_H = COUNTER + 5 + HAND_W * CARD_RATIO;
const ME_H = 42;

export function computeLayout(w: number, h: number, players: number, me: Seat): Layout {
  let last!: Layout;
  for (let u = 1.6; u >= 0.56; u -= 0.02) {
    last = attempt(w, h, players, me, u);
    if (last.fits) return last;
  }
  return last;
}

/** Phone on its side: too low for four rows, so the others sit beside the dealer and my plate beside my cards. */
const isCompact = (w: number, h: number): boolean => h < 400 && w > h * 1.2;

function attempt(w: number, h: number, players: number, me: Seat, u: number): Layout {
  const compact = isCompact(w, h);
  const m = 6;
  const others = players - 1;
  const dealerH = (DEALER_W * CARD_RATIO + 17) * u;
  const oppH = others ? OPP_H * u : 0;
  const info: Rect = { x: 36, y: 3, w: w - 72, h: INFO * Math.min(u, 1.2) };
  const topY = info.y + info.h + 2;
  const arc = compact || others < 2 ? 0 : (w > 560 ? 20 : 5) * u;
  const topH = compact ? Math.max(dealerH, oppH) : dealerH;
  const rows = compact ? [topH, BANNER * u, HAND_H * u] : [topH, ...(others ? [oppH + arc] : []), BANNER * u, HAND_H * u, ME_H * u];
  const free = h - topY - m - rows.reduce((a, b) => a + b, 0);
  const minGap = 4;
  const gap = Math.min(26 * u, Math.max(minGap, free / rows.length));
  // What is left after the largest gaps goes above and below.
  let y = topY + Math.max(0, (free - gap * (rows.length - 1)) / 2);
  const dealerY = y;

  const shoeW = 44 * u;
  const dealerBoxW = compact ? Math.min(w * 0.36, 176 * u) : Math.min(w - 2 * (shoeW + m + 4), 300 * u);
  const colMax = 118 * u;
  const colW = others ? Math.min(colMax, compact ? (w - 2 * m - dealerBoxW) / others : (w - 2 * m) / others) : 0;
  const leftCount = Math.floor(others / 2);
  // Beside the dealer the row is packed from the middle out.
  const packed = compact ? colW * others + dealerBoxW : colW * others;
  const rowX = compact ? Math.max(m, Math.min(w - m - packed, w / 2 - dealerBoxW / 2 - colW * leftCount)) : (w - packed) / 2;
  const dealerX = compact ? rowX + colW * leftCount : w / 2 - dealerBoxW / 2;
  const glove = GLOVE * u * (compact ? 0.72 : 1);
  const dealerBox: Rect = { x: dealerX, y: dealerY, w: dealerBoxW, h: dealerH };
  const dealer: Rect = { x: dealerX + glove, y: dealerY, w: dealerBoxW - glove * 2, h: DEALER_W * CARD_RATIO * u };
  const dealerTag: Rect = { x: dealer.x, y: dealer.y + dealer.h - 5 * u, w: dealer.w, h: 22 * u };

  y += topH + gap;
  const opp: SeatBox[] = [];
  for (let k = 0; k < others; k++) {
    const x = rowX + colW * k + (compact && k >= leftCount ? dealerBoxW : 0) + 2;
    const bw = colW - 4;
    const t = others > 1 ? (k / (others - 1)) * 2 - 1 : 0;
    let oy = (compact ? dealerY : y) + arc * (1 - t * t);
    const tag: Rect = { x, y: oy, w: bw, h: 17 * u };
    oy += 20 * u;
    const cards: Rect = { x, y: oy, w: bw, h: OPP_CARD * CARD_RATIO * u };
    oy += cards.h + 4 * u;
    const plate: Rect = { x, y: oy, w: bw, h: 34 * u };
    oy += 36 * u;
    opp.push({ seat: (me + 1 + k) % players, tag, cards, cardW: OPP_CARD * u, plate, bet: { x, y: oy, w: bw, h: 16 * u } });
  }
  if (!compact && others) y += oppH + arc + gap;

  const banner: Rect = { x: m, y, w: w - 2 * m, h: BANNER * u };
  y += banner.h + gap;
  let hand: Rect;
  let mePlate: Rect;
  let bet: Rect;
  let shoe: Rect;
  if (compact) {
    const col = 112 * u;
    const bottom = y + HAND_H * u;
    mePlate = { x: m, y: bottom - ME_H * u, w: col, h: ME_H * u };
    bet = { x: m, y, w: col, h: (HAND_H - ME_H - 4) * u };
    shoe = { x: w - m - shoeW, y: bottom - 54 * u, w: shoeW, h: 54 * u };
    hand = { x: m + col + 6, y, w: w - 2 * m - col - shoeW - 14, h: HAND_H * u };
  } else {
    hand = { x: m, y, w: w - 2 * m, h: HAND_H * u };
    y += hand.h + gap;
    const rowW = Math.min(w - 2 * m, 350 * u);
    const x0 = (w - rowW) / 2;
    mePlate = { x: x0, y, w: rowW * 0.5 - 4, h: ME_H * u };
    bet = { x: x0 + rowW * 0.5 + 4, y, w: rowW * 0.5 - 4, h: ME_H * u };
    shoe = { x: Math.max(dealerX + dealerBoxW + 4, w - m - shoeW - (w > 700 ? w * 0.12 : 0)), y: dealerY + 6, w: shoeW, h: 54 * u };
  }
  const fits = free >= minGap * (rows.length - 1) && (others === 0 || colW >= (compact ? 58 : 64) * Math.min(1, u)) && hand.w >= 262 * u && dealer.w >= 78 * u;
  return { u, compact, info, dealerBox, dealer, dealerW: DEALER_W * u, dealerTag, shoe, opp, banner, hand, handW: HAND_W * u, counterH: COUNTER * u, me: mePlate, bet, fits };
}

export interface HandSlot {
  cx: number;
  /** Width of one card, distance between two cards, and the whole hand. */
  w: number;
  step: number;
  width: number;
}

/** Puts one to four hands side by side in `r`: cards shrink and overlap only as much as needed. */
export function placeHands(r: Rect, cardW: number, counts: readonly number[]): HandSlot[] {
  const n = Math.max(1, counts.length);
  const slot = Math.min(r.w / n, cardW * 3.4);
  const room = slot - 8;
  return counts.map((c, i) => {
    const w = Math.min(cardW, room / 1.42);
    const step = Math.min(w * (n === 1 && c <= 2 ? 1.06 : 0.5), (room - w) / Math.max(1, c - 1));
    return { cx: r.x + r.w / 2 + (i - (n - 1) / 2) * slot, w, step, width: w + step * (c - 1) };
  });
}

/** While betting: the circle at the left of my area, then the four chips. */
export function betSpots(r: Rect, u: number): { circle: { x: number; y: number; r: number }; chips: { x: number; y: number; r: number }[] } {
  const chipR = Math.min(25 * u, r.w / 13);
  const circleR = Math.min(chipR * 1.55, r.h * 0.36);
  const pitch = chipR * 2.28;
  const total = circleR * 2 + chipR * 0.7 + pitch * 4;
  const x0 = r.x + (r.w - total) / 2;
  const y = r.y + r.h * 0.5;
  return {
    circle: { x: x0 + circleR, y, r: circleR },
    chips: [0, 1, 2, 3].map((i) => ({ x: x0 + circleR * 2 + chipR * 0.7 + pitch * (i + 0.5), y, r: chipR })),
  };
}

/** Chip values on the tray: they grow with the minimum bet. */
export const trayValues = (minBet: number): [number, number, number, number] =>
  minBet < 50 ? [10, 25, 100, 500] : minBet < 200 ? [50, 100, 500, 1000] : minBet < 1000 ? [100, 500, 1000, 5000] : [500, 1000, 5000, 25000];
