/** Eights Parade artwork: a street parade printed in four inks. Everything is drawn here. */
import { CARD_RATIO, paintBlank, roundRect, type TableSkin } from '../../cards/render';
import { COLOR_META, cardColor, cardValue, type CECard, type CardColor } from './cards';
import { along, INFO_H, type Layout, type Rect } from './layout';

export const C = {
  paper: '#fff6e0',
  white: '#fffdf5',
  ink: '#1f1a3d',
  dim: '#5b5478',
  coral: COLOR_META.R.hex,
  amber: COLOR_META.Y.hex,
  teal: COLOR_META.G.hex,
  violet: COLOR_META.B.hex,
};
export const TITLE = "'Bowlby One', 'Arial Black', sans-serif";
export const UI = "'Fredoka', 'Trebuchet MS', sans-serif";
export const INKS: readonly CardColor[] = ['R', 'Y', 'G', 'B'];

// ---------------------------------------------------------------- the four shapes

/** Path of a colour's shape, `s` high, centred on (x, y). */
export function shapePath(g: CanvasRenderingContext2D, c: CardColor, x: number, y: number, s: number): void {
  const r = s / 2;
  g.beginPath();
  if (c === 'R') {
    g.moveTo(x, y - r);
    g.lineTo(x + r * 1.1, y + r * 0.92);
    g.lineTo(x - r * 1.1, y + r * 0.92);
    g.closePath();
  } else if (c === 'Y') g.arc(x, y, r, 0, Math.PI * 2);
  else if (c === 'G') g.rect(x - r * 0.9, y - r * 0.9, r * 1.8, r * 1.8);
  else {
    const w = r * 1.12;
    const t = r * 0.5;
    g.moveTo(x - w, y - t);
    g.quadraticCurveTo(x - w / 2, y - t - r, x, y - t);
    g.quadraticCurveTo(x + w / 2, y - t + r, x + w, y - t);
    g.lineTo(x + w, y + t);
    g.quadraticCurveTo(x + w / 2, y + t + r, x, y + t);
    g.quadraticCurveTo(x - w / 2, y + t - r, x - w, y + t);
    g.closePath();
  }
}

export function drawShape(g: CanvasRenderingContext2D, c: CardColor, x: number, y: number, s: number, fill = COLOR_META[c].hex): void {
  shapePath(g, c, x, y, s);
  g.fillStyle = fill;
  g.fill();
}

// ---------------------------------------------------------------- cards

const letter = (g: CanvasRenderingContext2D, t: string, x: number, y: number, size: number, fill: string, max?: number) => {
  g.font = `400 ${size}px ${TITLE}`;
  g.textAlign = 'center';
  g.textBaseline = 'middle';
  g.fillStyle = fill;
  g.fillText(t, x, y + size * 0.04, max);
};

/** Skip: a striped street barrier. */
function barrier(g: CanvasRenderingContext2D, x: number, y: number, s: number, ink: string, paper: string): void {
  g.fillStyle = ink;
  for (const k of [-0.33, 0.33]) {
    g.fillRect(x + (k - 0.07) * s, y - 0.4 * s, 0.14 * s, 0.8 * s);
    g.fillRect(x + (k - 0.15) * s, y + 0.32 * s, 0.3 * s, 0.1 * s);
  }
  // One wide board with three slanted stripes.
  const top = y - 0.3 * s;
  const tall = 0.42 * s;
  g.fillRect(x - 0.52 * s, top, 1.04 * s, tall);
  g.fillStyle = paper;
  for (const k of [-0.42, -0.1, 0.22]) {
    g.beginPath();
    g.moveTo(x + k * s, top + tall - 0.07 * s);
    g.lineTo(x + (k + 0.16) * s, top + tall - 0.07 * s);
    g.lineTo(x + (k + 0.27) * s, top + 0.07 * s);
    g.lineTo(x + (k + 0.11) * s, top + 0.07 * s);
    g.fill();
  }
}

