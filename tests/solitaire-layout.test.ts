import { describe, expect, it } from 'vitest';
import { columnSpots, computeLayout, wasteSpots, type Layout, type Rect } from '../src/games/solitaire/layout';

const hit = (a: Rect, b: Rect) => a.x < b.x + b.w - 0.5 && b.x < a.x + a.w - 0.5 && a.y < b.y + b.h - 0.5 && b.y < a.y + a.h - 0.5;
const card = (L: Layout, p: { x: number; y: number }): Rect => ({ x: p.x - L.cw / 2, y: p.y - L.ch / 2, w: L.cw, h: L.ch });

describe('window seat layout', () => {
  const sizes: [number, number][] = [[320, 340], [360, 379], [360, 429], [360, 500], [390, 600], [430, 700], [568, 318], [470, 270], [585, 270], [622, 310], [768, 800], [1280, 600], [1900, 850]];
  for (const [w, h] of sizes)
    for (const right of [false, true])
      it(`${w}x${h}, stock ${right ? 'right' : 'left'}: nothing overlaps or leaves the table`, () => {
        const L = computeLayout(w, h, right);
        const boxes: [string, Rect][] = [['window', L.window], ['info', L.info], ['stock', card(L, L.stock)]];
        L.home.forEach((p, i) => boxes.push([`home${i}`, card(L, p)]));
        const waste = wasteSpots(L, 3).map((p) => card(L, p));
        boxes.push(['waste', { x: waste[0]!.x, y: waste[0]!.y, w: waste[2]!.x + L.cw - waste[0]!.x, h: waste[2]!.y + L.ch - waste[0]!.y }]);
        L.cols.forEach((p, i) => boxes.push([`col${i}`, { ...card(L, p), h: L.bottom - p.y + L.ch / 2 }]));
        for (const [name, b] of boxes) {
          expect(b.w, name).toBeGreaterThan(30);
          expect(b.h, name).toBeGreaterThan(20);
          expect(b.x, name).toBeGreaterThanOrEqual(-0.5);
          expect(b.y, name).toBeGreaterThanOrEqual(-0.5);
          expect(b.x + b.w, name).toBeLessThanOrEqual(w + 0.5);
          expect(b.y + b.h, name).toBeLessThanOrEqual(h + 0.5);
        }
        for (let i = 0; i < boxes.length; i++) for (let j = i + 1; j < boxes.length; j++) expect(hit(boxes[i]![1], boxes[j]![1]), `${boxes[i]![0]} / ${boxes[j]![0]}`).toBe(false);
        // The stock is on the side that was asked for.
        expect(L.stock.x > w / 2).toBe(right);
        // Even the longest column stays on the table, with every card showing.
        for (const [down, up] of [[0, 0], [0, 1], [6, 1], [0, 13], [3, 9], [6, 13], [0, 19]] as const) {
          const spots = columnSpots(L, 6, down, up);
          expect(spots).toHaveLength(down + up);
          if (spots.length) expect(spots[spots.length - 1]!.y + L.ch / 2).toBeLessThanOrEqual(h);
          for (let i = 1; i < spots.length; i++) expect(spots[i]!.y - spots[i - 1]!.y).toBeGreaterThan(i <= down ? 2 : 8);
        }
      });

  it('uses the width of a phone for large cards', () => {
    expect(computeLayout(360, 500).cw).toBeGreaterThanOrEqual(46);
    expect(computeLayout(622, 310).cw).toBeGreaterThanOrEqual(50);
    expect(computeLayout(1280, 600).cw).toBeGreaterThanOrEqual(100);
  });
});
