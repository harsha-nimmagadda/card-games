import { describe, expect, it } from 'vitest';
import { CARD_RATIO } from '../src/cards/render';
import { along, computeLayout, handSlots, type Rect } from '../src/games/crazy-eights/layout';

const hit = (a: Rect, b: Rect) => a.x < b.x + b.w - 0.5 && b.x < a.x + a.w - 0.5 && a.y < b.y + b.h - 0.5 && b.y < a.y + a.h - 0.5;
const within = (box: Rect, name: string, b: Rect) => {
  expect(b.w, name).toBeGreaterThan(10);
  expect(b.x, name).toBeGreaterThanOrEqual(box.x - 0.5);
  expect(b.y, name).toBeGreaterThanOrEqual(box.y - 0.5);
  expect(b.x + b.w, name).toBeLessThanOrEqual(box.x + box.w + 0.5);
  expect(b.y + b.h, name).toBeLessThanOrEqual(box.y + box.h + 0.5);
};
const card = (p: { x: number; y: number }, w: number): Rect => ({ x: p.x - w / 2, y: p.y - (w * CARD_RATIO) / 2, w, h: w * CARD_RATIO });

describe('crazy eights street layout', () => {
  const sizes: [number, number][] = [[320, 340], [360, 379], [360, 429], [390, 600], [430, 700], [568, 318], [470, 270], [585, 270], [768, 800], [1280, 600], [1900, 850]];
  for (const [w, h] of sizes)
    for (const n of [2, 3, 4, 5, 6])
      it(`${w}x${h}, ${n} players: nothing overlaps or leaves the street`, () => {
        const L = computeLayout(w, h, n, 1);
        expect(L.fits).toBe(true);
        const boxes: [string, Rect][] = [['info', L.info], ['deck', card(L.deck, L.pileW)], ['pile', card(L.pile, L.pileW)], ['hint', L.hint], ['hand', L.hand], ...L.plates.map((p, i): [string, Rect] => [`plate${i}`, p])];
        for (const [name, b] of boxes) within({ x: 0, y: 0, w, h }, name, b);
        for (let i = 0; i < boxes.length; i++) for (let j = i + 1; j < boxes.length; j++) expect(hit(boxes[i]![1], boxes[j]![1]), `${boxes[i]![0]} / ${boxes[j]![0]}`).toBe(false);
        // The colour picker takes the place of the piles, never of the hand or a plate.
        for (const [name, b] of boxes) if (name !== 'deck' && name !== 'pile') expect(hit(L.stage, b), `stage / ${name}`).toBe(false);
        for (const k of [1, 2, 7, 10, 16, 24]) {
          const slots = handSlots(L, k);
          expect(slots).toHaveLength(k);
          slots.forEach((s, i) => within({ ...L.hand, y: L.hand.y + L.lift - 0.5, h: L.hand.h - L.lift + 0.5 }, `card ${i} of ${k}`, card(s, s.w)));
          if (k <= 16) for (let i = 1; i < k; i++) if (slots[i]!.y === slots[i - 1]!.y) expect(slots[i]!.x - slots[i - 1]!.x, `step with ${k}`).toBeGreaterThan(25);
        }
        // Clockwise round the street: every seat stands on the route in the order of play.
        const order = Array.from({ length: n }, (_, i) => L.stops[(1 + i) % n]!);
        for (let i = 1; i < n; i++) expect(order[i]!).toBeGreaterThan(order[i - 1]!);
        for (let s = 0; s < n; s++) {
          const p = along(L.route, L.stops[s]!);
          expect(hit({ x: p.x - 1, y: p.y - 1, w: 2, h: 2 }, L.plates[s]!)).toBe(true);
        }
      });
});