/** Reverse: the parade makes a U-turn. */
function uturn(g: CanvasRenderingContext2D, x: number, y: number, s: number, ink: string): void {
  g.strokeStyle = ink;
  g.fillStyle = ink;
  g.lineWidth = s * 0.19;
  g.lineCap = 'butt';
  g.beginPath();
  g.moveTo(x + 0.25 * s, y + 0.44 * s);
  g.lineTo(x + 0.25 * s, y - 0.12 * s);
  g.arc(x, y - 0.12 * s, 0.25 * s, 0, Math.PI, true);
  g.lineTo(x - 0.25 * s, y + 0.1 * s);
  g.stroke();
  g.beginPath();
  g.moveTo(x - 0.25 * s, y + 0.46 * s);
  g.lineTo(x - 0.51 * s, y + 0.08 * s);
  g.lineTo(x + 0.01 * s, y + 0.08 * s);
  g.fill();
}

/** The four shapes in the corners of an eight. */
function fourInks(g: CanvasRenderingContext2D, w: number, h: number, s: number): void {
  drawShape(g, 'R', w * 0.24, h * 0.2, s);
  drawShape(g, 'Y', w * 0.77, h * 0.2, s * 0.96);
  drawShape(g, 'G', w * 0.23, h * 0.8, s);
  drawShape(g, 'B', w * 0.77, h * 0.8, s * 0.96);
}

export function paintFace(g: CanvasRenderingContext2D, card: CECard, w: number, h: number): void {
  const c = cardColor(card);
  const v = cardValue(card);
  if (!c) {
    paintBlank(g, w, h, C.ink);
    fourInks(g, w, h, w * 0.32);
    // The eight, printed twice and a little out of line.
    const size = w * (v === 'W4' ? 0.72 : 0.86);
    const y = v === 'W4' ? h * 0.43 : h * 0.5;
    g.lineJoin = 'round';
    g.font = `400 ${size}px ${TITLE}`;
    g.textAlign = 'center';
    g.textBaseline = 'middle';
    g.lineWidth = w * 0.09;
    g.strokeStyle = C.ink;
    g.strokeText('8', w / 2, y + size * 0.04);
    letter(g, '8', w * 0.525, y + w * 0.025, size, C.coral);
    letter(g, '8', w * 0.49, y, size, C.paper);
    if (v === 'W4') {
      roundRect(g, w * 0.22, h * 0.67, w * 0.56, h * 0.2, w * 0.05);
      g.fillStyle = C.amber;
      g.fill();
      letter(g, '+4', w / 2, h * 0.77, w * 0.28, C.ink);
    }
    return;
  }
  const { hex, ink } = COLOR_META[c];
  paintBlank(g, w, h, hex);
  // Big paper shape with the value; the darker print under it is slightly off, as from a cheap press.
  const cx = w * 0.54;
  const cy = h * 0.6;
  const s = w * (c === 'R' ? 0.86 : c === 'B' ? 0.76 : 0.74);
  drawShape(g, c, cx + w * 0.035, cy + w * 0.035, s, 'rgba(31,26,61,.32)');
  drawShape(g, c, cx, cy, s, C.white);
  const mid = cy + (c === 'R' ? s * 0.13 : 0);
  const k = c === 'R' ? 0.78 : 1;
  if (v === 'S') barrier(g, cx, mid, w * 0.46 * k, C.ink, C.white);
  else if (v === 'R') uturn(g, cx, mid, w * 0.46 * k, C.ink);
  else if (v === 'D') letter(g, '+2', cx, mid, w * 0.36 * k, C.ink, w * 0.56 * k);
  else letter(g, v, cx, mid, w * 0.46 * (c === 'R' ? 0.86 : 1), C.ink);
  // Corner: always readable in a fanned hand.
  const ix = w * 0.2;
  if (v === 'S') barrier(g, ix, h * 0.125, w * 0.26, ink, hex);
  else if (v === 'R') uturn(g, ix, h * 0.125, w * 0.25, ink);
  else letter(g, v === 'D' ? '+2' : v, ix, h * 0.125, w * (v === 'D' ? 0.22 : 0.3), ink, w * 0.34);
  drawShape(g, c, w * 0.82, h * 0.115, w * 0.17, ink);
  if (v === '6' || v === '9') {
    g.fillStyle = C.ink;
    g.fillRect(cx - w * 0.12, mid + w * (c === 'R' ? 0.2 : 0.22), w * 0.24, w * 0.035);
  }
}

