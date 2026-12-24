import { describe, expect, it } from 'vitest';
import game from '../src/games/spades';
import { makeRng } from '../src/games/rng';
import { apply, DEFAULT_SETTINGS, init, tick, TRICK_DONE_MS, type SpadesState } from '../src/games/spades/engine';
import type { BotLevel, PlayerInfo } from '../src/games/types';

const players: PlayerInfo[] = [0, 1, 2, 3].map((i) => ({ seat: i, name: `P${i}`, kind: 'bot', botLevel: 'normal' }));

/** Share of seeded matches won by a pair of the first level against a pair of the second. */
const share = (one: BotLevel, two: BotLevel, matches: number): number => {
  let won = 0;
  for (let g = 0; g < matches; g++) {
    const rng = makeRng(g * 31 + 5);
    let s: SpadesState = init(players, DEFAULT_SETTINGS, 7919 * (g >> 1) + 1, 0);
    while (s.phase !== 'over') {
      if (s.phase === 'trickDone') s = tick(s, s.phaseAt + TRICK_DONE_MS)!;
      else if (s.phase === 'handOver') s = apply(s, 0, { t: 'next' }, 0)!;
      else s = apply(s, s.turn, game.engine.bot(s, s.turn, (s.turn + g) % 2 ? two : one, rng, 0)!, 0)!;
    }
    if (game.engine.summary(game.engine.view(s, null)).outcome!.winners[0]! % 2 === g % 2) won++;
  }
  return won / matches;
};

describe('spades: each bot level is clearly stronger than the one below', () => {
  it('hard against normal', () => expect(share('hard', 'normal', 24)).toBeGreaterThan(0.7), 60_000);
  it('normal against easy', () => expect(share('normal', 'easy', 200)).toBeGreaterThan(0.65), 30_000);
});
