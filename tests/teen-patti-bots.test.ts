import { describe, expect, it } from 'vitest';
import game from '../src/games/teen-patti';
import { handStrength } from '../src/games/teen-patti/bot';
import { apply, init, type TPSettings } from '../src/games/teen-patti/engine';
import { makeRng } from '../src/games/rng';
import type { BotLevel, PlayerInfo } from '../src/games/types';

const players = (n: number): PlayerInfo[] => Array.from({ length: n }, (_, i) => ({ seat: i, name: `P${i}`, kind: 'bot', botLevel: 'normal' }));

/** Share of seeded 20-hand matches won by the first level against the others, seats rotated every match. */
const share = (levels: BotLevel[], matches: number): number => {
  let won = 0;
  const n = levels.length;
  for (let g = 0; g < matches; g++) {
    const st: TPSettings = { startingChips: 1000, boot: 10, potLimit: 1024, sideshow: true, matchLength: 20 };
    const rng = makeRng(g * 31 + 5);
    let s = init(players(n), st, 7919 * Math.floor(g / n) + 1, 0);
    while (s.phase !== 'over') {
      if (s.phase === 'handOver') s = apply(s, 0, { t: 'next' }, 0)!;
      else s = apply(s, s.turn, game.engine.bot(s, s.turn, levels[(s.turn + g) % n]!, rng, 0)!, 0)!;
    }
    if (s.chips[(n - (g % n)) % n] === Math.max(...s.chips)) won++;
  }
  return won / matches;
};

// In a file of its own so it runs beside the other tests; seeded, so the result never changes by chance.
describe('teen patti: each bot level is clearly stronger than the one below', () => {
  it.each([
    ['hard', 'normal', 0.7],
    ['hard', 'easy', 0.64],
    ['normal', 'easy', 0.6],
  ] as const)('%s beats %s', (a, b, atLeast) => {
    expect(share([a, b], 400)).toBeGreaterThan(atLeast);
  }, 30_000);

  it('hard also does best at a full table (an even share is 17%)', () => {
    expect(share(['hard', 'normal', 'normal', 'normal', 'normal', 'normal'], 600)).toBeGreaterThan(0.2);
  }, 30_000);

  it('knows how strong a hand is among all hands', () => {
    expect(handStrength(['AS', 'AH', 'AD'])).toBeGreaterThan(0.999);
    expect(handStrength(['2S', '3H', '5D'])).toBeLessThan(0.003);
    expect(handStrength(['2S', '2H', '3D'])).toBeCloseTo(0.745, 2); // every pair beats every high card
  });
});
