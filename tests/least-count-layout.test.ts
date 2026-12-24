import { describe, expect, it } from 'vitest';
import { computeLayout, weighLayout, type Rect } from '../src/games/least-count/layout';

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

describe('least count shop layout', () => {
  const sizes: [number, number][] = [[320, 360], [360, 429], [390, 600], [430, 700], [568, 318], [470, 270], [768, 800], [1280, 600], [1900, 850]];
  for (const [w, h] of sizes)
    for (const n of [2, 3, 4, 5, 6]) {
      it(`${w}x${h}, ${n} players: nothing overlaps or leaves the shop`, () => {
        const L = computeLayout(w, h, n, 0);
        expect(L.fits).toBe(true);
        expect(L.opp.map((o) => o.seat).sort()).toEqual(Array.from({ length: n - 1 }, (_, i) => i + 1));
        check(w, h, [
          ['info', L.info], ['counter', L.counter], ['hint', L.hint], ['me', L.me], ['note', L.note], ['hand', L.hand],
          ['dial', { x: L.dial.x - L.dial.r, y: L.dial.y - L.dial.r, w: L.dial.r * 2, h: L.dial.r * 2 }],
          ...L.opp.flatMap((o): [string, Rect][] => [[`cards${o.seat}`, o.cards], [`plate${o.seat}`, o.plate], [`tag${o.seat}`, o.tag]]),
        ]);
        // Eight cards in the pan: enough of each one shows to be tapped.
        expect((L.hand.w - L.handW) / 7).toBeGreaterThan(24);
      });
      it(`${w}x${h}, ${n} players: the weigh-in board is readable`, () => {
        const B = weighLayout(w, h, n);
        check(w, h, [['head', B.head], ...B.rows.flatMap((r, i): [string, Rect][] => [[`name${i}`, r.name], [`cards${i}`, r.cards], [`total${i}`, r.total]])]);
        for (const r of B.rows) expect((r.cards.w - r.cardW) / 7, 'part of each card that shows').toBeGreaterThan(8.5);
      });
    }
});
