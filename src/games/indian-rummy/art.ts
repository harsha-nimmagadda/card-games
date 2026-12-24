/** Everything painted for Sleeper Class Rummy: the deck, the compartment, name tags, tickets and labels. */
import { isJoker, isRed, type Card, type Suit } from '../../cards/deck';
import { CARD_RATIO, drawCustomCard, drawSuit, paintBlank, roundRect, type CardOpts, type TableSkin } from '../../cards/render';
import type { GroupKind } from './melds';
import type { Box, TableLayout } from './layout';

export const DISPLAY = "Khand, 'Arial Narrow', sans-serif";
export const TEXT = 'Sanchez, Georgia, serif';

export const C = {
  berth: '#2c5d8a',
  berthDark: '#1f4566',
  wall: '#e9dcc0',
  wood: '#7f442a',
  woodDark: '#69361f',
  woodEdge: '#c98d5b',
  ticket: '#f4c95d',
  paper: '#fff8e6',
  red: '#8f2d24',
  green: '#3f7d3a',
  ink: '#3a2110',
  cream: '#fff3d6',
  steel: '#5c6670',
} as const;

const TAU = Math.PI * 2;

// ---------------------------------------------------------------- deck

const SUITS: Record<Suit, string> = { S: '#1b2a3a', H: '#b3241b', D: '#c2540a', C: '#2a6130' };

/** Card back: a carriage wheel on station red, with a gold ticket border. */
function paintBack(g: CanvasRenderingContext2D, w: number, h: number): void {
  paintBlank(g, w, h, C.red);
  g.strokeStyle = C.ticket;
  g.lineWidth = Math.max(1, w * 0.022);
  roundRect(g, w * 0.07, w * 0.07, w * 0.86, h - w * 0.14, w * 0.05);
  g.stroke();
  g.lineWidth = Math.max(0.6, w * 0.012);
  roundRect(g, w * 0.12, w * 0.12, w * 0.76, h - w * 0.24, w * 0.03);
  g.stroke();
  // sleepers above and below, wheel in the middle
  g.beginPath();
  for (const y of [0.17, 0.215, 0.26, 0.74, 0.785, 0.83]) {
    g.moveTo(w * 0.24, h * y);
    g.lineTo(w * 0.76, h * y);
  }
  for (const x of [0.34, 0.66]) {
    g.moveTo(w * x, h * 0.145);
    g.lineTo(w * x, h * 0.285);
    g.moveTo(w * x, h * 0.715);
    g.lineTo(w * x, h * 0.855);
  }
  g.stroke();
  const r = w * 0.25;
  g.lineWidth = Math.max(1, w * 0.035);
  g.beginPath();
  g.arc(w / 2, h / 2, r, 0, TAU);
  g.stroke();
  g.lineWidth = Math.max(0.7, w * 0.018);
  g.beginPath();
  for (let i = 0; i < 8; i++) {
    const a = (i * TAU) / 8;
    g.moveTo(w / 2, h / 2);
    g.lineTo(w / 2 + Math.cos(a) * r, h / 2 + Math.sin(a) * r);
  }
  g.stroke();
  g.fillStyle = C.ticket;
  g.beginPath();
  g.arc(w / 2, h / 2, w * 0.065, 0, TAU);
  g.fill();
}

