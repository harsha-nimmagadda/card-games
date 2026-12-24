/** Where everything goes on the folding table, for tall phones, phones on their side and big screens. Pure maths, no DOM. */
import type { Pt } from '../../cards/layout';

export interface Box {
  x: number;
  y: number;
  w: number;
  h: number;
}

const RATIO = 1.4;
export const PILE_LABEL = 17;

export interface TableLayout {
  kind: 'tall' | 'side' | 'wide';
  /** The barred window (a DOM layer shows the country rolling past behind it). */
  win: Box;
  table: Box;
  /** The "?" button for the tips. */
  help: Box;
  /** Sign with the deal number. */
  sign: Box;
  /** Name tags of the others, in playing order. */
  opps: Box[];
  /** Small fans of card backs behind the name tags (big screens only). */
  fans: boolean;
  pileW: number;
  wild: Pt;
  deck: Pt;
  open: Pt;
  prompt: Box;
  me: Box;
  hand: Box;
  /** Room for the score ticket, if any. */
  ticket: Box | null;
  /** Room for the glass of chai, if any. */
  chai: Box | null;
}

const clamp = (v: number, lo: number, hi: number) => Math.max(lo, Math.min(hi, v));

function oppRow(n: number, x: number, y: number, w: number, h: number, maxW: number, gap: number): Box[] {
  const bw = Math.min(maxW, (w - gap * (n - 1)) / n);
  const x0 = x + (w - (bw * n + gap * (n - 1))) / 2;
  return Array.from({ length: n }, (_, i) => ({ x: x0 + i * (bw + gap), y, w: bw, h }));
}

export function tableLayout(w: number, h: number, opponents: number): TableLayout {
  if (h < 400 && w > h * 1.15) return sideLayout(w, h, opponents);
  return w >= 700 ? wideLayout(w, h, opponents) : tallLayout(w, h, opponents);
}

function tallLayout(w: number, h: number, n: number): TableLayout {
  const winH = clamp(h * 0.13, 44, 120);
  const win = { x: 8, y: 6, w: w - 16, h: winH };
  const oppH = 38;
  const opps = oppRow(n, 8, win.y + winH - 6, w - 16, oppH, 150, 4);
  const top = win.y + winH - 6 + oppH; // name tags end here; a "last move" tag hangs 14 px below
  const rest = h - top;
  const pileW = Math.round(clamp(Math.min(w * 0.18, rest * 0.137), 40, 92));
  const pileH = pileW * RATIO;
  const cy = top + 20 + pileH / 2;
  const step = pileW + Math.max(18, pileW * 0.36);
  const prompt = { x: 8, y: cy + pileH / 2 + PILE_LABEL + 4, w: w - 16, h: 20 };
  const me = { x: 8, y: prompt.y + prompt.h + 2, w: w - 16, h: 38 };
  const handY = me.y + me.h + 2;
  return {
    kind: 'tall',
    win,
    table: { x: 3, y: win.y + winH + 12, w: w - 6, h: h - (win.y + winH + 12) - 3 },
    help: { x: w - 46, y: 9, w: 34, h: 34 },
    sign: { x: 14, y: 11, w: 118, h: 20 },
    opps,
    fans: false,
    pileW,
    wild: { x: w / 2 - step, y: cy },
    deck: { x: w / 2, y: cy },
    open: { x: w / 2 + step, y: cy },
    prompt,
    me,
    hand: { x: 12, y: handY, w: w - 24, h: h - handY - 6 },
    ticket: null,
    chai: null,
  };
}

function sideLayout(w: number, h: number, n: number): TableLayout {
  const help = { x: w - 40, y: 4, w: 34, h: 34 };
  const oppH = 34;
  const opps = oppRow(n, 8, 5, w - 60, oppH, 130, 4);
  const top = 5 + oppH;
  const handH = clamp(h * 0.37, 100, 130);
  const hand = { x: 13, y: h - handH - 4, w: w - 26, h: handH };
  const mid = hand.y - top;
  const pileW = Math.round(clamp(Math.min((mid - PILE_LABEL - 24) / RATIO, w * 0.125), 36, 80));
  const pileH = pileW * RATIO;
  const cy = top + 18 + pileH / 2;
  const gap = Math.max(12, pileW * 0.24);
  const x0 = 14 + pileW / 2;
  const rightX = x0 + 2 * (pileW + gap) + pileW / 2 + 16;
  const right = w - rightX - 10;
  return {
    kind: 'side',
    win: { x: 0, y: 0, w, h: top - 10 },
    table: { x: 3, y: top - 6, w: w - 6, h: h - top + 3 },
    help,
    sign: { x: rightX, y: top + 17, w: 118, h: 20 },
    opps,
    fans: false,
    pileW,
    wild: { x: x0, y: cy },
    deck: { x: x0 + pileW + gap, y: cy },
    open: { x: x0 + 2 * (pileW + gap), y: cy },
    me: { x: rightX, y: top + 41, w: right, h: 38 },
    prompt: { x: rightX, y: top + 82, w: right, h: Math.max(20, hand.y - top - 86) },
    hand,
    ticket: null,
    chai: null,
  };
}

