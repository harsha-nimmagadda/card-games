/**
 * Chip-table kit (Texas Hold'em, Teen Patti, Blackjack): splitting amounts into chips, drawing stacks, and sliding
 * stacks between places on the table. Colours come from each game, so the games share behaviour, never looks.
 */
export interface ChipColor {
  value: number;
  fill: string;
  /** The stripes on the edge and the ring on top. */
  edge: string;
}

export interface Pt {
  x: number;
  y: number;
}

/** Biggest chips first: at most `maxPiles` piles of at most `maxHigh` chips. Never empty for a positive amount. */
export function chipPiles(amount: number, colors: readonly ChipColor[], maxPiles = 3, maxHigh = 6): { color: ChipColor; n: number }[] {
  const out: { color: ChipColor; n: number }[] = [];
  let left = Math.floor(amount);
  for (const c of [...colors].sort((a, b) => b.value - a.value)) {
    const n = Math.floor(left / c.value);
    if (n <= 0) continue;
    out.push({ color: c, n: Math.min(n, maxHigh) });
    left -= n * c.value;
    if (out.length === maxPiles) break;
  }
  return out;
}

function oneChip(g: CanvasRenderingContext2D, x: number, y: number, r: number, c: ChipColor): void {
  const ry = r * 0.5;
  const th = r * 0.32;
  // side wall
  g.fillStyle = c.fill;
  g.beginPath();
  g.ellipse(x, y + th, r, ry, 0, 0, Math.PI);
  g.lineTo(x - r, y);
  g.ellipse(x, y, r, ry, 0, Math.PI, 0, true);
  g.closePath();
  g.fill();
  g.fillStyle = 'rgba(0,0,0,.28)';
  g.fill();
  // stripes on the wall
  g.fillStyle = c.edge;
  for (const k of [-0.62, 0, 0.62]) {
    const yy = y + Math.sqrt(1 - k * k) * ry;
    g.fillRect(x + k * r - r * 0.11, yy, r * 0.22, th);
  }
  // top
  g.beginPath();
  g.ellipse(x, y, r, ry, 0, 0, Math.PI * 2);
  g.fillStyle = c.fill;
  g.fill();
  g.beginPath();
  g.ellipse(x, y, r * 0.62, ry * 0.62, 0, 0, Math.PI * 2);
  g.lineWidth = Math.max(0.8, r * 0.13);
  g.strokeStyle = c.edge;
  g.stroke();
}

const cache = new Map<string, HTMLCanvasElement>();

/** Draws `amount` as piles of chips; (x, y) is the middle of the bottom chips. Piles are bitmaps, so this is cheap. */
export function drawChipPiles(g: CanvasRenderingContext2D, amount: number, x: number, y: number, r: number, colors: readonly ChipColor[], maxPiles = 3): void {
  const piles = chipPiles(amount, colors, maxPiles);
  if (!piles.length) return;
  const dpr = Math.min(2, window.devicePixelRatio || 1);
  const key = `${r.toFixed(1)}|${dpr}|${piles.map((p) => `${p.color.fill}${p.n}`).join()}`;
  const w = piles.length * r * 2.15 + 2;
  const top = 6 * r * 0.34 + r * 0.6;
  const hh = top + r * 1.1;
  let c = cache.get(key);
  if (!c) {
    if (cache.size > 300) cache.clear();
    c = document.createElement('canvas');
    c.width = Math.ceil(w * dpr);
    c.height = Math.ceil(hh * dpr);
    const k = c.getContext('2d')!;
    k.scale(dpr, dpr);
    piles.forEach((p, i) => {
      const px = 1 + r * 1.075 + i * r * 2.15;
      k.fillStyle = 'rgba(0,0,0,.3)';
      k.beginPath();
      k.ellipse(px, top + r * 0.42, r, r * 0.5, 0, 0, Math.PI * 2);
      k.fill();
      for (let n = 0; n < p.n; n++) oneChip(k, px, top - n * r * 0.34, r, p.color);
    });
    cache.set(key, c);
  }
  g.drawImage(c, x - w / 2, y - top, w, hh);
}

/** Width of the drawn piles, for laying out a label beside them. */
export const pilesWidth = (amount: number, r: number, colors: readonly ChipColor[], maxPiles = 3): number => chipPiles(amount, colors, maxPiles).length * r * 2.15;

interface Flight {
  amount: number;
  from: string;
  to: string;
  start: number;
  dur: number;
}

/**
 * Stacks sliding between named places ("seat:2", "bet:2", "pot"). Places are looked up when drawing, so a resize in the
 * middle of a slide is fine. `incoming(place)` is what has not landed yet: subtract it from the amount drawn there.
 */
export class ChipFlights {
  private list: Flight[] = [];

  add(amount: number, from: string, to: string, start: number, dur = 380): void {
    if (amount > 0 && dur > 0) this.list.push({ amount, from, to, start, dur });
  }

  incoming(place: string, now: number): number {
    let sum = 0;
    for (const f of this.list) if (f.to === place && now < f.start + f.dur) sum += f.amount;
    return sum;
  }

  /** Still waiting to leave `place` (e.g. a pot about to be paid out): keep showing it there. */
  waiting(place: string, now: number): number {
    let sum = 0;
    for (const f of this.list) if (f.from === place && now < f.start) sum += f.amount;
    return sum;
  }

  draw(now: number, where: (place: string) => Pt | null, paint: (amount: number, p: Pt) => void): void {
    this.list = this.list.filter((f) => now < f.start + f.dur);
    for (const f of this.list) {
      if (now < f.start) continue;
      const a = where(f.from);
      const b = where(f.to);
      if (!a || !b) continue;
      const t = (now - f.start) / f.dur;
      const e = t < 0.5 ? 2 * t * t : 1 - Math.pow(-2 * t + 2, 2) / 2;
      paint(f.amount, { x: a.x + (b.x - a.x) * e, y: a.y + (b.y - a.y) * e - Math.sin(Math.PI * t) * 10 });
    }
  }

  remaining(now: number): number {
    return this.list.reduce((m, f) => Math.max(m, f.start + f.dur - now), 0);
  }

  clear(): void {
    this.list = [];
  }
}

export const reducedMotion = (): boolean => typeof matchMedia !== 'undefined' && matchMedia('(prefers-reduced-motion: reduce)').matches;
