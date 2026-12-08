import { describe, expect, it } from 'vitest';
import game from '../src/games/go-fish';
import { ask, init, type GFState } from '../src/games/go-fish/engine';
import { MatchRunner } from '../src/shell/runner';
import type { BotLevel, PlayerInfo } from '../src/games/types';

const players = (n: number, bot?: BotLevel): PlayerInfo[] =>
  Array.from({ length: n }, (_, i) => ({ seat: i, name: `P${i}`, kind: bot ? 'bot' : 'human', botLevel: bot }));

/** A hand-built position: seat 0 to move. */
const fixed = (hands: string[][], deck: string[]): GFState => ({
  ...init(players(hands.length), { deal: 'auto' }, 1),
  hands,
  deck,
  books: hands.map(() => []),
  known: hands.map(() => []),
  turn: 0,
  over: false,
});

async function play(r: MatchRunner): Promise<void> {
  for (let i = 0; i < 5000 && !r.over; i++) await Promise.resolve();
}

describe('go fish engine', () => {
  it('deals 7 to 2–3 players and 5 to 4+, with all 52 cards accounted for', () => {
    for (const n of [2, 3, 4, 6]) {
      const s = init(players(n), { deal: 'auto' }, 42);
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
    const s = init(players(3), { deal: 'auto' }, 9);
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

  it.each([2, 3, 4, 6])('bots finish a %i-player game with all 13 books', async (n) => {
    const r = new MatchRunner(game, players(n, 'normal'), {}, { manual: true });
    await play(r);
    expect(r.over).toBe(true);
    const st = r.state as GFState;
    expect(st.books.reduce((a, b) => a + b.length, 0)).toBe(13);
    expect(r.summary().outcome!.winners.length).toBeGreaterThan(0);
    r.stop();
  });

  it('hard bot beats easy bot most of the time', async () => {
    let hard = 0;
    for (let g = 0; g < 300; g++) {
      const ps: PlayerInfo[] = [
        { seat: 0, name: 'hard', kind: 'bot', botLevel: 'hard' },
        { seat: 1, name: 'easy', kind: 'bot', botLevel: 'easy' },
      ];
      const r = new MatchRunner(game, ps, {}, { manual: true });
      await play(r);
      const b = (r.state as GFState).books;
      if (b[0]!.length > b[1]!.length) hard++;
      r.stop();
    }
    expect(hard).toBeGreaterThanOrEqual(165); // ~62% expected; 2-player Go Fish is mostly luck
  });
});
