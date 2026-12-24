import { describe, expect, it } from 'vitest';
import game from '../src/games/crazy-eights';
import { makeRng } from '../src/games/rng';
import type { BotLevel, PlayerInfo } from '../src/games/types';

/** Share of single rounds won by the one bot of the first level. Seeded, so the result is the same on every run. */
const share = (one: BotLevel, rest: BotLevel, n: number, matches: number): number => {
  const e = game.engine;
  const players: PlayerInfo[] = Array.from({ length: n }, (_, i) => ({ seat: i, name: `P${i}`, kind: 'bot', botLevel: 'normal' }));
  let won = 0;
  for (let g = 0; g < matches; g++) {
    const rng = makeRng(g * 31 + 5);
    let s = e.init(players, game.settings.defaults, 7919 * Math.floor(g / n) + 1, 0);
    for (let step = 0; step < 5000; step++) {
      const sum = e.summary(e.view(s, null));
      if (sum.outcome) {
        if (sum.outcome.winners[0] === g % n) won++;
        break;
      }
      // Whoever may catch a missing call goes first.
      for (const seat of [...sum.toAct.slice(1), sum.toAct[0]!]) {
        const a = e.bot(s, seat, seat === g % n ? one : rest, rng, 1e12);
        if (!a) continue;
        s = e.apply(s, seat, a, 0)!;
        break;
      }
    }
  }
  return won / matches;
};

describe('crazy eights: each bot level is clearly stronger than the one below', () => {
  it('hard against one normal (even is 50%)', () => expect(share('hard', 'normal', 2, 120)).toBeGreaterThan(0.58), 60_000);
  it('hard against two normals (33%)', () => expect(share('hard', 'normal', 3, 120)).toBeGreaterThan(0.4), 60_000);
  it('hard against three normals (25%)', () => expect(share('hard', 'normal', 4, 120)).toBeGreaterThan(0.3), 60_000);
  it('hard against five normals (17%)', () => expect(share('hard', 'normal', 6, 120)).toBeGreaterThan(0.2), 60_000);
  it.each([[2, 0.62], [3, 0.42], [4, 0.34], [6, 0.21]] as const)('normal at a table of %i with easy bots', (n, least) => expect(share('normal', 'easy', n, 900)).toBeGreaterThan(least), 60_000);
});
