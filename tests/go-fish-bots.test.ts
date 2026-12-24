import { describe, expect, it } from 'vitest';
import game from '../src/games/go-fish';
import { readLog } from '../src/games/go-fish/bot';
import { makeRng } from '../src/games/rng';
import type { BotLevel, PlayerInfo } from '../src/games/types';

const e = game.engine;
const seats = (n: number): PlayerInfo[] => Array.from({ length: n }, (_, i) => ({ seat: i, name: `P${i}`, kind: 'bot', botLevel: 'normal' }));

/** Share of matches won by the one bot of the first level (a tie counts in part). */
const share = (one: BotLevel, rest: BotLevel, n: number, matches: number): number => {
  let won = 0;
  for (let g = 0; g < matches; g++) {
    const rng = makeRng(g * 31 + 5);
    let s = e.init(seats(n), game.settings.defaults, 7919 * Math.floor(g / n) + 1, 0);
    while (!s.over) s = e.apply(s, s.turn, e.bot(s, s.turn, s.turn === g % n ? one : rest, rng, 0)!, 0)!;
    const books = s.books.map((b) => b.length);
    const best = Math.max(...books);
    if (books[g % n] === best) won += 1 / books.filter((b) => b === best).length;
  }
  return won / matches;
};

describe('go fish: each bot level is clearly stronger than the one below', () => {
  it('hard against one normal', () => expect(share('hard', 'normal', 2, 160)).toBeGreaterThan(0.53), 60_000);
  it('hard against two normals', () => expect(share('hard', 'normal', 3, 90)).toBeGreaterThan(0.45), 60_000);
  it('hard against three normals', () => expect(share('hard', 'normal', 4, 100)).toBeGreaterThan(0.4), 60_000);
  it('hard against five normals', () => expect(share('hard', 'normal', 6, 90)).toBeGreaterThan(0.33), 60_000);
  it('hard against easy', () => expect(share('hard', 'easy', 2, 60)).toBeGreaterThan(0.62), 60_000);
  it.each([[2, 0.6], [3, 0.55], [4, 0.52], [6, 0.52]])('normal against easy, %i players', (n, min) => expect(share('normal', 'easy', n, 1500)).toBeGreaterThan(min), 60_000);
});

describe('go fish bots only use what their seat may know', () => {
  it('the same move, whatever the hidden cards are', () => {
    for (let seed = 1; seed < 6; seed++) {
      const rng = makeRng(seed);
      let s = e.init(seats(4), game.settings.defaults, seed, 0);
      for (let i = 0; i < 12 && !s.over; i++) s = e.apply(s, s.turn, e.bot(s, s.turn, 'normal', rng, 0)!, 0)!;
      // Hide every other hand and the pond behind the same card.
      const blind = { ...s, hands: s.hands.map((h, i) => (i === s.turn ? h : h.map(() => '2S'))), deck: s.deck.map(() => '2S'), last: null };
      for (const level of ['easy', 'normal', 'hard'] as const) expect(e.bot(blind, s.turn, level, makeRng(9), 0)).toEqual(e.bot(s, s.turn, level, makeRng(9), 0));
    }
  });

  it('what it works out from the asks is true', () => {
    for (let seed = 1; seed < 30; seed++) {
      const rng = makeRng(seed);
      let s = e.init(seats(3), game.settings.defaults, seed, 0);
      while (!s.over) {
        s = e.apply(s, s.turn, e.bot(s, s.turn, 'easy', rng, 0)!, 0)!;
        const { min, since } = readLog(s);
        s.hands.forEach((h, p) =>
          [...'A23456789TJQK'].forEach((r, i) => {
            const have = h.filter((c) => c[0] === r).length;
            expect(have).toBeGreaterThanOrEqual(min[p]![i]!);
            expect(have).toBeLessThanOrEqual(min[p]![i]! + since[p]![i]!);
          }),
        );
      }
    }
  });
});
