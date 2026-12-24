import { describe, expect, it } from 'vitest';
import game from '../src/games/go-fish';
import { ask, beats, DEFAULT_SETTINGS, init, RECENT, type GFState } from '../src/games/go-fish/engine';
import { MatchRunner } from '../src/shell/runner';
import type { BotLevel, PlayerInfo } from '../src/games/types';

const players = (n: number, bot?: BotLevel): PlayerInfo[] =>
  Array.from({ length: n }, (_, i) => ({ seat: i, name: `P${i}`, kind: bot ? 'bot' : 'human', botLevel: bot }));

/** A hand-built position: seat 0 to move. */
const fixed = (hands: string[][], deck: string[]): GFState => ({
  ...init(players(hands.length), DEFAULT_SETTINGS, 1),
  hands,
  deck,
  books: hands.map(() => []),
  known: hands.map(() => []),
  log: [],
  restUntil: 0,
  turn: 0,
  over: false,
});

async function play(r: MatchRunner): Promise<void> {
  for (let i = 0; i < 5000 && !r.over; i++) await Promise.resolve();
}

describe('go fish engine', () => {
  it('deals 7 to 2–3 players and 5 to 4+, with all 52 cards accounted for', () => {
    for (const n of [2, 3, 4, 6]) {
      const s = init(players(n), DEFAULT_SETTINGS, 42);
      const inHands = s.hands.reduce((a, h) => a + h.length, 0) + s.books.reduce((a, b) => a + b.length * 4, 0);
      expect(inHands + s.deck.length).toBe(52);
      if (s.books.every((b) => b.length === 0)) expect(s.hands[1]!.length).toBe(n <= 3 ? 7 : 5);
    }
  });

  it('a hit hands over every card of the rank and keeps the turn', () => {
    const s = fixed([['7H', '2C'], ['7S', '7D', 'KC']], ['3C', '4C']);
    const t = ask(s, 0, 1, '7')!;
    expect(t.hands[0]!.sort()).toEqual(['2C', '7D', '7H', '7S']);
    expect(t.hands[1]).toEqual(['KC']);
    expect(t.turn).toBe(0);
    expect(t.last).toMatchObject({ got: 2, lucky: false });
  });

  it('go fish draws a card and passes the turn unless it was the asked rank', () => {
    const s = fixed([['7H', '2C'], ['KS']], ['3C', '9D']);
    const t = ask(s, 0, 1, '7')!;
    expect(t.hands[0]).toContain('9D'); // drawn from the end of the deck
    expect(t.turn).toBe(1);
    const lucky = ask(fixed([['7H', '2C'], ['KS']], ['3C', '7D']), 0, 1, '7')!;
    expect(lucky.turn).toBe(0);
    expect(lucky.last!.lucky).toBe(true);
  });

  it('completing four of a kind makes a book', () => {
    const s = fixed([['7H', '7C', '7D', '2C'], ['7S', 'KC']], ['3C']);
    const t = ask(s, 0, 1, '7')!;
    expect(t.books[0]).toEqual(['7']);
    expect(t.hands[0]).toEqual(['2C']);
    expect(t.last!.books).toEqual(['7']);
  });

  it('rejects illegal asks', () => {
    const s = fixed([['7H'], ['7S'], []], ['3C']);
    expect(ask(s, 1, 0, '7')).toBeNull(); // not your turn
    expect(ask(s, 0, 0, '7')).toBeNull(); // yourself
    expect(ask(s, 0, 1, 'K')).toBeNull(); // rank you don't hold
    expect(ask(s, 0, 2, '7')).toBeNull(); // empty-handed target
    expect(game.engine.parseAction({ t: 'ask', target: 1, rank: 'Z' })).toBeNull();
    expect(game.engine.parseAction({ t: 'ask', target: 1, rank: 'Q' })).toEqual({ t: 'ask', target: 1, rank: 'Q' });
  });

  it('views hide other hands; parseView round-trips and rejects junk', () => {
    const s = init(players(3), DEFAULT_SETTINGS, 9);
    const v = game.engine.view(s, 1);
    expect(Array.isArray(v.hands[1])).toBe(true);
    expect(typeof v.hands[0]).toBe('number');
    expect(typeof v.hands[2]).toBe('number');
    const json = JSON.stringify(v);
    for (const c of [...s.hands[0]!, ...s.hands[2]!, ...s.deck]) expect(json).not.toContain(`"${c}"`);
    expect(game.engine.parseView(JSON.parse(JSON.stringify(v)))).toEqual(v);
    const full = game.engine.view(s, null);
    expect(game.engine.parseView(JSON.parse(JSON.stringify(full)))).toEqual(full);
    expect(game.engine.parseView({ ...v, hands: [['ZZ'], 3, 3] })).toBeNull();
    expect(game.engine.parseView({ ...v, turn: 7 })).toBeNull();
    expect(game.engine.parseView(null)).toBeNull();
  });

  it('nobody may act while the picture of an ask is running, then the tick goes on', () => {
    const e = game.engine;
    const s = fixed([['7H', '2C'], ['KS', '3D']], ['3C', '9D']);
    const t = e.apply(s, 0, { t: 'ask', target: 1, rank: '7' }, 1000)!;
    const v = e.view(t, 1);
    expect(v.resting).toBe(true);
    expect(e.summary(v).toAct).toEqual([]);
    expect(e.summary(v).status).toBe('P0 asks P1 for 7s'); // the answer is not given away
    expect(e.apply(t, 1, { t: 'ask', target: 0, rank: 'K' }, 1100)).toBeNull();
    const end = 1000 + beats(t.last!).end;
    expect(e.tick!(t, end - 1)).toBeNull();
    const u = e.tick!(t, end)!;
    expect(e.summary(e.view(u, 1))).toMatchObject({ toAct: [1], outcome: null });
    expect(e.summary(e.view(u, 0)).lingerMs).toBeGreaterThan(0); // pass & play: time to see the fished card
    expect(e.tick!(u, end + 1000)).toBeNull();
    // Whoever goes on keeps the turn meanwhile (no second "Your turn!"), but cannot act yet.
    const luck = e.apply(fixed([['7H', '2C'], ['KS', '3D']], ['3C', '7D']), 0, { t: 'ask', target: 1, rank: '7' }, 1000)!;
    expect(e.summary(e.view(luck, 1)).toAct).toEqual([0]);
    expect(e.apply(luck, 0, { t: 'ask', target: 1, rank: '2' }, 1100)).toBeNull();
  });

  it('only the asker learns which card was fished', () => {
    const e = game.engine;
    const t = ask(fixed([['7H', '2C'], ['KS'], ['4S']], ['3C', '9D']), 0, 1, '7')!;
    expect(e.view(t, 0).last!.drew).toBe('9D');
    for (const seat of [1, 2]) expect(JSON.stringify(e.view(t, seat))).not.toContain('9D');
    expect(JSON.stringify(t.log)).not.toContain('9D');
  });

  it('the match ends only after the last fish was shown, with who caught best', () => {
    const e = game.engine;
    const s: GFState = { ...fixed([['7H', '7C', '7D'], ['7S']], []), books: [[...'A23456'], [...'89TJQK']] };
    const t = e.apply({ ...s, known: [[], ['7']] }, 0, { t: 'ask', target: 1, rank: '7' }, 500)!;
    expect(e.summary(e.view(t, 1)).outcome).toBeNull();
    expect(e.view(t, 1).stats).toBeNull();
    const u = e.tick!(t, 500 + beats(t.last!).end)!;
    expect(e.summary(e.view(u, 1)).outcome).toEqual({ winners: [0], text: 'P0 wins with 7 fish on the string' });
    expect(e.view(u, 1).stats).toEqual({ lucky: [0, 0], remembered: [1, 0], taken: [1, 0] });
    expect(e.parseView(JSON.parse(JSON.stringify(e.view(u, 1))))).not.toBeNull();
  });

  it('whoever gives the last card away takes one from the pond; without a pond they are skipped', () => {
    const t = ask(fixed([['7H', '2C'], ['7S'], ['4S']], ['3C', '9D']), 0, 1, '7')!;
    expect(t.hands[1]).toEqual(['9D']);
    expect(t.last!.refills).toEqual([1]);
    const dry = ask(fixed([['7H', '2C'], ['7S'], ['4S', '2D']], []), 0, 1, '7')!;
    expect(dry.hands[1]).toEqual([]);
    const miss = ask({ ...dry, restUntil: 0 }, 0, 2, '7')!;
    expect(miss.last).toMatchObject({ got: 0, fished: false, lucky: false });
    expect(miss.turn).toBe(2);
  });

  it('the memory strip shows the last asks, or nothing when it is switched off', () => {
    const e = game.engine;
    for (const memory of [true, false]) {
      let s = init(players(3, 'easy'), { ...DEFAULT_SETTINGS, memory }, 5);
      const rng = { next: () => 0.5, int: () => 0 };
      for (let i = 0; i < 20 && !s.over; i++) s = e.apply(s, s.turn, e.bot(s, s.turn, 'easy', rng, 0)!, 0)!;
      const v = e.view(s, 1);
      expect(v.recent.length).toBe(memory ? RECENT : 0);
      expect(v.known === null).toBe(!memory);
      expect(e.parseView(JSON.parse(JSON.stringify(v)))).toEqual(v);
      expect(e.parseView({ ...v, last: { ...v.last, got: 9 } })).toBeNull();
      expect(e.parseView({ ...v, recent: [{}] })).toBeNull();
    }
  });

  it.each([2, 3, 4, 6])('bots finish a %i-player game with all 13 books', async (n) => {
    const r = new MatchRunner(game, players(n, 'normal'), {}, { manual: true });
    await play(r);
    expect(r.over).toBe(true);
    const st = r.state as GFState;
    expect(st.books.reduce((a, b) => a + b.length, 0)).toBe(13);
    expect(r.summary().outcome!.winners.length).toBeGreaterThan(0);
    r.stop();
  });
});
