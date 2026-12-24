import { describe, expect, it } from 'vitest';
import { betSpots, computeLayout, placeHands, trayValues, type Rect } from '../src/games/blackjack/layout';

const hit = (a: Rect, b: Rect) => a.x < b.x + b.w - 0.5 && b.x < a.x + a.w - 0.5 && a.y < b.y + b.h - 0.5 && b.y < a.y + a.h - 0.5;

describe('blackjack table layout', () => {
  const sizes: [number, number][] = [[320, 360], [360, 429], [390, 600], [430, 700], [568, 318], [470, 270], [768, 800], [1280, 600], [1900, 850]];
  for (const [w, h] of sizes)
    for (const n of [1, 2, 3, 4, 5, 6])
      it(`${w}x${h}, ${n} players: nothing overlaps or leaves the table`, () => {
        const L = computeLayout(w, h, n, 0);
        expect(L.fits).toBe(true);
        expect(L.opp.map((o) => o.seat).sort()).toEqual(Array.from({ length: n - 1 }, (_, i) => i + 1));
        const boxes: [string, Rect][] = [
          ['info', L.info], ['dealer', L.dealerBox], ['shoe', L.shoe], ['banner', L.banner], ['hand', L.hand], ['me', L.me], ['bet', L.bet],
          ...L.opp.flatMap((o): [string, Rect][] => [[`tag${o.seat}`, o.tag], [`cards${o.seat}`, o.cards], [`plate${o.seat}`, o.plate], [`bet${o.seat}`, o.bet]]),
        ];
        for (const [name, b] of boxes) {
          expect(b.x, name).toBeGreaterThanOrEqual(-0.5);
          expect(b.y, name).toBeGreaterThanOrEqual(-0.5);
          expect(b.x + b.w, name).toBeLessThanOrEqual(w + 0.5);
          expect(b.y + b.h, name).toBeLessThanOrEqual(h + 0.5);
        }
        for (let i = 0; i < boxes.length; i++) for (let j = i + 1; j < boxes.length; j++) expect(hit(boxes[i]![1], boxes[j]![1]), `${boxes[i]![0]} / ${boxes[j]![0]}`).toBe(false);

        // Four split hands stay apart and inside my area.
        const slots = placeHands(L.hand, L.handW, [2, 5, 3, 7]);
        slots.forEach((s, i) => {
          expect(s.cx - s.width / 2).toBeGreaterThanOrEqual(L.hand.x - 0.5);
          expect(s.cx + s.width / 2).toBeLessThanOrEqual(L.hand.x + L.hand.w + 0.5);
          if (i) expect(s.cx - s.width / 2).toBeGreaterThanOrEqual(slots[i - 1]!.cx + slots[i - 1]!.width / 2);
        });
        // Chips are big enough for a finger and stay inside.
        const b = betSpots(L.hand, L.u);
        expect(b.chips[1]!.x - b.chips[0]!.x, 'chip pitch').toBeGreaterThan(38);
        expect(b.circle.x - b.circle.r).toBeGreaterThanOrEqual(L.hand.x - 0.5);
        expect(b.chips[3]!.x + b.chips[3]!.r).toBeLessThanOrEqual(L.hand.x + L.hand.w + 0.5);
      });

  it('chip tray grows with the minimum bet', () => {
    expect(trayValues(10)[0]).toBe(10);
    expect(trayValues(160)[0]).toBeLessThanOrEqual(160);
    expect(trayValues(1280)[1]).toBeLessThanOrEqual(1280);
  });
});