/** Fellow passengers: J the tea seller, Q the lady by the window, K the station master. */
function paintCourt(g: CanvasRenderingContext2D, rank: 11 | 12 | 13, _suit: Suit, w: number, h: number, color: string): void {
  const x = w * 0.37;
  const y = w * 0.1;
  const pw = w * 0.54;
  const ph = h - w * 0.2;
  g.save();
  roundRect(g, x, y, pw, ph, w * 0.05);
  g.fillStyle = rank === 13 ? '#f4d98c' : rank === 12 ? '#cfe3ea' : '#f0dcc0';
  g.fill();
  g.clip();
  const u = pw / 100; // panel units: 100 wide
  g.translate(x, y + ph);
  g.scale(u, u);
  const top = -ph / u;
  // window bars behind the passenger
  g.strokeStyle = 'rgba(92,102,112,.35)';
  g.lineWidth = 4;
  g.beginPath();
  for (let k = 1; k < 4; k++) {
    g.moveTo(0, top + k * 24);
    g.lineTo(100, top + k * 24);
  }
  g.stroke();
  const ellipse = (cx: number, cy: number, rx: number, ry: number, fill: string) => {
    g.beginPath();
    g.ellipse(cx, cy, rx, ry, 0, 0, TAU);
    g.fillStyle = fill;
    g.fill();
  };
  const shape = (fill: string, d: string) => {
    g.fillStyle = fill;
    g.fill(new Path2D(d));
  };
  const skin = rank === 12 ? '#c98a5a' : '#a9683f';
  const dark = '#2a1a12';
  if (rank === 12) {
    shape(color, 'M50 -142 C86 -142 90 -108 86 -70 C100 -56 106 -30 106 0 L-6 0 C-6 -30 0 -56 14 -70 C10 -108 14 -142 50 -142Z');
    ellipse(50, -96, 24, 30, skin);
    shape(dark, 'M50 -128 C32 -128 24 -112 25 -94 C32 -108 42 -114 50 -122 C58 -114 68 -108 75 -94 C76 -112 68 -128 50 -128Z');
    ellipse(50, -108, 3.6, 3.6, C.red);
    ellipse(27, -84, 4, 6, C.ticket);
    ellipse(73, -84, 4, 6, C.ticket);
    shape(skin, 'M40 -72 H60 V-52 H40Z');
    g.strokeStyle = C.ticket;
    g.lineWidth = 5;
    g.beginPath();
    g.arc(50, -60, 20, 0.25, Math.PI - 0.25);
    g.stroke();
    g.beginPath();
    g.moveTo(14, -70);
    g.quadraticCurveTo(22, -30, 78, 0);
    g.stroke();
  } else {
    const coat = rank === 13 ? '#22384d' : '#f7f0dd';
    shape(coat, 'M50 -66 C84 -66 104 -46 106 0 L-6 0 C-4 -46 16 -66 50 -66Z');
    shape(skin, 'M39 -80 H61 V-58 L50 -48 L39 -58Z');
    ellipse(50, -96, 24, 28, skin);
    if (rank === 13) {
      shape('#f7f0dd', 'M18 -118 C18 -146 82 -146 82 -118Z');
      shape(dark, 'M20 -122 H80 V-111 H20Z M18 -111 C34 -103 66 -103 82 -111 L78 -104 C62 -98 38 -98 22 -104Z');
      ellipse(50, -120, 6, 6, C.ticket);
      shape(dark, 'M50 -86 C40 -92 28 -88 24 -78 C34 -78 44 -78 50 -82 C56 -78 66 -78 76 -78 C72 -88 60 -92 50 -86Z');
      for (const by of [-38, -20]) {
        ellipse(42, by, 4, 4, C.ticket);
        ellipse(58, by, 4, 4, C.ticket);
      }
      shape(color, 'M44 -56 L50 -48 L56 -56 L54 0 L46 0Z');
    } else {
      shape(color, 'M22 -106 C20 -140 50 -146 62 -138 C84 -136 82 -114 78 -106 C60 -116 40 -116 22 -106Z');
      shape(color, 'M24 -64 L38 -68 L50 -44 L62 -68 L76 -64 L56 -26 H44Z');
      shape(dark, 'M38 -83 C44 -76 56 -76 62 -83 C58 -72 42 -72 38 -83Z');
      // a kettle, held up
      shape('#8f9aa3', 'M58 -30 C58 -46 90 -46 90 -30 V-10 H58Z M88 -26 L102 -38 L104 -32 L90 -16Z');
      g.strokeStyle = '#8f9aa3';
      g.lineWidth = 4;
      g.beginPath();
      g.arc(74, -40, 13, Math.PI, 0);
      g.stroke();
    }
    ellipse(41, -98, 2.8, 3.2, dark);
    ellipse(59, -98, 2.8, 3.2, dark);
  }
  if (rank === 12) {
    ellipse(41, -96, 2.8, 3.4, dark);
    ellipse(59, -96, 2.8, 3.4, dark);
    shape(C.red, 'M43 -81 C47 -78 53 -78 57 -81 C54 -74 46 -74 43 -81Z');
  }
  g.restore();
  g.lineWidth = Math.max(1, w * 0.018);
  g.strokeStyle = color;
  roundRect(g, x, y, pw, ph, w * 0.05);
  g.stroke();
}

