import { describe, expect, it } from 'vitest';
import { computeLayout, type Rect } from '../src/games/teen-patti/layout';

const hit = (a: Rect, b: Rect) => a.x < b.x + b.w - 0.5 && b.x < a.x + a.w - 0.5 && a.y < b.y + b.h - 0.5 && b.y < a.y + a.h - 0.5;

describe('teen patti courtyard layout', () => {
  // Table sizes left after the title bar and buttons: small and normal phones, sideways phones, tablet, desktop.
  const sizes: [number, number][] = [[320, 360], [360, 429], [390, 600], [430, 700], [568, 318], [470, 270], [768, 800], [1280, 600], [1900, 850]];
  for (const [w, h] of sizes)
    for (const n of [2, 3, 4, 5, 6])
      it(`${w}x${h}, ${n} players: nothing overlaps or leaves the table`, () => {
        const L = computeLayout(w, h, n, 0);
        expect(L.fits).toBe(true);
        expect(L.opp.map((o) => o.seat).sort()).toEqual(Array.from({ length: n - 1 }, (_, i) => i + 1));
        const boxes: [string, Rect][] = [
          ['banner', L.banner], ['core', L.core], ['hand', L.hand], ['me', L.me], ['read', L.read], ['myTag', { ...L.myTag, x: L.me.x, w: L.me.w }],
          ...L.opp.flatMap((o): [string, Rect][] => [[`plate${o.seat}`, o.plate], [`tag${o.seat}`, { ...o.tag, x: o.plate.x, w: o.plate.w }]]),
        ];
        for (const [name, b] of boxes) {
          expect(b.x, name).toBeGreaterThanOrEqual(-0.5);
          expect(b.y, name).toBeGreaterThanOrEqual(-0.5);
          expect(b.x + b.w, name).toBeLessThanOrEqual(w + 0.5);
          expect(b.y + b.h, name).toBeLessThanOrEqual(h + 0.5);
        }
        for (let i = 0; i < boxes.length; i++) for (let j = i + 1; j < boxes.length; j++) expect(hit(boxes[i]![1], boxes[j]![1]), `${boxes[i]![0]} / ${boxes[j]![0]}`).toBe(false);
        expect(L.me.w, 'name plate wide enough').toBeGreaterThan(70);
        expect(L.read.w).toBeGreaterThan(50);
      });
});
