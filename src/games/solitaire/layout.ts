/** Where everything lies on the window seat. Pure and tested (tests/solitaire-layout.test.ts). Card places are centres. */
import type { Placed, Pt } from '../../cards/layout';
import { CARD_RATIO } from '../../cards/render';

export interface Rect {
  x: number;
  y: number;
  w: number;
  h: number;
}

export interface Layout {
  /** tall: piles above the columns. side: stock on one side, home piles and window on the other. */
  shape: 'tall' | 'side';
  cw: number;
  ch: number;
  gap: number;
  window: Rect;
  /** The sill under the window: the mark of the deal and the time. */
  info: Rect;
  stock: Pt;
  /** First place of the waste, and the step to each following card (draw 3 shows three). */
  waste: Pt;
  wasteStep: Pt;
  home: Pt[];
  /** Middle of each column's first card, and the lowest line a card may touch. */
  cols: Pt[];
  bottom: number;
}

const MAX_W = 124;
const PAD = 5;

function tall(w: number, h: number, right: boolean): Layout {
  const gap = Math.max(3, Math.min(14, w * 0.011));
  const infoH = 25;
  const minWin = Math.max(28, Math.min(130, h * 0.2 - 38));
  const byW = (w - 2 * PAD - 6 * gap) / 7;
  const byH = (h - minWin - infoH - 26) / (CARD_RATIO * 4.1);
  const cw = Math.floor(Math.min(MAX_W, byW, byH));
  const ch = cw * CARD_RATIO;
  const winH = Math.max(minWin, Math.min(h * 0.22, h - infoH - 26 - ch * 5.3));
  const total = 7 * cw + 6 * gap;
  const x0 = (w - total) / 2 + cw / 2;
  const x = (c: number) => x0 + c * (cw + gap);
  const y = winH + infoH + 8 + ch / 2;
  const yCols = y + ch + 10;
  return {
    shape: 'tall',
    cw,
    ch,
    gap,
    window: { x: 0, y: 0, w, h: winH },
    info: { x: 0, y: winH, w, h: infoH },
    stock: { x: x(right ? 6 : 0), y },
    waste: { x: x(right ? 4 : 1), y },
    // Three cards share two places.
    wasteStep: { x: (cw + gap) / 2, y: 0 },
    home: [0, 1, 2, 3].map((f) => ({ x: x(f + (right ? 0 : 3)), y })),
    cols: [0, 1, 2, 3, 4, 5, 6].map((c) => ({ x: x(c), y: yCols })),
    bottom: h - PAD,
  };
}

function side(w: number, h: number, right: boolean): Layout {
  const gap = Math.max(4, Math.min(12, w * 0.008));
  const between = gap * 2.4;
  const cw = Math.floor(Math.min(MAX_W, (w - 2 * PAD - 7 * gap - 2 * between) / 10, (h - 2 * PAD) / (CARD_RATIO * 4)));
  const ch = cw * CARD_RATIO;
  const board = 8 * cw + 6 * gap + 2 * between;
  const two = 2 * cw + gap;
  const four = 4 * cw + 3 * gap;
  const room = w - 2 * PAD - board;
  const panel = room >= four ? Math.min(four * 1.15, room) : two;
  const x0 = (w - board - panel) / 2;
  const top = PAD + ch / 2;
  const stockX = right ? x0 + panel + between + 7 * cw + 6 * gap + between + cw / 2 : x0 + cw / 2;
  const colsX = (right ? x0 + panel + between : x0 + cw + between) + cw / 2;
  const panelX = right ? x0 : x0 + board;
  const row = panel >= four;
  const homeX = panelX + (panel - (row ? four : two)) / 2 + cw / 2;
  const homeH = row ? ch : 2 * ch + gap;
  const infoH = panel < 230 ? 40 : 28;
  const winY = PAD + homeH + gap * 1.5;
  const winH = Math.min(h - PAD - infoH - winY, panel * 1.15);
  return {
    shape: 'side',
    cw,
    ch,
    gap,
    window: { x: panelX, y: winY, w: panel, h: winH },
    info: { x: panelX, y: winY + winH, w: panel, h: infoH },
    stock: { x: stockX, y: top },
    waste: { x: stockX, y: top + ch + gap * 1.5 },
    wasteStep: { x: 0, y: ch * 0.32 },
    home: [0, 1, 2, 3].map((f) => (row ? { x: homeX + f * (cw + gap), y: top } : { x: homeX + (f % 2) * (cw + gap), y: top + (f >> 1) * (ch + gap) })),
    cols: [0, 1, 2, 3, 4, 5, 6].map((c) => ({ x: colsX + c * (cw + gap), y: top })),
    bottom: h - PAD,
  };
}

/** `right`: the stock lies on the right-hand side. */
export function computeLayout(w: number, h: number, right = false): Layout {
  const a = tall(w, h, right);
  const b = side(w, h, right);
  return b.cw >= a.cw ? b : a;
}

/** Middles of the cards of one column, closed cards first. Long columns move closer together until they fit. */
export function columnSpots(L: Layout, col: number, down: number, up: number): Placed[] {
  const { x, y } = L.cols[col]!;
  const room = L.bottom - (y + L.ch / 2);
  const steps = Math.max(0, up - 1);
  let dd = L.ch * 0.13;
  let du = L.ch * 0.34;
  if (down * dd + steps * du > room) {
    // First the open cards (their rank stays readable), then the closed ones, then both.
    du = Math.max(L.ch * 0.27, steps ? (room - down * dd) / steps : du);
    if (down * dd + steps * du > room) dd = Math.max(L.ch * 0.05, down ? (room - steps * du) / down : dd);
    if (down * dd + steps * du > room) du = steps ? (room - down * dd) / steps : du;
  }
  return Array.from({ length: down + up }, (_, i) => ({ x, y: y + Math.min(i, down) * dd + Math.max(0, i - down) * du, angle: 0, w: L.cw }));
}

/** Places of the open waste cards (at most three); the last one can be played. */
export function wasteSpots(L: Layout, n: number): Placed[] {
  return Array.from({ length: n }, (_, i) => ({ x: L.waste.x + i * L.wasteStep.x, y: L.waste.y + i * L.wasteStep.y, angle: 0, w: L.cw }));
}