export const SKIN: TableSkin = {
  id: 'sleeper-class',
  face: C.paper,
  edge: 'rgba(58,33,16,.55)',
  radius: 0.09,
  suits: SUITS,
  rankFont: DISPLAY,
  font: DISPLAY,
  text: C.cream,
  accent: C.ticket,
  plate: C.paper,
  plateLine: C.woodEdge,
  plateInk: C.ink,
  halo: 'rgba(58,28,14,.7)',
  court: paintCourt,
  back: paintBack,
};

function star(g: CanvasRenderingContext2D, cx: number, cy: number, r: number, fill: string, line: string): void {
  g.beginPath();
  for (let i = 0; i < 10; i++) {
    const a = -Math.PI / 2 + (i * Math.PI) / 5;
    const rad = i % 2 ? r * 0.46 : r;
    g.lineTo(cx + Math.cos(a) * rad, cy + Math.sin(a) * rad);
  }
  g.closePath();
  g.fillStyle = fill;
  g.fill();
  g.lineWidth = Math.max(0.6, r * 0.16);
  g.strokeStyle = line;
  g.stroke();
}

function chaiGlass(g: CanvasRenderingContext2D, x: number, y: number, w: number, h: number): void {
  const side = (t: number) => w * 0.13 * t; // the glass narrows towards the foot
  const quad = (t0: number, t1: number, inset: number, fill: string) => {
    g.beginPath();
    g.moveTo(x + side(t0) + inset, y + h * t0);
    g.lineTo(x + w - side(t0) - inset, y + h * t0);
    g.lineTo(x + w - side(t1) - inset, y + h * t1);
    g.lineTo(x + side(t1) + inset, y + h * t1);
    g.closePath();
    g.fillStyle = fill;
    g.fill();
  };
  quad(0, 1, 0, 'rgba(255,255,255,.42)');
  quad(0.2, 0.94, w * 0.07, '#a85f2c');
  quad(0.2, 0.29, w * 0.07, '#d79b62');
  g.strokeStyle = 'rgba(255,255,255,.7)';
  g.lineWidth = Math.max(1, w * 0.03);
  g.beginPath();
  for (const k of [0.32, 0.5, 0.68]) {
    g.moveTo(x + w * k, y + h * 0.34);
    g.lineTo(x + w * (0.5 + (k - 0.5) * 0.8), y + h * 0.9);
  }
  g.stroke();
}

/**
 * The whole face. Cards overlap in the hand, so rank, suit and the joker star sit in the left strip that stays visible,
 * and they are large; there is no second index because these cards are never upside down.
 */
function paintFace(g: CanvasRenderingContext2D, card: Card, wild: boolean, w: number, h: number): void {
  paintBlank(g, w, h);
  g.textAlign = 'center';
  g.textBaseline = 'alphabetic';
  if (isJoker(card)) {
    const ink = isRed(card) ? SUITS.H : SUITS.S;
    g.fillStyle = ink;
    g.font = `700 ${w * 0.25}px ${DISPLAY}`;
    [...'JOKER'].forEach((ch, i) => g.fillText(ch, w * 0.18, h * 0.19 + i * w * 0.215));
    chaiGlass(g, w * 0.42, h * 0.38, w * 0.44, h * 0.46);
    star(g, w * 0.64, h * 0.21, w * 0.14, C.ticket, ink);
    return;
  }
  const suit = card[1] as Suit;
  const color = SUITS[suit];
  if (wild) {
    // wild rank: a ticket-yellow strip down the left edge, plus the star
    g.save();
    roundRect(g, 1, 1, w - 2, h - 2, w * 0.08);
    g.clip();
    g.fillStyle = '#ffdf85';
    g.fillRect(0, 0, w * 0.345, h);
    g.restore();
  }
  const label = card[0] === 'T' ? '10' : card[0]!;
  g.fillStyle = color;
  g.font = `700 ${w * 0.44}px ${DISPLAY}`;
  g.fillText(label, w * 0.18, w * 0.38, w * 0.31);
  drawSuit(g, suit, w * 0.18, w * 0.56, w * 0.25, color);
  if (wild) star(g, w * 0.18, h - w * 0.24, w * 0.13, C.ticket, C.ink);
  const rank = 'A23456789TJQK'.indexOf(card[0]!) + 1;
  if (rank >= 11) return paintCourt(g, rank as 11 | 12 | 13, suit, w, h, color);
  if (rank === 1) {
    g.strokeStyle = color;
    g.lineWidth = Math.max(0.8, w * 0.016);
    g.beginPath();
    g.arc(w * 0.64, h * 0.56, w * 0.27, 0, TAU);
    g.stroke();
    drawSuit(g, suit, w * 0.64, h * 0.56, w * 0.34, color);
    return;
  }
  drawSuit(g, suit, w * 0.64, h * 0.6, w * 0.46, color);
}

