import { describe, expect, it } from 'vitest';
import game from '../src/games/hearts';
import { apply, DEFAULT_SETTINGS, init, tick } from '../src/games/hearts/engine';
import { makeRng } from '../src/games/rng';
import type { BotLevel, PlayerInfo } from '../src/games/types';

const players: PlayerInfo[] = [0, 1, 2, 3].map((i) => ({ seat: i, name: `P${i}`, kind: 'bot', botLevel: 'normal' }));

/** Share of seeded matches won by one bot of the first level against three of the second (an even share is 25%). */
const share = (one: BotLevel, rest: BotLevel, matches: number): number => {
  let won = 0;
  for (let g = 0; g < matches; g++) {
    const rng = makeRng(g * 31 + 5);
    const star = g % 4;
    let s = init(players, DEFAULT_SETTINGS, 7919 * (g >> 2) + 1);
    while (s.phase !== 'over') {
      if (s.phase === 'trickDone' || s.phase === 'handOver') s = tick(s, s.phaseUntil)!;
      else {
        const seat = s.phase === 'pass' ? s.passed.findIndex((p) => !p) : s.turn;
        s = apply(s, seat, game.engine.bot(s, seat, seat === star ? one : rest, rng, 0)!, 0)!;
      }
    }
    const w = game.engine.summary(game.engine.view(s, null)).outcome!.winners;
    if (w.includes(star)) won += 1 / w.length;
  }
  return won / matches;
};

describe('hearts: each bot level is clearly stronger than the one below', () => {
  it('hard against three normals', () => expect(share('hard', 'normal', 40)).toBeGreaterThan(0.55), 60_000);
  it('normal against three easy ones', () => expect(share('normal', 'easy', 200)).toBeGreaterThan(0.5), 30_000);
});
