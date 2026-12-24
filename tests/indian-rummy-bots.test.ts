import { describe, expect, it } from 'vitest';
import { makeDeck, shuffledDeck, type Card } from '../src/cards/deck';
import game from '../src/games/indian-rummy';
import { botMove } from '../src/games/indian-rummy/bot';
import { cardsMissing, cardType } from '../src/games/indian-rummy/distance';
import { apply, init, parseSettings, view, type IRState } from '../src/games/indian-rummy/engine';
import { bestGrouping, validateDeclaration } from '../src/games/indian-rummy/melds';
import { makeRng } from '../src/games/rng';
import type { BotLevel, PlayerInfo } from '../src/games/types';

const players = (n: number): PlayerInfo[] => Array.from({ length: n }, (_, seat) => ({ seat, name: `P${seat}`, kind: 'bot', botLevel: 'normal' }));
const start = (n: number, seed: number) => init(players(n), parseSettings({ mode: 'pool101', turnTimer: 0 }), seed, 0);

/** Share of seeded Pool 101 matches won by one `a` against `b` in every other seat. Each deal order is played once from every seat. */
const duel = (a: BotLevel, b: BotLevel, n: number, matches: number): number => {
  let won = 0;
  for (let g = 0; g < matches; g++) {
    const hero = g % n;
    const rng = makeRng(g * 31 + 5);
    let s = start(n, 7919 * Math.floor(g / n) + 1);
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
// Measured on seeds not used for tuning: hard beats normal 63% heads-up and 47% with four players (25% would be even),
// normal beats easy 89%. The floors leave room for ordinary bot changes.
describe('indian rummy: each bot level is clearly stronger than the one below', () => {
  it.each([
    ['hard', 'normal', 2, 70, 0.53],
    ['hard', 'normal', 4, 40, 0.36],
    ['normal', 'easy', 2, 50, 0.65],
  ] as const)('%s beats %s with %i players', (a, b, n, matches, atLeast) => {
    expect(duel(a, b, n, matches)).toBeGreaterThan(atLeast);
  }, 30_000);
});

describe('indian rummy: how far a hand is from declaring', () => {
  const count = (h: string, w = '5') => cardsMissing(h.split(' '), w).count;

  it('counts the cards still needed', () => {
    expect(count('2H 3H 4H 6S 7S 8S 9D 9C 9H KS KH KD KC')).toBe(0);
    expect(count('2H 3H 4H 6S 7S 8S 9D 9C JH KS KH KD KC')).toBe(1);
    expect(count('2H 3H 4H 6S X1 8S 9D 9C 9H KS KH KD KC')).toBe(0); // a joker fills the second run
    expect(count('2H X1 4H 6S 5D 8S 9D 9C 9H KS KH KD KC')).toBe(1); // but never the pure one
    expect(count('6H 5H 4H 6S 7S 8S 9D 9C 9H KS KH KD KC')).toBe(0); // the joker rank as itself
    expect(count('2H 2S 2D 4H 4S 4D 9D 9C 9H KS KH KD KC')).toBe(2); // sets alone do not count: two threes make two runs
  });

  it('agrees with the scoring and falls one card at a time', () => {
    const rng = makeRng(4);
    const types = [...new Set(makeDeck({ jokers: 1 }))];
    let missed = 0;
    let asked = 0;
    for (let i = 0; i < 25; i++) {
      let hand: Card[] = shuffledDeck(rng, { decks: 1 + (i % 2), jokers: 1 }).slice(0, 13);
      for (let { count: left, helps } = cardsMissing(hand, '5', true); left > 0; { count: left, helps } = cardsMissing(hand, '5', true)) {
        const closer = types.filter((c) => {
          const now = cardsMissing([...hand, c], '5').count;
          expect(now).toBeGreaterThanOrEqual(left - 1);
          asked++;
          if (now < left !== (helps![cardType(c)] === 1)) missed++;
          return now < left;
        });
        const c = closer[0]!;
        hand = hand.map((_, k) => [...hand.slice(0, k), ...hand.slice(k + 1), c]).find((h) => cardsMissing(h, '5').count === left - 1)!;
      }
      const g = bestGrouping(hand, '5');
      expect(g.deadwood).toEqual([]);
      expect(validateDeclaration(g.groups, '5')).toBe(true);
    }
    expect(missed / asked).toBeLessThan(0.03); // the list of useful cards is a close estimate
  });
});

describe('indian rummy: the hard bot', () => {
  const hopeless = '2H 7H QH 4S 9S KS 3D 8D JD 6C TC AC 2C'.split(' ');
  const set = (n: number, o: Partial<IRState>): IRState => {
    const s = start(n, 3);
    const hands = s.hands.slice();
    hands[s.turn] = hopeless;
    return { ...s, wildRank: '5', wildCard: '5D', open: ['9H'], hands, ...o };
  };
  const move = (s: IRState) => botMove(view(s, s.turn), s.open, s.lastOpenPick, s.turn, 'hard', makeRng(1))!;

  it('drops a hopeless first hand, but not heads-up, later, or when the drop would knock it out', () => {
    expect(move(set(4, {})).t).toBe('drop');
    expect(move(set(2, {})).t).not.toBe('drop');
    expect(move(set(4, { hasDrawn: [true, true, true, true] })).t).not.toBe('drop');
    expect(move(set(4, { scores: [85, 85, 85, 85] })).t).not.toBe('drop');
  });

  it('decides the same whatever the hidden cards are', () => {
    for (let seed = 1; seed <= 30; seed++) {
      let s = start(2 + (seed % 4), seed);
      const rng = makeRng(seed);
      for (let k = 0; k < 12 && s.phase === 'play'; k++) {
        // Deal all cards this seat cannot see again.
        const hidden = [...s.deck, ...s.hands.flatMap((h, i) => (i === s.turn ? [] : h))];
        for (let i = hidden.length - 1; i > 0; i--) {
          const j = rng.int(i + 1);
          [hidden[i], hidden[j]] = [hidden[j]!, hidden[i]!];
        }
        const other = { ...s, hands: s.hands.map((h, i) => (i === s.turn ? h : hidden.splice(0, h.length))), deck: hidden };
        const a = move(s);
        expect(game.engine.bot(other, s.turn, 'hard', makeRng(1), 0)).toEqual(a);
        s = apply(s, s.turn, a, 0)!;
      }
    }
  });
});
