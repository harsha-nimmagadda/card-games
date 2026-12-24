import { describe, expect, it } from 'vitest';
import game from '../src/games/texas-holdem';
import { apply, init, type THSettings } from '../src/games/texas-holdem/engine';
import { makeRng } from '../src/games/rng';
import type { BotLevel, PlayerInfo } from '../src/games/types';

const players = (n: number): PlayerInfo[] => Array.from({ length: n }, (_, i) => ({ seat: i, name: `P${i}`, kind: 'bot', botLevel: 'normal' }));

/** Share of seeded 30-hand matches won by the first level, seats swapped every match. */
const duel = (a: BotLevel, b: BotLevel, matches: number): number => {
  let won = 0;
  for (let g = 0; g < matches; g++) {
    const hero = g % 2;
    const st: THSettings = { startingStack: 1000, bigBlind: 20, doubleBlinds: true, matchLength: '30hands', turnTimer: 0 };
    const rng = makeRng(g * 31 + 5);
    let s = init(players(2), st, 7919 * (g >> 1) + 1, 0);
    while (s.phase !== 'over') {
      const seat = s.phase === 'handOver' ? 0 : s.turn;
      s = apply(s, seat, game.engine.bot(s, seat, seat === hero ? a : b, rng, 0)!, 0)!;
    }
    if (s.stacks[hero]! > s.stacks[1 - hero]!) won++;
  }
  return won / matches;
};

// In a file of its own so it runs beside the other tests; seeded, so the result never changes by chance.
describe('texas holdem: each bot level is clearly stronger than the one below', () => {
  it.each([
    ['hard', 'normal', 160, 0.57],
    ['hard', 'easy', 100, 0.72],
    ['normal', 'easy', 100, 0.65],
  ] as const)('%s beats %s', (a, b, matches, atLeast) => {
    expect(duel(a, b, matches)).toBeGreaterThan(atLeast);
  }, 30_000);
});
