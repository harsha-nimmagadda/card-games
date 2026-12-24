import { describe, expect, it } from 'vitest';
import game from '../src/games/least-count';
import { apply, DEFAULT_SETTINGS, init, nextRound } from '../src/games/least-count/engine';
import { makeRng } from '../src/games/rng';
import type { BotLevel, PlayerInfo } from '../src/games/types';

const players = (n: number): PlayerInfo[] => Array.from({ length: n }, (_, i) => ({ seat: i, name: `P${i}`, kind: 'bot', botLevel: 'normal' }));

/** Share of seeded matches won by the first level against the others, seats rotated every match. */
const share = (levels: BotLevel[], matches: number): number => {
  const n = levels.length;
  let won = 0;
  for (let g = 0; g < matches; g++) {
    const rng = makeRng(g * 31 + 5);
    let s = init(players(n), DEFAULT_SETTINGS, 7919 * Math.floor(g / n) + 1);
    while (s.phase !== 'over') s = s.phase === 'roundOver' ? nextRound(s)! : apply(s, s.turn, game.engine.bot(s, s.turn, levels[(s.turn + g) % n]!, rng, 0)!, 0)!;
    const w = game.engine.summary(game.engine.view(s, null)).outcome!.winners;
    if (w.includes((n - (g % n)) % n)) won += 1 / w.length;
  }
  return won / matches;
};

describe('least count: each bot level is clearly stronger than the one below', () => {
  it.each([
    ['hard', 'normal', 0.65],
    ['hard', 'easy', 0.85],
    ['normal', 'easy', 0.65],
  ] as const)('%s beats %s', (a, b, atLeast) => {
    expect(share([a, b], 160)).toBeGreaterThan(atLeast);
  }, 30_000);

  it('hard also does best at a table of four (an even share is 25%)', () => {
    expect(share(['hard', 'normal', 'normal', 'normal'], 120)).toBeGreaterThan(0.35);
  }, 30_000);
});
