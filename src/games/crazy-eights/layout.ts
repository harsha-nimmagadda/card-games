/** Where everything stands in the street. Pure maths: no canvas, so it can be tested at any size. */
import { CARD_RATIO } from '../../cards/render';
import type { Seat } from '../types';

export interface Rect {
  x: number;
  y: number;
  w: number;
  h: number;
}
export interface Pt {
  x: number;
  y: number;
}

export interface Layout {
  u: number;
  compact: boolean;
  /** Top line: colour in play. Leaves room for the tips button. */
  info: Rect;
  /** Name plates by seat. */
  plates: Rect[];
  /** Middle of the street: both piles, and the place of the colour picker. */
  stage: Rect;
  deck: Pt;
  pile: Pt;
  pileW: number;
  hint: Rect;
  hand: Rect;
  handW: number;
  lift: number;
  /** The parade route: a closed line, clockwise from my plate, and where each seat stands on it (0..1). */
  route: Pt[];
  stops: number[];
  fits: boolean;
}

export const INFO_H = 26;
const M = 6;
const G = 6;

export function computeLayout(w: number, h: number, n: number, me: Seat): Layout {
  let last!: Layout;
  for (let u = 1.55; u >= 0.56; u -= 0.02) {
    last = attempt(w, h, n, me, u);
    if (last.fits) return last;
  }
  return last;
}

function attempt(w: number, h: number, n: number, me: Seat, u: number): Layout {
  const compact = h < 400 && w > h * 1.2;
  const span = Math.min(w, 1080);
  const x0 = (w - span) / 2;
  const top = INFO_H + 8;
  const others = n - 1;
  // Up to three stand at the far end, the rest at both sides of the piles.
  const sides = others >= 4 ? 2 : 0;
  const far = others - sides;

  const handW = (compact ? 50 : 56) * u;
  const lift = 14 * u;
  // Portrait phones keep room for a second row.
  const handH = handW * CARD_RATIO * (compact ? 1 : 1.62) + lift;
  const hand: Rect = { x: x0 + M, y: h - 5 - handH, w: span - 2 * M, h: handH };

  const ph = 42 * u;
  const mineW = Math.min(150 * u, span * 0.36);
  const mineY = hand.y - G - ph;
  const hint: Rect = { x: x0 + M + mineW + 8, y: mineY, w: span - 2 * M - mineW - 8, h: ph };

  const farW = Math.min(150 * u, (span - 2 * M - (far - 1) * G * 2) / far);
  const farStep = Math.min(farW * 1.45, (span - 2 * M - farW) / Math.max(1, far - 1));
  const sideW = Math.min(118 * u, span * 0.27);
  const plates: Rect[] = [];
  plates[me] = { x: x0 + M, y: mineY, w: mineW, h: ph };
  const midTop = top + ph + 14 * u;
  const midH = mineY - 12 * u - midTop;
  const midY = midTop + midH / 2;
  // Next to play (clockwise) is on the left, then along the far end, then down the right.
  const seat = (k: number): Seat => (me + k) % n;
  let k = 1;
  if (sides) plates[seat(k++)] = { x: x0 + M, y: midY - ph / 2, w: sideW, h: ph };
  for (let i = 0; i < far; i++) plates[seat(k++)] = { x: w / 2 + (i - (far - 1) / 2) * farStep - farW / 2, y: top, w: farW, h: ph };
  if (sides) plates[seat(k)] = { x: x0 + span - M - sideW, y: midY - ph / 2, w: sideW, h: ph };

  const stageW = span - 2 * M - (sides ? 2 * (sideW + 8) : 2 * 22);
  const stage: Rect = { x: w / 2 - stageW / 2, y: midTop, w: stageW, h: midH };
  const pileW = Math.min(84 * u, (midH - 6) / CARD_RATIO, (stageW - 26 * u) / 2.15);
  const gap = Math.min(pileW * 0.36, 34);
  const deck = { x: w / 2 - gap / 2 - pileW / 2, y: midY };
  const pile = { x: w / 2 + gap / 2 + pileW / 2, y: midY };

  // The route runs through the plates' middles, passing below the piles.
  const left = sides ? x0 + M + sideW / 2 : x0 + M + 9;
  const right = sides ? x0 + span - M - sideW / 2 : x0 + span - M - 9;
  const up = top + ph / 2;
  // Along the upper edge of my plate, so the arrows pass above the hint and not through it.
  const down = mineY + 1;
  const start = x0 + M + mineW / 2;
  const route: Pt[] = [{ x: start, y: down }, { x: left, y: down }, { x: left, y: up }, { x: right, y: up }, { x: right, y: down }, { x: start, y: down }];
  const stops: number[] = [];
  for (let s = 0; s < n; s++) stops[s] = s === me ? 0 : nearest(route, { x: plates[s]!.x + plates[s]!.w / 2, y: plates[s]!.y + ph / 2 });

  return {
    u, compact, plates, stage, deck, pile, pileW, hint, hand, handW, lift, route, stops,
    info: { x: 34, y: 0, w: w - 68, h: INFO_H },
    fits: pileW >= (compact ? 50 : 64) * u && midH >= ph + 4 && farW >= 78 * Math.min(1, u) && hint.w >= 150 * Math.min(1, u) && midH >= pileW * CARD_RATIO + 4 && (!compact || midH >= 84 * u),
  };
}