export function drawFace(g: CanvasRenderingContext2D, card: Card, wild: boolean, x: number, y: number, w: number, o: CardOpts = {}): void {
  drawCustomCard(g, `${card}${wild ? '*' : ''}`, (c, cw, ch) => paintFace(c, card, wild, cw, ch), x, y, w, o);
}

// ---------------------------------------------------------------- text

/** Text with suit signs drawn as shapes (some phones turn the characters into emoji). Returns the width. */
export function suitText(
  g: CanvasRenderingContext2D,
  text: string,
  x: number,
  y: number,
  o: { size: number; color: string; weight?: number; font?: string; align?: 'left' | 'center' | 'right'; suitColors?: boolean },
): number {
  g.save();
  g.font = `${o.weight ?? 700} ${o.size}px ${o.font ?? DISPLAY}`;
  g.textBaseline = 'middle';
  g.textAlign = 'left';
  const parts = text.split(/([♠♥♦♣])/);
  const suitW = o.size * 0.78;
  const widths = parts.map((p) => (/^[♠♥♦♣]$/.test(p) ? suitW : g.measureText(p).width));
  const total = widths.reduce((a, b) => a + b, 0);
  let cx = o.align === 'center' ? x - total / 2 : o.align === 'right' ? x - total : x;
  parts.forEach((p, i) => {
    const s = '♠♥♦♣'.indexOf(p);
    if (p.length === 1 && s >= 0) {
      const suit = 'SHDC'[s] as Suit;
      drawSuit(g, suit, cx + suitW / 2, y - o.size * 0.04, o.size * 0.68, o.suitColors ? SUITS[suit] : o.color);
    } else if (p) {
      g.fillStyle = o.color;
      g.fillText(p, cx, y);
    }
    cx += widths[i]!;
  });
  g.restore();
  return total;
}

export function textWidth(g: CanvasRenderingContext2D, text: string, size: number, weight = 700, font = DISPLAY): number {
  g.save();
  g.font = `${weight} ${size}px ${font}`;
  const suits = text.replace(/[^♠♥♦♣]/g, '').length;
  const w = g.measureText(text.replace(/[♠♥♦♣]/g, '')).width + suits * size * 0.78;
  g.restore();
  return w;
}

/** The longest wording that fits, or the shortest one. */
export function fitting(g: CanvasRenderingContext2D, options: readonly string[], maxW: number, size: number, weight = 700, font = DISPLAY): string {
  return options.find((t) => textWidth(g, t, size, weight, font) <= maxW) ?? options[options.length - 1]!;
}

export function clip(g: CanvasRenderingContext2D, text: string, maxW: number, size: number, weight = 700): string {
  if (textWidth(g, text, size, weight) <= maxW) return text;
  let t = text;
  while (t.length > 1 && textWidth(g, `${t}…`, size, weight) > maxW) t = t.slice(0, -1);
  return `${t.trimEnd()}…`;
}

/** Splits text into at most `max` lines of width `w`. */
export function wrap(g: CanvasRenderingContext2D, text: string, w: number, size: number, max: number, font = TEXT, weight = 400): string[] {
  const lines: string[] = [];
  let line = '';
  for (const word of text.split(' ')) {
    const next = line ? `${line} ${word}` : word;
    if (line && lines.length < max - 1 && textWidth(g, next, size, weight, font) > w) {
      lines.push(line);
      line = word;
    } else line = next;
  }
  return [...lines, line];
}

// ---------------------------------------------------------------- the compartment (static layer)

