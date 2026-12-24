import { describe, expect, it } from 'vitest';
import game from '../src/games/bluff';
import type { BluffState } from '../src/games/bluff/engine';
import { makeRng } from '../src/games/rng';
import type { BotLevel, PlayerInfo } from '../src/games/types';

/** Share of matches in which the one bot of the first level is out of cards first. */
const share = (one: BotLevel, rest: BotLevel, n: number, matches: number): number => {
  const e = game.engine;
  const players: PlayerInfo[] = Array.from({ length: n }, (_, i) => ({ seat: i, name: `P${i}`, kind: 'bot', botLevel: 'normal' }));
  let won = 0;
  for (let g = 0; g < matches; g++) {
    const rng = makeRng(g * 31 + 5);
    const ask = (s: BluffState, seat: number) => e.bot(s, seat, seat === g % n ? one : rest, rng, 1e12);
    let s = e.init(players, game.settings.defaults, 7919 * Math.floor(g / n) + 1, 0);
    // Only the first place counts here.
    while (!s.finished.length) {
      if (s.restUntil > 0) {
        s = e.tick!(s, s.restUntil)!;
        continue;
      }
      const caller = s.windowOpen ? e.summary(e.view(s, null)).toAct.find((c) => ask(s, c)?.t === 'call') : undefined;
      if (caller !== undefined) s = e.apply(s, caller, { t: 'call' }, 0)!;
      else if (s.windowOpen) s = e.tick!(s, 1e13)!;
      else s = e.apply(s, s.turn, ask(s, s.turn)!, 0)!;
    }
    if (s.finished[0] === g % n) won++;
  }
  return won / matches;
};

describe('bluff: each bot level is clearly stronger than the one below', () => {
  it('hard against three normals', () => expect(share('hard', 'normal', 4, 200)).toBeGreaterThan(0.6), 30_000);
  it('hard against five normals', () => expect(share('hard', 'normal', 6, 60)).toBeGreaterThan(0.4), 30_000);
  it('normal against two easy', () => expect(share('normal', 'easy', 3, 300)).toBeGreaterThan(0.43), 30_000);
});
