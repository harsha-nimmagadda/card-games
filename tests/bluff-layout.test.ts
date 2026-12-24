import { describe, expect, it } from 'vitest';
import { CARD_RATIO } from '../src/cards/render';
import { computeLayout, handSlots, proofSpots, rankKeys, type Rect } from '../src/games/bluff/layout';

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

describe('bluff desk layout', () => {
  const sizes: [number, number][] = [[320, 340], [360, 379], [360, 429], [390, 600], [430, 700], [568, 318], [470, 270], [585, 270], [768, 800], [1280, 600], [1900, 850]];
  for (const [w, h] of sizes)
    for (const n of [3, 4, 5, 6])
      it(`${w}x${h}, ${n} players: nothing overlaps or leaves the desk`, () => {
        const L = computeLayout(w, h, n, 1);
        expect(L.fits).toBe(true);
        const boxes: [string, Rect][] = [['info', L.info], ['sheet', L.sheet], ['pile', L.pile], ['hint', L.hint], ['hand', L.hand], ...L.plates.map((p, i): [string, Rect] => [`plate${i}`, p])];
        if (L.log) boxes.push(['log', L.log]);
        check({ x: 0, y: 0, w, h }, boxes);
        for (const k of [1, 7, 8, 13]) check(L.hand, handSlots(L, k).map((s, i): [string, Rect] => [`rank${i}`, { x: s.x - L.handW / 2, y: s.y - (L.handW * CARD_RATIO) / 2 - L.lift, w: L.handW, h: L.handW * CARD_RATIO + L.lift }]));
        check(L.sheet, rankKeys(L).map((r, i): [string, Rect] => [`key${i}`, r]));
        for (const r of rankKeys(L)) expect(Math.min(r.w, r.h)).toBeGreaterThan(18);
        for (const s of proofSpots(L, 8)) check(L.sheet, [['proof', { x: s.x - s.w / 2, y: s.y - (s.w * CARD_RATIO) / 2, w: s.w, h: s.w * CARD_RATIO }]]);
      });
});