/** Wall, berths, window frame (the pane itself is left transparent) and the folding table. */
export function paintCompartment(g: CanvasRenderingContext2D, w: number, h: number, l: TableLayout): void {
  const wallH = l.table.y + 8;
  g.fillStyle = C.wall;
  g.fillRect(0, 0, w, wallH);
  g.strokeStyle = 'rgba(143,45,36,.16)';
  g.lineWidth = 1;
  g.beginPath();
  for (let x = 22; x < w; x += 44) {
    g.moveTo(x, 0);
    g.lineTo(x, wallH);
  }
  g.stroke();
  // berth seats either side of the table
  g.fillStyle = C.berth;
  g.fillRect(0, wallH - 14, w, h - wallH + 14);
  g.fillStyle = C.berthDark;
  g.fillRect(0, wallH - 14, w, 5);
  g.strokeStyle = 'rgba(255,255,255,.13)';
  g.setLineDash([5, 5]);
  g.beginPath();
  g.moveTo(0, wallH - 4);
  g.lineTo(w, wallH - 4);
  g.stroke();
  g.setLineDash([]);

  if (l.kind === 'wide') {
    // upper-berth ladders and coat hooks in the free wall beside the window
    for (const x of [l.win.x / 2, w - l.win.x / 2]) {
      const top = l.win.y + 52;
      const bottom = wallH - 14;
      if (l.win.x < 130 || bottom - top < 50) continue;
      g.strokeStyle = '#9aa4ad';
      g.lineWidth = 5;
      g.beginPath();
      for (const dx of [-24, 24]) {
        g.moveTo(x + dx, top);
        g.lineTo(x + dx, bottom);
      }
      for (let y = top + 16; y < bottom - 6; y += 28) {
        g.moveTo(x - 24, y);
        g.lineTo(x + 24, y);
      }
      g.stroke();
    }
  }

  // window
  const b = l.win;
  const r = Math.min(14, b.h * 0.2);
  g.save();
  g.globalCompositeOperation = 'destination-out';
  roundRect(g, b.x, b.y, b.w, b.h, r);
  g.fill();
  g.restore();
  g.strokeStyle = C.steel;
  g.lineWidth = l.kind === 'wide' ? 4 : 2.5;
  g.beginPath();
  const bars = l.kind === 'wide' ? 4 : 3;
  for (let i = 1; i <= bars; i++) {
    const y = b.y + (b.h * i) / (bars + 1);
    g.moveTo(b.x, y);
    g.lineTo(b.x + b.w, y);
  }
  g.stroke();
  g.lineWidth = l.kind === 'wide' ? 9 : 5;
  roundRect(g, b.x, b.y, b.w, b.h, r);
  g.stroke();
  g.lineWidth = 1.5;
  g.strokeStyle = 'rgba(255,255,255,.35)';
  roundRect(g, b.x - 1.5, b.y - 1.5, b.w + 3, b.h + 3, r + 1);
  g.stroke();

  // folding table
  const t = l.table;
  roundRect(g, t.x + 2, t.y + 5, t.w, t.h, 14);
  g.fillStyle = 'rgba(0,0,0,.3)';
  g.fill();
  g.save();
  roundRect(g, t.x, t.y, t.w, t.h, 14);
  g.clip();
  const grad = g.createLinearGradient(0, t.y, 0, t.y + t.h);
  grad.addColorStop(0, '#8d4d30');
  grad.addColorStop(1, C.woodDark);
  g.fillStyle = grad;
  g.fillRect(t.x, t.y, t.w, t.h);
  g.strokeStyle = 'rgba(48,22,10,.2)';
  let seed = 7;
  const rnd = () => (seed = (seed * 16807) % 2147483647) / 2147483647;
  for (let y = t.y + 6; y < t.y + t.h; y += 7 + rnd() * 9) {
    g.lineWidth = 0.7 + rnd() * 1.3;
    const bend = (rnd() - 0.5) * 14;
    g.beginPath();
    g.moveTo(t.x, y);
    g.bezierCurveTo(t.x + t.w * 0.3, y + bend, t.x + t.w * 0.7, y - bend, t.x + t.w, y + bend * 0.3);
    g.stroke();
  }
  g.restore();
  g.lineWidth = 3;
  g.strokeStyle = C.woodEdge;
  roundRect(g, t.x + 1, t.y + 1, t.w - 2, t.h - 2, 13);
  g.stroke();
  if (l.chai) {
    g.fillStyle = 'rgba(0,0,0,.25)';
    g.beginPath();
    g.ellipse(l.chai.x + l.chai.w / 2 + 3, l.chai.y + l.chai.h, l.chai.w * 0.46, 7, 0, 0, TAU);
    g.fill();
    chaiGlass(g, l.chai.x, l.chai.y, l.chai.w, l.chai.h);
  }
}

// ---------------------------------------------------------------- tags, labels, tickets

