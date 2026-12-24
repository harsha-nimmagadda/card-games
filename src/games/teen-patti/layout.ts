/** Where everything sits in the courtyard. Pure maths: no canvas, so it can be tested at any size. */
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
  plate: Rect;
  /** Three small cards tucked behind the top of the plate. */
  cards: Rect;
  cardW: number;
  /** Line under the plate: blind or seen, and the last bet. */
  tag: Rect;
}

export interface Layout {
  u: number;
  info: Rect;
  opp: SeatBox[];
  /** Middle of the rangoli: pot and stake. */
  core: Rect;
  /** Outer radius of the full rangoli (it may run under the seats). */
  rangoli: number;
  banner: Rect;
  hand: Rect;
  handW: number;
  handStep: number;
  me: Rect;
  myTag: Rect;
  /** Scale of my own plate and of the text beside my cards: on narrow screens smaller than `u`. */
  mu: number;
  read: Rect;
  fits: boolean;
}

const PLATE_W = 108;
const PLATE_H = 42;
const PEEK = 30;
const TAG_H = 18;
const INFO_H = 26;
export const CARD_STEP = 0.93;

const hit = (a: Rect, b: Rect): boolean => a.x < b.x + b.w && b.x < a.x + a.w && a.y < b.y + b.h && b.y < a.y + a.h;

export function computeLayout(w: number, h: number, players: number, me: Seat): Layout {
  let last!: Layout;
  for (let u = 1.36; u >= 0.56; u -= 0.03) {
    last = attempt(w, h, players, me, u);
    if (last.fits) return last;
  }
  return last;
}

function attempt(w: number, h: number, n: number, me: Seat, u: number): Layout {
  const m = n - 1;
  const pw = PLATE_W * u;
  const ph = PLATE_H * u;
  const unitH = (PEEK + PLATE_H + TAG_H) * u;
  const cols = Math.floor((w - 8) / (pw + 6));
  const coreW = 148 * u;
  const coreH = 92 * u;
  // Two rows: the second one sits left and right of the rangoli.
  const rows = m <= cols ? [m] : [m - 2, 2];
  const two = rows.length === 2;
  let ok = rows[0]! <= cols && (!two || 2 * pw + coreW + 20 <= w);

  const bannerH = 44 * u;
  const handW = Math.min(66 * u, w * 0.175);
  const handStep = handW * 0.8;
  const handH = handW * CARD_RATIO + 8 * u;
  const middle = two ? Math.max(unitH, coreH) : coreH;
  const need = INFO_H + unitH + middle + bannerH + handH + 6;
  const spare = h - need;
  if (spare < 0) ok = false;
  const pad = Math.max(0, spare) / 4;

  const hand = { x: w / 2 - handStep - handW / 2, y: h - handH - 2 - Math.min(pad * 0.4, 12), w: handStep * 2 + handW, h: handH };
  const mw = Math.min(pw * 1.05, hand.x - 14);
  const mu = Math.min(u, mw / (PLATE_W * 0.98));
  const mh = PLATE_H * mu;
  const mePlate = { x: hand.x - 8 - mw, y: hand.y + handH / 2 - mh / 2 - 6 * mu, w: mw, h: mh };
  const readX = hand.x + hand.w + 10;
  const read = { x: readX, y: hand.y, w: Math.min(pw * 1.3, w - readX - 5), h: handH };
  const myTag = { x: mePlate.x - 2, y: mePlate.y + mh, w: mw + 4, h: TAG_H * mu };
  const top = INFO_H + Math.min(pad * 0.4, 16);
  const coreY = top + unitH + (two ? (middle - coreH) / 2 : 0) + pad * 1.1;
  const core = { x: w / 2 - coreW / 2, y: coreY, w: coreW, h: coreH };
  const bw = Math.min(w - 12, 460 * u);
  const below = two ? top + unitH + middle : coreY + coreH;
  const banner = { x: w / 2 - bw / 2, y: below + Math.max(0, hand.y - bannerH - 2 - below) * 0.6, w: bw, h: bannerH };

  const cardW = 34 * u;
  const seatAt = (cx: number, y: number): SeatBox => {
    const cw = cardW * (1 + 2 * CARD_STEP);
    return {
      seat: -1,
      cardW,
      cards: { x: cx - cw / 2, y, w: cw, h: cardW * CARD_RATIO },
      plate: { x: cx - pw / 2, y: y + PEEK * u, w: pw, h: ph },
      tag: { x: cx - pw / 2 - 2, y: y + (PEEK + PLATE_H) * u, w: pw + 4, h: TAG_H * u },
    };
  };
  const block = (o: SeatBox): Rect => ({ x: o.plate.x, y: o.cards.y, w: o.plate.w, h: unitH });
  let opp: SeatBox[] = [];
  const span = Math.min(w - 8, 1.5 * h + pw);
  const at = (c: number, count: number) => w / 2 + ((c + 0.5) / count - 0.5) * span;
  if (two) {
    const y2 = top + unitH + pad * 0.8 + (middle - unitH) / 2;
    const left = seatAt(w / 2 - span / 2 + pw / 2 + 2, y2);
    const right = seatAt(w / 2 + span / 2 - pw / 2 - 2, y2);
    opp = [left, ...Array.from({ length: rows[0]! }, (_, c) => seatAt(at(c, rows[0]!), top)), right];
  } else {
    // One row bends down around the rangoli as far as there is room.
    for (let dip = m > 2 ? 190 * u : 0; ; dip -= 10 * u) {
      const d = Math.max(0, dip);
      const tMin = m % 2 === 0 ? 1 / (m - 1) : 0; // the middle seats stay at the top
      opp = Array.from({ length: m }, (_, c) => {
        const t = m > 1 ? (c / (m - 1)) * 2 - 1 : 0;
        return seatAt(at(c, m), top + d * (t * t - tMin * tMin));
      });
      const others = [core, banner, hand, mePlate, myTag, read];
      const clash = opp.some((o, i) => others.some((r) => hit(block(o), r)) || opp.some((q, j) => j > i && hit(block(o), block(q))));
      if (!clash || d === 0) break;
    }
  }
  // Seat order runs clockwise: up the left side, across the top, down the right.
  opp.forEach((o, i) => (o.seat = (me + 1 + i) % n));

  return {
    u,
    info: { x: 0, y: 0, w, h: INFO_H },
    opp,
    core,
    rangoli: Math.max(110 * u, Math.min(w * 0.5, (hand.y - INFO_H) * 0.52)),
    banner,
    hand,
    handW,
    handStep,
    me: mePlate,
    myTag,
    mu,
    read,
    fits: ok,
  };
}