export function paintBack(g: CanvasRenderingContext2D, w: number, h: number): void {
  paintBlank(g, w, h, C.ink);
  // Bunting across the card.
  INKS.forEach((c, i) => {
    for (const [y, flip] of [[h * 0.12, 1], [h * 0.88, -1]] as const) {
      const x = w * (0.17 + i * 0.22);
      g.fillStyle = COLOR_META[flip > 0 ? c : INKS[3 - i]!].hex;
      g.beginPath();
      g.moveTo(x - w * 0.095, y - flip * h * 0.045);
      g.lineTo(x + w * 0.095, y - flip * h * 0.045);
      g.lineTo(x, y + flip * h * 0.07);
      g.fill();
    }
  });
  letter(g, '8', w * 0.53, h * 0.52, w * 0.62, C.coral);
  letter(g, '8', w * 0.5, h * 0.505, w * 0.62, C.amber);
}

export const SKIN: TableSkin = {
  id: 'eights-parade',
  face: C.paper,
  edge: 'rgba(31,26,61,.85)',
  radius: 0.09,
  suits: { S: C.ink, H: C.coral, D: C.amber, C: C.teal },
  rankFont: UI,
  font: UI,
  text: C.ink,
  accent: C.coral,
  plate: C.white,
  back: paintBack,
};

// ---------------------------------------------------------------- the street

/** Painted over the page colour (theme.css), which carries the tint of the colour in play. */
export function paintStreet(g: CanvasRenderingContext2D, w: number, h: number, L: Layout): void {
  // coarse print dots, thinning out towards the middle
  g.fillStyle = 'rgba(31,26,61,.07)';
  for (let y = INFO_H + 8, r = 0; y < h; y += 11, r++) {
    for (let x = r % 2 ? 5 : 11; x < w; x += 12) {
      const d = Math.abs(x - w / 2) / (w / 2);
      const s = 2.6 * d * d;
      if (s < 0.5) continue;
      g.beginPath();
      g.arc(x, y, s, 0, Math.PI * 2);
      g.fill();
    }
  }
  // pavement under my hand
  const y = L.plates.length ? L.hand.y - 3 : h;
  g.fillStyle = 'rgba(255,253,245,.62)';
  g.fillRect(0, y, w, h - y);
  g.fillStyle = C.ink;
  for (let x = 0; x < w; x += 26) g.fillRect(x, y - 2, 14, 2.5);
  // the route of the parade
  g.strokeStyle = 'rgba(31,26,61,.2)';
  g.lineWidth = 2;
  g.setLineDash([2, 7]);
  g.lineCap = 'round';
  g.beginPath();
  L.route.forEach((p, i) => (i ? g.lineTo(p.x, p.y) : g.moveTo(p.x, p.y)));
  g.stroke();
  g.setLineDash([]);
  // top line with bunting
  g.fillStyle = C.ink;
  g.fillRect(0, 0, w, INFO_H);
  const flag = 15;
  for (let x = 0, i = 0; x < w; x += flag, i++) {
    g.fillStyle = COLOR_META[INKS[i % 4]!].hex;
    g.beginPath();
    g.moveTo(x + 1, INFO_H);
    g.lineTo(x + flag - 1, INFO_H);
    g.lineTo(x + flag / 2, INFO_H + 6.5);
    g.fill();
  }
}

/** Arrow head pointing along `angle`. */
export function chevron(g: CanvasRenderingContext2D, x: number, y: number, angle: number, s: number, color: string): void {
  g.save();
  g.translate(x, y);
  g.rotate(angle);
  g.beginPath();
  g.moveTo(-s * 0.5, -s * 0.62);
  g.lineTo(s * 0.12, -s * 0.62);
  g.lineTo(s * 0.62, 0);
  g.lineTo(s * 0.12, s * 0.62);
  g.lineTo(-s * 0.5, s * 0.62);
  g.lineTo(0, 0);
  g.closePath();
  g.fillStyle = color;
  g.fill();
  g.restore();
}

/** Small arrows along the route: which way the turn goes round. */
export function drawWay(g: CanvasRenderingContext2D, L: Layout, dir: 1 | -1): void {
  const n = L.compact ? 10 : 14;
  for (let i = 0; i < n; i++) {
    const p = along(L.route, (i + 0.5) / n);
    if (L.plates.some((r) => p.x > r.x - 9 && p.x < r.x + r.w + 9 && p.y > r.y - 9 && p.y < r.y + r.h + 9) || inside(p, L.hint)) continue;
    chevron(g, p.x, p.y, p.angle + (dir > 0 ? 0 : Math.PI), 11 * Math.min(1.2, L.u), C.ink);
  }
}