/** Ticket outline with a row of punched notches down the left edge. */
export function ticketShape(g: CanvasRenderingContext2D, b: Box, fill: string): void {
  g.fillStyle = 'rgba(0,0,0,.25)';
  g.fillRect(b.x + 2, b.y + 3, b.w, b.h);
  g.beginPath();
  g.moveTo(b.x, b.y);
  g.lineTo(b.x + b.w, b.y);
  g.lineTo(b.x + b.w, b.y + b.h);
  g.lineTo(b.x, b.y + b.h);
  const n = Math.max(2, Math.floor(b.h / 9));
  const s = b.h / n;
  for (let i = n - 1; i >= 0; i--) g.arc(b.x, b.y + (i + 0.5) * s, s * 0.26, Math.PI / 2, -Math.PI / 2, true);
  g.closePath();
  g.fillStyle = fill;
  g.fill();
}

export interface NameTag {
  name: string;
  color: string;
  /** Points line, longest wording first. */
  sub: string[];
  active: boolean;
  /** Not in this deal any more. */
  out: boolean;
  /** 0..1 of the turn time left. */
  timer?: number;
}

/** A reservation-chart name tag. The player in turn is ticket yellow with an arrow; a player who left is hatched. */
export function drawNameTag(g: CanvasRenderingContext2D, b: Box, t: NameTag): void {
  g.save();
  roundRect(g, b.x + 1, b.y + 2, b.w, b.h, 5);
  g.fillStyle = 'rgba(0,0,0,.28)';
  g.fill();
  roundRect(g, b.x, b.y, b.w, b.h, 5);
  g.fillStyle = t.active ? C.ticket : t.out ? '#cdbf9f' : C.paper;
  g.fill();
  g.save();
  g.clip();
  g.fillStyle = t.color;
  g.fillRect(b.x, b.y, 5, b.h);
  if (t.out) {
    g.strokeStyle = 'rgba(58,33,16,.14)';
    g.lineWidth = 2;
    g.beginPath();
    for (let x = b.x - b.h; x < b.x + b.w; x += 8) {
      g.moveTo(x, b.y + b.h);
      g.lineTo(x + b.h, b.y);
    }
    g.stroke();
  }
  if (t.timer !== undefined) {
    g.fillStyle = 'rgba(58,33,16,.25)';
    g.fillRect(b.x + 5, b.y + b.h - 4, b.w - 5, 4);
    g.fillStyle = t.timer < 0.25 ? '#c0271c' : C.green;
    g.fillRect(b.x + 5, b.y + b.h - 4, (b.w - 5) * Math.max(0, t.timer), 4);
  }
  g.restore();
  g.lineWidth = t.active ? 2.5 : 1;
  g.strokeStyle = t.active ? C.cream : C.ink;
  roundRect(g, b.x, b.y, b.w, b.h, 5);
  g.stroke();
  const big = b.w >= 110;
  const size = big ? 17 : 15;
  let x = b.x + 10;
  const nameY = b.y + b.h * 0.33;
  if (t.active) {
    g.fillStyle = C.red;
    g.beginPath();
    g.moveTo(x, nameY - 5.5);
    g.lineTo(x + 7, nameY - 1);
    g.lineTo(x, nameY + 3.5);
    g.fill();
    x += 10;
  }
  const ink = t.out ? 'rgba(58,33,16,.72)' : C.ink;
  suitText(g, clip(g, t.name, b.x + b.w - x - 4, size), x, nameY, { size, color: ink });
  const subSize = big ? 14 : 13;
  suitText(g, fitting(g, t.sub, b.w - 14, subSize, 500), b.x + 10, b.y + b.h * 0.71, { size: subSize, weight: 500, color: ink });
  g.restore();
}

const LABEL: Record<GroupKind, { bg: string; fg: string; tray: string; line: string }> = {
  pure: { bg: '#2f6b2b', fg: '#ffffff', tray: 'rgba(94,170,80,.32)', line: '#a9dc93' },
  sequence: { bg: C.ticket, fg: C.ink, tray: 'rgba(244,201,93,.26)', line: C.ticket },
  set: { bg: C.ticket, fg: C.ink, tray: 'rgba(244,201,93,.26)', line: C.ticket },
  invalid: { bg: 'rgba(48,22,10,.82)', fg: C.cream, tray: 'rgba(48,22,10,.2)', line: 'rgba(255,243,214,.38)' },
};

/** The mat under a group: solid edge once it counts, dashed while it does not. */
export function drawTray(g: CanvasRenderingContext2D, b: Box, kind: GroupKind): void {
  const s = LABEL[kind];
  g.save();
  roundRect(g, b.x, b.y, b.w, b.h, 8);
  g.fillStyle = s.tray;
  g.fill();
  if (kind === 'invalid') g.setLineDash([4, 4]);
  g.lineWidth = kind === 'invalid' ? 1 : 2;
  g.strokeStyle = s.line;
  g.stroke();
  g.restore();
}

