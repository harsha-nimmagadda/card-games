/** Where everything sits on the Hold'em table. Pure maths: no canvas, so it can be tested at any size. */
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
  /** Two small cards tucked behind the top of the plate. */
  cards: Rect;
  cardW: number;
  /** Line under the plate: last action, winnings or shown hand. */
  tag: Rect;
}

export interface Layout {
  u: number;
  info: Rect;
  opp: SeatBox[];
  pot: { x: number; y: number };
  potBox: Rect;
  board: Rect;
  boardW: number;
  gap: number;
  banner: Rect;
  hand: Rect;
  handW: number;
  me: Rect;
  /** My bet, over my cards. */
  myTag: Rect;
  read: Rect;
  table: Rect;
  fits: boolean;
}

const PLATE_W = 106;
const PLATE_H = 40;
const PEEK = 27;
const TAG_H = 18;
const INFO_H = 26;

export function computeLayout(w: number, h: number, players: number, me: Seat): Layout {
  let last!: Layout;
  for (let u = 1.7; u >= 0.6; u -= 0.03) {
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
  // Two rows leave the middle of the second row free for the pot.
  const rows = m <= cols ? [m] : [Math.ceil(m / 2), Math.floor(m / 2)];
  const twoRows = rows.length === 2;
  let ok = rows[0]! <= cols && (!twoRows || rows[1]! * pw + 100 * u <= w - 8);

  const potH = 26 * u;
  const bannerH = 34 * u;
  const handW = Math.min(64 * u, w * 0.2);
  const handH = handW * CARD_RATIO + 8 * u;
  const gap = Math.max(3, 5 * u);
  const boardW = Math.min(68 * u, (w - 46 - 4 * gap) / 5);
  const boardH = boardW * CARD_RATIO;

  const need = INFO_H + rows.length * unitH + (twoRows ? 0 : potH) + boardH + 12 * u + bannerH + handH + 6;
  const spare = h - need;
  if (spare < 0) ok = false;
  const pad = Math.max(0, spare) / 4;

  // Seats. With room to spare, one row bends around the top of the table.
  const opp: SeatBox[] = [];
  const cardW = 31 * u;
  let k = 1;
  rows.forEach((count, r) => {
    const top = INFO_H + r * unitH + Math.min(pad * 0.4, 14);
    const dip = twoRows ? 0 : Math.min(pad * 1.5, 70 * u);
    const tMin = count % 2 === 0 ? 1 / (count - 1) : 0; // the middle seats stay at the top
    for (let c = 0; c < count; c++) {
      const span = Math.min(w - 8, (twoRows ? 1.7 : 1.45) * h + pw);
      let cx = w / 2 + ((c + 0.5) / count - 0.5) * span;
      if (twoRows && r === 1) cx = c === 0 ? w / 2 - span / 2 + pw / 2 + 4 : w / 2 + span / 2 - pw / 2 - 4;
      const t = count > 1 ? (c / (count - 1)) * 2 - 1 : 0;
      const y = top + (count > 2 ? dip * (t * t - tMin * tMin) : 0);
      opp.push({
        seat: -1,
        cardW,
        cards: { x: cx - cardW * 0.98, y, w: cardW * 1.96, h: cardW * CARD_RATIO },
        plate: { x: cx - pw / 2, y: y + PEEK * u, w: pw, h: ph },
        tag: { x: cx - pw / 2 - 2, y: y + (PEEK + PLATE_H) * u, w: pw + 4, h: TAG_H * u },
      });
    }
  });
  // Seat order runs clockwise: up the left side, across the top, down the right.
  const order = twoRows ? [...(rows[1] ? [rows[0]!] : []), ...Array.from({ length: rows[0]! }, (_, i) => i), ...(rows[1]! > 1 ? [rows[0]! + 1] : [])] : opp.map((_, i) => i);
  for (const i of order) opp[i]!.seat = (me + k++) % n;

  const seatsBottom = INFO_H + rows.length * unitH + Math.min(pad * 0.4, 14);
  const potY = twoRows ? seatsBottom - unitH / 2 + 6 * u : seatsBottom + potH / 2 + pad * 0.6;
  // The pot line may be as wide as the seats beside it allow.
  let potHalf = twoRows ? w / 2 - pw - 12 : Math.min(130 * u, w / 2 - 6);
  if (!twoRows) for (const o of opp) if (o.tag.y + o.tag.h > potY - potH / 2) potHalf = Math.min(potHalf, Math.abs(o.plate.x + pw / 2 - w / 2) - pw / 2 - 6);
  const boardY = twoRows ? seatsBottom + 6 * u + pad : potY + potH / 2 + 6 * u + pad * 0.6;
  const bw = 5 * boardW + 4 * gap;
  const board = { x: w / 2 - bw / 2, y: boardY, w: bw, h: boardH };
  const banner = { x: 6, y: boardY + boardH + 5 * u, w: w - 12, h: bannerH };

  const hand = { x: w / 2 - handW * 0.98, y: h - handH - 2, w: handW * 1.96, h: handH };
  const side = hand.x - 14;
  const mw = Math.min(pw * 1.05, side);
  const mePlate = { x: hand.x - 8 - mw, y: hand.y + handH / 2 - ph / 2 + 2 * u, w: mw, h: ph };
  const readX = hand.x + hand.w + 8;
  return {
    u,
    info: { x: 0, y: 0, w, h: INFO_H },
    opp,
    pot: { x: w / 2, y: potY },
    potBox: { x: w / 2 - potHalf, y: potY - potH / 2, w: potHalf * 2, h: potH },
    board,
    boardW,
    gap,
    banner,
    hand,
    handW,
    me: mePlate,
    myTag: { x: mePlate.x, y: mePlate.y - TAG_H * u - 2, w: mePlate.w, h: TAG_H * u },
    read: { x: readX, y: hand.y, w: Math.min(pw * 1.3, w - readX - 6), h: handH },
    table: { x: 4, y: INFO_H + PEEK * u * 0.8, w: w - 8, h: h - INFO_H - PEEK * u * 0.8 - 14 * u },
    fits: ok && boardW >= 34,
  };
}
