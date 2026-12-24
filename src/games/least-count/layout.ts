/** Where everything hangs in the shop. Pure maths: no canvas, so it can be tested at any size. */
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
  cards: Rect;
  cardW: number;
  plate: Rect;
  /** Last move, under the plate. */
  tag: Rect;
}

export interface Layout {
  u: number;
  compact: boolean;
  info: Rect;
  opp: SeatBox[];
  /** The counter with four places: joker, deck, cards to take, cards just thrown. */
  counter: Rect;
  /** Middle of each place. */
  slots: { x: number; y: number }[];
  slotW: number;
  pileW: number;
  labelY: number;
  hint: Rect;
  me: Rect;
  dial: { x: number; y: number; r: number };
  /** May I call Show? Beside the dial. */
  note: Rect;
  /** Cards in the pan, with room above for lifted ones. */
  hand: Rect;
  handW: number;
  lift: number;
  fits: boolean;
}

export const INFO_H = 23;
const AWNING = 9;
const OPP_CARD = 24;
const PLATE = 35;
const TAG = 16;
const OPP_H = OPP_CARD * CARD_RATIO + 3 + PLATE + 2 + TAG;
const PILE_W = 46;
const COUNTER_H = 6 + PILE_W * CARD_RATIO + 20;
const HINT = 21;
const DIAL_R = 36;
const HAND_W = 53;
const LIFT = 13;
const PAN = 9;
const HAND_H = LIFT + HAND_W * CARD_RATIO + PAN;

const isCompact = (w: number, h: number): boolean => h < 400 && w > h * 1.2;

export function computeLayout(w: number, h: number, players: number, me: Seat): Layout {
  let last!: Layout;
  for (let u = 1.6; u >= 0.56; u -= 0.02) {
    last = attempt(w, h, players, me, u);
    if (last.fits) return last;
  }
  return last;
}

function attempt(w: number, h: number, players: number, me: Seat, u: number): Layout {
  const compact = isCompact(w, h);
  const m = 6;
  const others = players - 1;
  const top = INFO_H + AWNING;
  const dialH = DIAL_R * 2 * u + 4;
  const rows = compact ? [OPP_H * u, Math.max(COUNTER_H + HINT, DIAL_R * 2 + HAND_H) * u + 4] : [OPP_H * u, COUNTER_H * u, HINT * u, dialH, HAND_H * u];
  const free = h - top - m - rows.reduce((a, b) => a + b, 0);
  const minGap = 3;
  const gap = Math.min(22 * u, Math.max(minGap, free / rows.length));
  let y = top + Math.max(minGap, (free - gap * (rows.length - 1)) / 2);

  const colW = Math.min(150 * u, (w - 2 * m) / others);
  const x0 = (w - colW * others) / 2;
  const opp: SeatBox[] = [];
  for (let k = 0; k < others; k++) {
    const x = x0 + colW * k + 2;
    const bw = colW - 4;
    const cards: Rect = { x, y, w: bw, h: OPP_CARD * CARD_RATIO * u };
    const plate: Rect = { x, y: y + cards.h + 3 * u, w: bw, h: PLATE * u };
    opp.push({ seat: (me + 1 + k) % players, cards, cardW: OPP_CARD * u, plate, tag: { x, y: plate.y + plate.h + 2 * u, w: bw, h: TAG * u } });
  }
  y += OPP_H * u + gap;

  const counterW = Math.min(w - 2 * m, compact ? 252 * u : 420 * u);
  const counter: Rect = { x: compact ? m : (w - counterW) / 2, y, w: counterW, h: COUNTER_H * u };
  const slotW = (counterW - 8) / 4;
  const pileW = PILE_W * u;
  const slots = [0, 1, 2, 3].map((i) => ({ x: counter.x + 4 + slotW * (i + 0.5), y: counter.y + 6 * u + (pileW * CARD_RATIO) / 2 }));
  const labelY = counter.y + counter.h - 9 * u;

  let hint: Rect;
  let areaX = m;
  let areaW = w - 2 * m;
  if (compact) {
    hint = { x: m, y: counter.y + counter.h + 3, w: counterW, h: h - m - counter.y - counter.h - 3 };
    areaX = counter.x + counterW + 8;
    areaW = w - m - areaX;
  } else {
    y += counter.h + gap;
    hint = { x: m, y, w: w - 2 * m, h: HINT * u };
    y += hint.h + gap;
  }
  const midX = areaX + areaW / 2;
  const r = DIAL_R * u;
  const dial = { x: midX, y: y + r + 2, r };
  const sideW = Math.min(132 * u, areaW / 2 - r - 7);
  const mePlate: Rect = { x: midX - r - 7 - sideW, y: dial.y - 21 * u, w: sideW, h: 42 * u };
  const note: Rect = { x: midX + r + 7, y: dial.y - 21 * u, w: sideW, h: 42 * u };
  y += dialH + (compact ? 0 : gap);
  const handW = Math.min(areaW, 470 * u);
  const hand: Rect = { x: midX - handW / 2, y, w: handW, h: HAND_H * u };
  const fits = free >= minGap * (rows.length + 1) && slotW >= pileW + 4 && colW >= 60 * Math.min(1, u) && sideW >= 72 * u && areaW >= HAND_W * u * 3.6;
  return { u, compact, info: { x: 34, y: 0, w: w - 68, h: INFO_H }, opp, counter, slots, slotW, pileW, labelY, hint, me: mePlate, dial, note, hand, handW: HAND_W * u, lift: LIFT * u, fits };
}