const inside = (p: { x: number; y: number }, r: Rect) => p.x >= r.x && p.x <= r.x + r.w && p.y >= r.y && p.y <= r.y + r.h;

/** A row of big arrows marching from one place on the route to another. `t` 0..1. */
export function drawMarch(g: CanvasRenderingContext2D, L: Layout, from: number, to: number, t: number, color: string): void {
  const way = Math.sign(to - from) || 1;
  g.save();
  g.globalAlpha = Math.min(1, t * 6, (1 - t) * 4);
  for (let i = 0; i < 5; i++) {
    const at = from + (to - from) * t - way * i * 0.032;
    if ((at - from) * way < 0) continue;
    const p = along(L.route, at);
    const a = p.angle + (way > 0 ? 0 : Math.PI);
    chevron(g, p.x, p.y, a, 25 * L.u, C.ink);
    chevron(g, p.x, p.y, a, 19 * L.u, color);
  }
  g.restore();
}

/** Drops of ink thrown out by a card that slaps down. `t` 0..1. */
export function drawBurst(g: CanvasRenderingContext2D, x: number, y: number, w: number, t: number, colors: readonly string[]): void {
  const e = 1 - (1 - t) * (1 - t);
  g.save();
  g.globalAlpha = 1 - t * t;
  for (let i = 0; i < 14; i++) {
    const a = (i / 14) * Math.PI * 2 + Math.sin(i * 7.3) * 0.25;
    const far = w * (0.62 + 0.4 * Math.abs(Math.sin(i * 4.7))) * (0.75 + 0.55 * e);
    const r = w * (0.035 + 0.05 * Math.abs(Math.sin(i * 2.9))) * (1 - t * 0.5);
    g.fillStyle = colors[i % colors.length]!;
    g.beginPath();
    g.ellipse(x + Math.cos(a) * far, y + Math.sin(a) * far * 1.2, r * 1.7, r, a, 0, Math.PI * 2);
    g.fill();
  }
  g.restore();
}

// ---------------------------------------------------------------- labels

export interface LabelOpts {
  color?: string;
  align?: CanvasTextAlign;
  weight?: 500 | 600 | 700;
  max?: number;
  title?: boolean;
}

export function label(g: CanvasRenderingContext2D, text: string, x: number, y: number, size: number, o: LabelOpts = {}): void {
  g.font = o.title ? `400 ${size}px ${TITLE}` : `${o.weight ?? 600} ${size}px ${UI}`;
  g.textAlign = o.align ?? 'center';
  g.textBaseline = 'middle';
  g.fillStyle = o.color ?? C.ink;
  g.fillText(text, x, y + size * 0.05, o.max);
}

export const measure = (g: CanvasRenderingContext2D, text: string, size: number, title = false): number => {
  g.font = title ? `400 ${size}px ${TITLE}` : `600 ${size}px ${UI}`;
  return g.measureText(text).width;
};

/** Cut a long text short instead of crushing it. */
export function clip(g: CanvasRenderingContext2D, text: string, size: number, max: number): string {
  let t = text;
  while (t.length > 2 && measure(g, t, size) > max * 1.12) t = `${t.replace(/…$/, '').slice(0, -1).trimEnd()}…`;
  return t;
}

/** Text over up to two lines, balanced, centred on `y`. */
export function drawHint(g: CanvasRenderingContext2D, text: string, r: Rect, size: number, color = C.ink): void {
  const x = r.x + r.w / 2;
  const y = r.y + r.h / 2;
  if (measure(g, text, size) <= r.w * 1.03) return label(g, text, x, y, size, { color, max: r.w });
  const words = text.split(' ');
  let best = 1;
  let widest = Infinity;
  for (let i = 1; i < words.length; i++) {
    const w = Math.max(measure(g, words.slice(0, i).join(' '), size), measure(g, words.slice(i).join(' '), size));
    if (w < widest) {
      widest = w;
      best = i;
    }
  }
  const s = Math.min(size, r.h / 2.25);
  label(g, clip(g, words.slice(0, best).join(' '), s, r.w), x, y - s * 0.56, s, { color, max: r.w });
  label(g, clip(g, words.slice(best).join(' '), s, r.w), x, y + s * 0.56, s, { color, max: r.w });
}