function wideLayout(w: number, h: number, n: number): TableLayout {
  const winH = clamp(h * 0.24, 90, 230);
  const winW = Math.min(w * 0.6, 760);
  const win = { x: (w - winW) / 2, y: 10, w: winW, h: winH };
  const oppH = 44;
  const oppW = Math.min(w - 40, 1000);
  const opps = oppRow(n, (w - oppW) / 2, win.y + winH + 4, oppW, oppH, 170, 14);
  const top = win.y + winH + 4 + oppH;
  const rest = h - top;
  const pileW = Math.round(clamp(Math.min(w * 0.1, rest * 0.19), 52, 100));
  const pileH = pileW * RATIO;
  const cy = top + 24 + pileH / 2;
  const step = pileW * 1.4;
  const prompt = { x: w * 0.15, y: cy + pileH / 2 + PILE_LABEL + 6, w: w * 0.7, h: 24 };
  const tableX = Math.max(8, (w - 1240) / 2);
  const tableW = w - tableX * 2;
  const me = { x: Math.max(tableX + 16, w / 2 - 300), y: prompt.y + prompt.h + 4, w: Math.min(600, tableW - 32), h: 42 };
  const handY = me.y + me.h + 4;
  const side = tableW / 2 - step - pileW / 2 - 24; // free table on either side of the piles
  const ticketW = Math.min(230, side - 12);
  const blockH = pileH + PILE_LABEL;
  return {
    kind: 'wide',
    win,
    table: { x: tableX, y: win.y + winH + 26, w: tableW, h: h - (win.y + winH + 26) - 8 },
    help: { x: w - 50, y: 14, w: 36, h: 36 },
    sign: { x: 16, y: 16, w: 150, h: 26 },
    opps,
    fans: true,
    pileW,
    wild: { x: w / 2 - step, y: cy },
    deck: { x: w / 2, y: cy },
    open: { x: w / 2 + step, y: cy },
    prompt,
    me,
    hand: { x: tableX + 16, y: handY, w: tableW - 32, h: h - handY - 14 },
    ticket: ticketW >= 150 ? { x: tableX + tableW - ticketW - 20, y: cy - pileH / 2, w: ticketW, h: blockH } : null,
    chai: side >= 110 ? { x: tableX + 34, y: cy - 38, w: 60, h: 84 } : null,
  };
}

// ---------------------------------------------------------------- the hand

export interface GroupPlace {
  /** Left edge of the first card, distance between cards, and centre line of the row. */
  x: number;
  step: number;
  cy: number;
  /** Width of the whole group, and the room its label may use. */
  w: number;
  labelW: number;
  row: number;
}

export interface HandLayout {
  cw: number;
  gap: number;
  /** How far a chosen card rises; the row keeps this space free. */
  lift: number;
  /** Height kept free for the two label lines under each group. */
  labelH: number;
  rows: number;
  groups: GroupPlace[];
}

const LIFT = 9;

/** All ways to cut `n` groups into `r` consecutive rows, as the index where each row starts. */
function splits(n: number, r: number): number[][] {
  if (r === 1) return [[0]];
  const out: number[][] = [];
  for (let last = r - 1; last < n; last++) for (const s of splits(last, r - 1)) out.push([...s, last]);
  return out;
}

/**
 * Lays groups of the given sizes into up to three rows. It looks for the arrangement with the widest visible strip per
 * card first (that is what a finger has to hit), then for bigger cards.
 */
