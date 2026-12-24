import { describe, expect, it } from 'vitest';
import { computeLayout, handSlots, INFO_H, slotBox, type Rect } from '../src/games/go-fish/layout';

const hit = (a: Rect, b: Rect) => a.x < b.x + b.w - 0.5 && b.x < a.x + a.w - 0.5 && a.y < b.y + b.h - 0.5 && b.y < a.y + a.h - 0.5;
const check = (box: Rect, boxes: [string, Rect][]) => {
  for (const [name, b] of boxes) {
    expect(b.w, name).toBeGreaterThan(10);
    expect(b.x, name).toBeGreaterThanOrEqual(box.x - 0.5);
    expect(b.y, name).toBeGreaterThanOrEqual(box.y - 0.5);
    expect(b.x + b.w, name).toBeLessThanOrEqual(box.x + box.w + 0.5);
    expect(b.y + b.h, name).toBeLessThanOrEqual(box.y + box.h + 0.5);
  }
  for (let i = 0; i < boxes.length; i++) for (let j = i + 1; j < boxes.length; j++) expect(hit(boxes[i]![1], boxes[j]![1]), `${boxes[i]![0]} / ${boxes[j]![0]}`).toBe(false);
};

describe('go fish pond layout', () => {
  const sizes: [number, number][] = [[320, 340], [360, 379], [360, 429], [390, 600], [430, 700], [568, 318], [470, 270], [585, 270], [768, 800], [1280, 600], [1900, 850]];
  for (const [w, h] of sizes)
    for (const n of [2, 3, 4, 5, 6])
      it(`${w}x${h}, ${n} players: nothing overlaps or leaves the table`, () => {
        const L = computeLayout(w, h, n, 1);
        expect(L.fits).toBe(true);
        const plates = L.plates.map((p, i): [string, Rect] => [`plate${i}`, p]);
        expect(plates.length).toBe(n);
        check({ x: 0, y: INFO_H, w, h: h - INFO_H }, [['pond', L.pond], ['hand', L.hand], ...plates]);
        check(L.pond, [['question', L.question], ['answer', L.answer], ['water', L.water]]);
        for (const [name, p] of plates) expect(p.h, name).toBeGreaterThanOrEqual(24);
        for (const k of [1, 4, 5, 7, 8, 10, 13]) {
          const slots = handSlots(L, k);
          check(L.hand, slots.map((s, i): [string, Rect] => [`rank${i}`, slotBox(s)]));
          expect(slotBox(slots[0]!).w).toBeGreaterThan(24);
        }
      });
});