/** Two short lines under a group: what it is (with a tick once it counts) and why. `k` = scale. */
export function drawGroupLabel(g: CanvasRenderingContext2D, cx: number, y: number, maxW: number, kind: GroupKind, title: readonly string[], detail: readonly string[], k = 1): void {
  const s = LABEL[kind];
  const ok = kind !== 'invalid';
  const size = 13 * k;
  const tick = ok ? 11 * k : 0;
  const text = fitting(g, title, maxW - 10 - tick, size);
  const tw = textWidth(g, text, size);
  const w = Math.min(maxW, tw + tick + 10);
  g.save();
  roundRect(g, cx - w / 2, y, w, 15 * k, 4);
  g.fillStyle = s.bg;
  g.fill();
  if (ok) {
    const x = cx - (tw + tick) / 2;
    g.strokeStyle = s.fg;
    g.lineWidth = 2;
    g.beginPath();
    g.moveTo(x, y + 7.5 * k);
    g.lineTo(x + 3 * k, y + 11 * k);
    g.lineTo(x + 8 * k, y + 4 * k);
    g.stroke();
  }
  g.restore();
  suitText(g, text, cx + tick / 2, y + 8 * k, { size, color: s.fg, align: 'center' });
  suitText(g, fitting(g, detail, maxW, 12 * k, 500), cx, y + 22 * k, { size: 12 * k, weight: 500, color: C.cream, align: 'center' });
}

/** Small dark label centred on x, top edge at y. */
export function drawLabel(g: CanvasRenderingContext2D, text: string, cx: number, y: number, o: { size?: number; bg?: string; fg?: string; maxW?: number } = {}): void {
  const size = o.size ?? 13;
  const t = o.maxW ? clip(g, text, o.maxW - 10, size) : text;
  const w = textWidth(g, t, size) + 10;
  const h = size + 3;
  roundRect(g, cx - w / 2, y, w, h, 4);
  g.fillStyle = o.bg ?? 'rgba(48,22,10,.85)';
  g.fill();
  suitText(g, t, cx, y + h / 2 + 0.5, { size, color: o.fg ?? C.cream, align: 'center' });
}

/** A punched hole (done) or an empty ring (still to do). */
export function drawPunch(g: CanvasRenderingContext2D, x: number, y: number, done: boolean): void {
  g.save();
  g.beginPath();
  g.arc(x, y, 6, 0, TAU);
  if (done) {
    g.fillStyle = '#2f6b2b';
    g.fill();
    g.strokeStyle = '#fff';
    g.lineWidth = 1.8;
    g.beginPath();
    g.moveTo(x - 3, y);
    g.lineTo(x - 0.8, y + 2.6);
    g.lineTo(x + 3.2, y - 2.6);
    g.stroke();
  } else {
    g.strokeStyle = 'rgba(58,33,16,.6)';
    g.lineWidth = 1.5;
    g.setLineDash([2.5, 2]);
    g.stroke();
  }
  g.restore();
}

/** Outline around a pile that may be used now. */
export function drawPileRing(g: CanvasRenderingContext2D, x: number, y: number, w: number, strong: boolean): void {
  const h = w * CARD_RATIO;
  g.save();
  roundRect(g, x - w / 2 - 5, y - h / 2 - 5, w + 10, h + 10, w * 0.12);
  g.lineWidth = strong ? 5 : 3;
  g.strokeStyle = C.ticket;
  g.stroke();
  g.restore();
}

/** Closed padlock, for a card that may not be used. */
export function drawLock(g: CanvasRenderingContext2D, x: number, y: number, s: number): void {
  g.save();
  g.translate(x, y);
  g.beginPath();
  g.arc(0, 0, s, 0, TAU);
  g.fillStyle = C.red;
  g.fill();
  g.strokeStyle = '#fff';
  g.lineWidth = Math.max(1.2, s * 0.17);
  g.beginPath();
  g.arc(0, -s * 0.12, s * 0.28, Math.PI, 0);
  g.stroke();
  g.fillStyle = '#fff';
  g.fillRect(-s * 0.42, -s * 0.12, s * 0.84, s * 0.6);
  g.restore();
}