const dist = (a: Pt, b: Pt) => Math.hypot(a.x - b.x, a.y - b.y);

export function routeLength(route: readonly Pt[]): number {
  let sum = 0;
  for (let i = 1; i < route.length; i++) sum += dist(route[i - 1]!, route[i]!);
  return sum;
}

/** The point at `t` (0..1, wraps) of the route, and the way it runs there (clockwise). */
export function along(route: readonly Pt[], t: number): Pt & { angle: number } {
  let left = (((t % 1) + 1) % 1) * routeLength(route);
  for (let i = 1; i < route.length; i++) {
    const a = route[i - 1]!;
    const b = route[i]!;
    const d = dist(a, b);
    if (left <= d && d > 0) return { x: a.x + ((b.x - a.x) * left) / d, y: a.y + ((b.y - a.y) * left) / d, angle: Math.atan2(b.y - a.y, b.x - a.x) };
    left -= d;
  }
  return { ...route[0]!, angle: 0 };
}

function nearest(route: readonly Pt[], p: Pt): number {
  let best = 0;
  let bestD = Infinity;
  for (let i = 0; i < 400; i++) {
    const d = dist(along(route, i / 400), p);
    if (d < bestD) {
      bestD = d;
      best = i / 400;
    }
  }
  return best;
}

export interface Slot extends Pt {
  w: number;
}

/**
 * My hand: one row while the cards keep a finger's width each, then two (three on a tall screen with very many).
 * Cards are drawn left to right, back row first; `x`, `y` is the middle of the card at rest.
 */
export function handSlots(L: Layout, n: number): Slot[] {
  const W = L.hand.w;
  let w = L.handW;
  let rows = 1;
  const need = 26;
  const per = (r: number) => Math.ceil(n / r);
  const step = (r: number) => Math.min(w * 1.06, (W - w) / Math.max(1, per(r) - 1));
  const most = L.compact ? 2 : 3;
  while (rows < most && step(rows) < need) rows++;
  // Rows behind show the upper part of their cards; smaller cards keep that part readable.
  if (rows > (L.compact ? 1 : 2)) w *= L.compact ? 0.72 : 0.8;
  const ch = w * CARD_RATIO;
  const free = L.hand.h - L.lift - ch;
  const drop = rows > 1 ? Math.min(ch * 0.62, free / (rows - 1)) : 0;
  // A single row where two would fit stands in the middle.
  const bottom = L.hand.y + L.hand.h - ch / 2 - (rows === 1 ? free / 2.4 : 0);
  const out: Slot[] = [];
  for (let r = 0; r < rows; r++) {
    const from = r * per(rows);
    const count = Math.min(per(rows), n - from);
    const s = Math.min(w * 1.06, (W - w) / Math.max(1, count - 1));
    for (let i = 0; i < count; i++) out.push({ x: L.hand.x + W / 2 + (i - (count - 1) / 2) * s, y: bottom - (rows - 1 - r) * drop, w });
  }
  return out;
}
