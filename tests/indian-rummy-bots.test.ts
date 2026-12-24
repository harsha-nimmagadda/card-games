import { describe, expect, it } from 'vitest';
import game from '../src/games/indian-rummy';
import { apply, init, parseSettings } from '../src/games/indian-rummy/engine';
import { makeRng } from '../src/games/rng';
import type { BotLevel, PlayerInfo } from '../src/games/types';

const players: PlayerInfo[] = [0, 1].map((seat) => ({ seat, name: `P${seat}`, kind: 'bot', botLevel: 'normal' }));

/** Share of seeded Pool 101 matches won by the first level. Each deal order is played twice with the seats swapped. */
const duel = (a: BotLevel, b: BotLevel, matches: number): number => {
  let won = 0;
  for (let g = 0; g < matches; g++) {
    const hero = g % 2;
    const rng = makeRng(g * 31 + 5);
    let s = init(players, parseSettings({ mode: 'pool101', turnTimer: 0 }), 7919 * (g >> 1) + 1, 0);
    for (let moves = 0; s.phase !== 'over'; moves++) {
      if (moves > 8000) throw new Error(`match ${g} never ends`);
      if (s.phase === 'dealOver') s = apply(s, 0, { t: 'next' }, 0)!;
      else s = apply(s, s.turn, game.engine.bot(s, s.turn, s.turn === hero ? a : b, rng, 0)!, 0)!;
    }
    if (s.winnerSeats!.includes(hero)) won++;
  }
  return won / matches;
};

// In a file of its own so it runs beside the other tests; seeded, so the result never changes by chance.
// Measured over 250 to 330 matches: hard 83%, normal 84%. The floor leaves room for ordinary bot changes.
describe('indian rummy: bots with a plan beat the easy bot', () => {
  it.each([
    ['hard', 'easy'],
    ['normal', 'easy'],
  ] as const)('%s beats %s', (a, b) => {
    expect(duel(a, b, 60)).toBeGreaterThan(0.65);
  }, 60_000);
});