/** Left edge to left edge distance of `n` cards of width `cw` inside `span`. */
export const stepFor = (n: number, cw: number, span: number, most: number): number => (n > 1 ? Math.min(cw * most, (span - cw) / (n - 1)) : 0);

export interface WeighRow {
  row: Rect;
  name: Rect;
  cards: Rect;
  cardW: number;
  total: Rect;
}

export interface WeighLayout {
  u: number;
  head: Rect;
  rows: WeighRow[];
}

/** The weigh-in board after a Show: a heading, then one row per player (two columns when there is little height). */
export function weighLayout(w: number, h: number, players: number): WeighLayout {
  const m = 6;
  const top = INFO_H + AWNING + 4;
  const headH = Math.min(58, Math.max(40, h * 0.13));
  const y0 = top + headH + 4;
  const room = h - m - y0;
  const cols = room / players < 46 && w > 430 && players > 2 ? 2 : 1;
  const perCol = Math.ceil(players / cols);
  const rowH = Math.min(88, room / perCol);
  const boardW = Math.min(w - 2 * m, (cols === 1 ? 620 : 700) * Math.max(1, rowH / 66));
  const colW = boardW / cols;
  const bx = (w - boardW) / 2;
  const used = rowH * perCol;
  const oy = y0 + Math.max(0, (room - used) / 3);
  const u = Math.max(0.72, Math.min(1.45, rowH / 58, colW / 330));
  const rows: WeighRow[] = [];
  for (let i = 0; i < players; i++) {
    const row: Rect = { x: bx + Math.floor(i / perCol) * colW + 2, y: oy + (i % perCol) * rowH + 2, w: colW - 4, h: rowH - 4 };
    const nameW = Math.min(112 * u, row.w * 0.27);
    const totalW = Math.min(92 * u, row.w * 0.24);
    const cards: Rect = { x: row.x + nameW + 4, y: row.y + 3, w: row.w - nameW - totalW - 8, h: row.h - 6 };
    rows.push({ row, name: { x: row.x, y: row.y, w: nameW, h: row.h }, cards, cardW: Math.min(cards.h / CARD_RATIO, 50 * u), total: { x: row.x + row.w - totalW, y: row.y, w: totalW, h: row.h } });
  }
  return { u, head: { x: m, y: top, w: w - 2 * m, h: headH }, rows };
}
