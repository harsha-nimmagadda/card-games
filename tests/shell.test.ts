import { describe, expect, it } from 'vitest';
import { GAMES, getGame } from '../src/games/registry';
import { MatchRunner } from '../src/shell/runner';
import { turnLimitOf, uniqueNames, TURN_LIMIT_S } from '../src/shell/online';
import type { PlayerInfo } from '../src/games/types';

const people = (n: number, bots = 0): PlayerInfo[] =>
  Array.from({ length: n }, (_, seat) => ({ seat, name: `P${seat}`, kind: seat >= n - bots ? ('bot' as const) : ('human' as const), botLevel: seat >= n - bots ? ('normal' as const) : undefined }));

describe('online turn limit', () => {
  it('finishes the turn of a player who does nothing, and only then', () => {
    let t = 0;
    const g = getGame('go-fish')!;
    const r = new MatchRunner(g, people(2), g.settings.defaults, { manual: true, now: () => t, turnLimitMs: 60_000 });
    const start = r.state;
    r.tick();
    t = 59_000;
    r.tick();
    expect(r.state).toBe(start);
    t = 60_000;
    r.tick();
    expect(r.state).not.toBe(start);
    r.stop();
  });

  it('restarts when the player moves', () => {
    let t = 0;
    const g = getGame('least-count')!;
    const r = new MatchRunner(g, people(2), g.settings.defaults, { manual: true, now: () => t, turnLimitMs: 60_000 });
    r.tick();
    t = 50_000;
    const seat = r.summary().toAct[0]!;
    const a = g.engine.bot(r.state, seat, 'normal', { next: () => 0.5, int: () => 0 }, t);
    expect(r.submit(seat, a)).toBe(true);
    r.tick();
    const after = r.state;
    t = 70_000;
    r.tick();
    expect(r.state).toBe(after);
    r.stop();
  });

  it('is off by default', () => {
    let t = 0;
    const g = getGame('go-fish')!;
    const r = new MatchRunner(g, people(2), g.settings.defaults, { manual: true, now: () => t });
    const start = r.state;
    r.tick();
    t = 1e7;
    r.tick();
    expect(r.state).toBe(start);
    r.stop();
  });

  it('only accepts the known limit from the wire', () => {
    expect(turnLimitOf({ onlineTurn: TURN_LIMIT_S })).toBe(TURN_LIMIT_S);
    for (const bad of [null, {}, { onlineTurn: 1 }, { onlineTurn: '60' }]) expect(turnLimitOf(bad)).toBe(0);
  });
});

describe('pausing', () => {
  it('keeps the bluff window open while the device is being passed', () => {
    let t = 1000;
    const g = getGame('bluff')!;
    const r = new MatchRunner(g, people(3), g.settings.defaults, { manual: true, now: () => t });
    const s = r.state as { turn: number; hands: string[][]; window?: unknown };
    const card = s.hands[s.turn]![0]!;
    expect(r.submit(s.turn, { t: 'play', cards: [card], rank: card[0] })).toBe(true);
    const played = r.state;
    r.setPaused(true);
    t += 60_000;
    r.tick();
    r.setPaused(false);
    r.tick();
    expect(r.state).toBe(played);
    t += 60_000;
    r.tick();
    expect(r.state).not.toBe(played);
    r.stop();
  });
});

describe('names and hints', () => {
  it('numbers repeated names', () => {
    expect(uniqueNames(['Player', 'Player', 'player', 'Asha'])).toEqual(['Player', 'Player 2', 'player 3', 'Asha']);
    expect(uniqueNames(['a'.repeat(20), 'a'.repeat(20)])[1]!.length).toBeLessThanOrEqual(20);
  });

  it('every game names a turn seat that is allowed to act', () => {
    for (const g of GAMES) {
      const n = Math.max(g.minPlayers, 1);
      const r = new MatchRunner(g, people(n), g.settings.defaults, { manual: true, now: () => 0 });
      const sum = r.summary();
      if (sum.turnSeat !== undefined) expect(sum.toAct).toContain(sum.turnSeat);
      r.stop();
    }
  });
});
