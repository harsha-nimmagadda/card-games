import { describe, expect, it } from 'vitest';
import { backLayout, bidCells, computeLayout, handStep, type Rect } from '../src/games/spades/layout';

const hit = (a: Rect, b: Rect) => a.x < b.x + b.w - 0.5 && b.x < a.x + a.w - 0.5 && a.y < b.y + b.h - 0.5 && b.y < a.y + a.h - 0.5;
const check = (w: number, h: number, boxes: [string, Rect][]) => {
  for (const [name, b] of boxes) {
    expect(b.w, name).toBeGreaterThan(10);
    expect(b.x, name).toBeGreaterThanOrEqual(-0.5);
    expect(b.y, name).toBeGreaterThanOrEqual(-0.5);
    expect(b.x + b.w, name).toBeLessThanOrEqual(w + 0.5);
    expect(b.y + b.h, name).toBeLessThanOrEqual(h + 0.5);
  }
  for (let i = 0; i < boxes.length; i++) for (let j = i + 1; j < boxes.length; j++) expect(hit(boxes[i]![1], boxes[j]![1]), `${boxes[i]![0]} / ${boxes[j]![0]}`).toBe(false);
};

describe('spades sleeve layout', () => {
  const sizes: [number, number][] = [[320, 360], [360, 429], [390, 600], [430, 700], [568, 318], [470, 270], [768, 800], [1280, 600], [1900, 850]];
  for (const [w, h] of sizes)
    for (const me of [0, 3])
      it(`${w}x${h}, seat ${me}: nothing overlaps or leaves the sleeve`, () => {
        const L = computeLayout(w, h, me);
        expect(L.fits).toBe(true);
        check(w, h, [['info', L.info], ['us', L.us], ['them', L.them], ['trick', L.trickBox], ['hint', L.hint], ['hand', L.hand], ...L.plates.map((p, i): [string, Rect] => [`plate${i}`, p])]);
        expect(handStep(L, 13), 'part of each of 13 cards that can be tapped').toBeGreaterThan(20);
        for (const from of [0, 1]) {
          const cells = bidCells(L, from);
          expect(cells.map((c) => c.n)).toEqual(Array.from({ length: 14 - from }, (_, i) => from + i));
          check(w, h, cells.map((c): [string, Rect] => [`bid ${c.n}`, c]));
          for (const c of cells) expect(Math.min(c.w, c.h)).toBeGreaterThan(17);
        }
        const B = backLayout(w, h);
        check(w, h, [['head', B.head], ['us', B.us], ['them', B.them]]);
      });
});
