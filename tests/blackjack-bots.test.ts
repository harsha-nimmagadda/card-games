import { describe, expect, it } from 'vitest';
import game from '../src/games/blackjack';
import { apply, init, ROUND_OVER_MS, tick, type BJSettings } from '../src/games/blackjack/engine';
import { makeRng } from '../src/games/rng';
import type { BotLevel, PlayerInfo } from '../src/games/types';

const players = (n: number): PlayerInfo[] => Array.from({ length: n }, (_, i) => ({ seat: i, name: `P${i}`, kind: 'bot', botLevel: 'normal' }));

/** Share of seeded matches won by the first level against the others, seats rotated every match. */
const share = (levels: BotLevel[], matches: number, rounds: BJSettings['rounds'] = 20): number => {
  const n = levels.length;
  let won = 0;
  for (let g = 0; g < matches; g++) {
    const st: BJSettings = { startingChips: 1000, minBet: 10, rounds, decks: 6, hitSoft17: false };
    const rng = makeRng(g * 31 + 5);
    let now = 0;
    let s = init(players(n), st, 7919 * Math.floor(g / n) + 1, 0);
    while (s.phase !== 'over') {
      if (s.phase === 'dealer' || s.phase === 'roundOver') s = tick(s, (now += ROUND_OVER_MS))!;
      else {
        const seat = game.engine.summary(game.engine.view(s, null)).toAct[0]!;
        s = apply(s, seat, game.engine.bot(s, seat, levels[(seat + g) % n]!, rng, now)!, now)!;
      }
    }
    if (s.chips[(n - (g % n)) % n] === Math.max(...s.chips)) won++;
  }
  return won / matches;
};

describe('blackjack: each bot level is clearly stronger than the one below', () => {
  it.each([
    ['hard', 'normal', 0.7],
    ['hard', 'easy', 0.7],
    ['normal', 'easy', 0.53],
  ] as const)('%s beats %s', (a, b, atLeast) => {
    expect(share([a, b], 500)).toBeGreaterThan(atLeast);
  }, 30_000);

  it('hard also does best at a full table and with rising stakes', () => {
    expect(share(['hard', 'normal', 'normal', 'normal', 'easy', 'easy'], 150)).toBeGreaterThan(0.4); // an even share is 17%
    expect(share(['hard', 'normal'], 200, 'broke')).toBeGreaterThan(0.52);
  }, 30_000);
});