export function layoutHand(sizes: readonly number[], box: Box, maxCw = 96): HandLayout {
  const n = sizes.length;
  const labelH = box.w >= 640 && box.h >= 170 ? 38 : 30;
  const search = (gap: number, minRowCw: number, minCw: number, minStep: number) => {
    let best: { score: number; cw: number; step: number; starts: number[]; gap: number } | null = null;
    for (let r = 1; r <= Math.min(3, n); r++) {
      const cap = Math.min(maxCw, (box.h / r - labelH - LIFT - 5) / RATIO);
      if (cap < minRowCw && r > 1) break;
      for (const starts of splits(n, r)) {
        const rows = starts.map((from, i) => {
          const part = sizes.slice(from, starts[i + 1] ?? n);
          const cards = part.reduce((a, b) => a + b, 0);
          return { groups: part.length, spare: cards - part.length, avail: box.w - gap * (part.length - 1) };
        });
        for (let cw = Math.floor(cap); cw >= minCw; cw -= 2) {
          let step = cw * 0.6;
          let fits = true;
          for (const row of rows) {
            const left = row.avail - row.groups * cw;
            if (left < 0) fits = false;
            else if (row.spare > 0) step = Math.min(step, left / row.spare);
          }
          if (!fits || step < minStep) continue;
          const score = Math.min(step, 38) * 2.4 + cw;
          if (!best || score > best.score) best = { score, cw, step, starts, gap };
        }
      }
    }
    return best;
  };
  // The second search is for very odd arrangements (every card on its own) on a tiny screen.
  const best = search(box.w < 480 ? 12 : 22, 34, 28, 9) ?? search(4, 22, 10, 3) ?? { cw: 10, step: 3, starts: [0], gap: 2 };
  const { cw, step, starts, gap } = best;
  const rows = starts.length;
  const ch = cw * RATIO;
  const rowH = Math.min(box.h / rows, ch + labelH + LIFT + 26);
  const y0 = box.y + (box.h - rowH * rows) / 2;
  const groups: GroupPlace[] = [];
  starts.forEach((from, row) => {
    const part = sizes.slice(from, starts[row + 1] ?? n);
    const widths = part.map((s) => cw + (s - 1) * step);
    const total = widths.reduce((a, b) => a + b, 0) + gap * (part.length - 1);
    let x = box.x + (box.w - total) / 2;
    const cy = y0 + row * rowH + (rowH - ch - labelH - LIFT) / 2 + LIFT + ch / 2;
    for (const gw of widths) {
      groups.push({ x, step, cy, w: gw, labelW: gw + gap - 5, row });
      x += gw + gap;
    }
  });
  return { cw, gap, lift: LIFT, labelH, rows, groups };
}

export interface DropSpot {
  /** Group to drop into, or where the new group goes. */
  group: number;
  /** Position among the group's cards, not counting the dragged card itself. */
  index: number;
  fresh: boolean;
}

/** Which place in the hand a dragged card would take. `from` = where it was picked up. */
export function dropSpot(l: HandLayout, sizes: readonly number[], p: Pt, from: { group: number; index: number }): DropSpot | null {
  if (l.groups.length === 0) return null;
  let row = 0;
  let bestDy = Infinity;
  for (const g of l.groups) {
    const d = Math.abs(p.y - (g.cy + 8));
    if (d < bestDy) {
      bestDy = d;
      row = g.row;
    }
  }
  const inRow = l.groups.map((g, i) => ({ g, i })).filter((x) => x.g.row === row);
  const pad = l.gap / 2 + 2;
  for (const { g, i } of inRow) {
    if (p.x < g.x - 2) return { group: i, index: 0, fresh: true }; // left of this group: between two groups or at the edge
    if (p.x > g.x + g.w + (i === inRow[inRow.length - 1]!.i ? 2 : pad)) continue;
    if (p.x > g.x + g.w + 2) return { group: i + 1, index: 0, fresh: true };
    let index = 0;
    for (let k = 0; k < sizes[i]!; k++) {
      if (i === from.group && k === from.index) continue;
      if (g.x + k * g.step + Math.min(l.cw, g.step) / 2 < p.x) index++;
    }
    return { group: i, index, fresh: false };
  }
  return { group: inRow[inRow.length - 1]!.i + 1, index: 0, fresh: true };
}

/** Moves one card and returns the new arrangement (empty groups vanish). */
export function moveCard<T>(groups: readonly (readonly T[])[], from: { group: number; index: number }, to: DropSpot): T[][] {
  const out = groups.map((g) => g.slice());
  const [card] = out[from.group]!.splice(from.index, 1);
  if (card === undefined) return out;
  if (to.fresh) out.splice(Math.min(to.group, out.length), 0, [card]);
  else out[to.group]!.splice(to.index, 0, card);
  return out.filter((g) => g.length > 0);
}