/** Printed tag, slightly turned: SKIPPED, +2, LAST CARD. */
export function drawTag(g: CanvasRenderingContext2D, text: string, x: number, y: number, size: number, bg: string, fg: string, o: { max?: number; tilt?: number; grow?: number } = {}): void {
  const tw = Math.min(measure(g, text, size, true), o.max ? o.max - size * 0.9 : Infinity);
  const w = tw + size * 0.9;
  const h = size * 1.55;
  g.save();
  g.translate(x, y);
  g.rotate(o.tilt ?? -0.05);
  if (o.grow) g.scale(o.grow, o.grow);
  roundRect(g, -w / 2, -h / 2, w, h, size * 0.22);
  g.fillStyle = bg;
  g.fill();
  g.lineWidth = Math.max(1.5, size * 0.12);
  g.strokeStyle = C.ink;
  g.stroke();
  label(g, text, 0, 0, size, { title: true, color: fg, max: tw });
  g.restore();
}

export interface PlateLook {
  name: string;
  cards: number;
  /** Points so far, in a match to 500. */
  score: string;
  color: string;
  turn: boolean;
  /** Called the last card. */
  last: boolean;
  won: boolean;
}

export function drawPlate(g: CanvasRenderingContext2D, r: Rect, p: PlateLook): void {
  const k = r.h / 42;
  const rad = 8 * k;
  roundRect(g, r.x + 1.5, r.y + 3 * k, r.w, r.h, rad);
  g.fillStyle = 'rgba(31,26,61,.35)';
  g.fill();
  roundRect(g, r.x, r.y, r.w, r.h, rad);
  g.fillStyle = p.turn || p.won ? C.ink : C.white;
  g.fill();
  g.save();
  g.clip();
  g.fillStyle = p.color;
  g.fillRect(r.x, r.y, 7 * k, r.h);
  g.restore();
  g.lineWidth = p.turn ? 3 : 2;
  g.strokeStyle = p.turn ? C.amber : C.ink;
  roundRect(g, r.x, r.y, r.w, r.h, rad);
  g.stroke();
  const fg = p.turn || p.won ? C.paper : C.ink;
  const x = r.x + 12 * k;
  const room = r.w - 16 * k;
  const size = 14 * k;
  // A pointer as well as the colours: whose turn it is.
  const arrow = p.turn ? 11 * k : 0;
  if (p.turn) chevron(g, x + 4 * k, r.y + 12.5 * k, 0, 9 * k, C.amber);
  label(g, clip(g, p.name, size, room - arrow), x + arrow, r.y + 12.5 * k, size, { align: 'left', color: fg, max: room - arrow });
  const y = r.y + 29.5 * k;
  if (p.last) {
    const s = 12 * k;
    roundRect(g, x - 2 * k, y - 8.5 * k, Math.min(room + 2 * k, measure(g, 'LAST CARD', s, true) + 10 * k), 17 * k, 4 * k);
    g.fillStyle = C.coral;
    g.fill();
    label(g, 'LAST CARD', x + 3 * k, y, s, { align: 'left', title: true, color: C.white, max: room - 7 * k });
    return;
  }
  // little card, count, word
  const ch = 17 * k;
  const cw = ch / CARD_RATIO;
  roundRect(g, x, y - ch / 2, cw, ch, 2.2 * k);
  g.fillStyle = p.turn || p.won ? C.amber : C.ink;
  g.fill();
  label(g, '8', x + cw / 2, y, 9 * k, { title: true, color: p.turn || p.won ? C.ink : C.amber });
  const num = String(p.cards);
  label(g, num, x + cw + 5 * k, y, 17 * k, { align: 'left', title: true, color: fg });
  const end = x + cw + 9 * k + measure(g, num, 17 * k, true);
  const left = r.x + r.w - 5 * k - end;
  if (p.score) label(g, p.score, r.x + r.w - 6 * k, y, 12.5 * k, { align: 'right', color: fg, max: left });
  else if (left > 30 * k) label(g, p.cards === 1 ? 'card' : 'cards', end, y, 13 * k, { align: 'left', color: fg, max: left });
}
