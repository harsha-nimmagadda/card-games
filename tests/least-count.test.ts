import { describe, expect, it } from 'vitest';
import game from '../src/games/least-count';
import {
  apply,
  callShow,
  canShow,
  cardValue,
  DEFAULT_SETTINGS,
  discardCards,
  handValue,
  init,
  nextRound,
  parseSettings,
  pickFromDeck,
  pickFromDiscard,
  ROUND_OVER_MS,
  tick,
  type LCSettings,
  type LCState,
} from '../src/games/least-count/engine';
import type { BotLevel, PlayerInfo } from '../src/games/types';
import { MatchRunner } from '../src/shell/runner';

const players = (n: number, bot?: BotLevel): PlayerInfo[] =>
  Array.from({ length: n }, (_, i) => ({ seat: i, name: `P${i}`, kind: bot ? 'bot' : 'human', botLevel: bot }));

const fixed = (
  hands: string[][],
  opts: Omit<Partial<LCState>, 'settings'> & { settings?: Partial<LCSettings> } = {},
): LCState => {
  const settings = { ...DEFAULT_SETTINGS, ...opts.settings };
  const base = init(players(hands.length), settings, 1);
  return {
    ...base,
    ...opts,
    settings,
    hands,
  };
};

async function play(r: MatchRunner, advanceClock: (ms: number) => void, cap = 10000): Promise<void> {
  for (let i = 0; i < cap && !r.over; i++) {
    await Promise.resolve();
    const st = r.state as LCState;
    if (st.phase === 'roundOver') {
      advanceClock(ROUND_OVER_MS + 100);
      r.tick();
    }
  }
}

describe('least count engine', () => {
  it('calculates card values per settings and jokers count 0', () => {
    const st11 = { ...DEFAULT_SETTINGS, face: '11-13' as const };
    const st10 = { ...DEFAULT_SETTINGS, face: '10' as const };
    const cut7 = '7H';

    expect(cardValue('AS', st11, null)).toBe(1);
    expect(cardValue('5D', st11, null)).toBe(5);
    expect(cardValue('TC', st11, null)).toBe(10);
    expect(cardValue('JS', st11, null)).toBe(11);
    expect(cardValue('QH', st11, null)).toBe(12);
    expect(cardValue('KD', st11, null)).toBe(13);

    expect(cardValue('JS', st10, null)).toBe(10);
    expect(cardValue('QH', st10, null)).toBe(10);
    expect(cardValue('KD', st10, null)).toBe(10);

    expect(cardValue('X1', st11, null)).toBe(0);
    expect(cardValue('X2', st10, cut7)).toBe(0);

    // Cut joker rank counts as 0 for all suits of that rank.
    expect(cardValue('7S', st11, cut7)).toBe(0);
    expect(cardValue('7D', st11, cut7)).toBe(0);
    expect(cardValue('8S', st11, cut7)).toBe(8);

    expect(handValue(['AS', '7C', 'X1', 'KH'], st11, cut7)).toBe(14);
    expect(handValue(['AS', '7C', 'X1', 'KH'], st10, cut7)).toBe(11);
  });

  it('auto-selects 1 deck for 2-4 players and 2 decks for 5-6 players', () => {
    for (const n of [2, 3, 4, 5, 6]) {
      const s = init(players(n), DEFAULT_SETTINGS, 42);
      const decks = n >= 5 ? 2 : 1;
      const expectedTotal = decks * 54;
      const inHands = s.hands.reduce((sum, h) => sum + h.length, 0);
      expect(inHands + s.deck.length + (s.cutJoker ? 1 : 0)).toBe(expectedTotal);
      expect(s.cutJoker).not.toBeNull();
      expect(s.hands.every((h) => h.length === 7)).toBe(true);
    }

    const noJokers = init(players(3), { ...DEFAULT_SETTINGS, deal: 5, printedJokers: false, cutJoker: false }, 7);
    expect(noJokers.cutJoker).toBeNull();
    expect(noJokers.hands.reduce((sum, h) => sum + h.length, 0) + noJokers.deck.length).toBe(52);
    expect(noJokers.hands.every((h) => h.length === 5)).toBe(true);
  });

  it('allows single and same-rank set discards, and rejects illegal discards', () => {
    const s = fixed([['7H', '7D', 'KC', 'AS'], ['2S', '3H', '4D']], {
      turn: 0,
      subPhase: 'discard',
      deck: ['9C', '8C'],
    });

    // Single discard transitions to pick subPhase.
    const single = discardCards(s, 0, ['KC'])!;
    expect(single).not.toBeNull();
    expect(single.hands[0]).toEqual(['7H', '7D', 'AS']);
    expect(single.currentDiscard).toEqual(['KC']);
    expect(single.subPhase).toBe('pick');
    expect(single.turn).toBe(0);

    // Same-rank set discard removes all selected cards.
    const set = discardCards(s, 0, ['7H', '7D'])!;
    expect(set).not.toBeNull();
    expect(set.hands[0]).toEqual(['KC', 'AS']);
    expect(set.currentDiscard).toEqual(['7H', '7D']);

    // Illegal: mixed ranks, empty, missing card, out of turn, wrong subPhase.
    expect(discardCards(s, 0, ['7H', 'KC'])).toBeNull();
    expect(discardCards(s, 0, ['7H', 'X1'])).toBeNull();
    expect(discardCards(s, 0, [])).toBeNull();
    expect(discardCards(s, 0, ['QS'])).toBeNull();
    expect(discardCards(s, 1, ['2S'])).toBeNull();
    expect(discardCards(single, 0, ['AS'])).toBeNull();
  });

  it('allows picking only from the deck or the previous player’s discard', () => {
    const s = fixed([['KH', '2C'], ['9S', '3D'], ['4C', '5C']], {
      turn: 0,
      subPhase: 'discard',
      prevDiscard: ['6H', '6D'],
      discardPile: ['QS'],
      deck: ['AC', 'TC'],
    });

    // Player 0 discards KH, then takes 6H from previous player's discard.
    const afterDiscard = discardCards(s, 0, ['KH'])!;
    // Cannot pick buried discardPile card or own just-discarded card.
    expect(pickFromDiscard(afterDiscard, 0, 'QS')).toBeNull();
    expect(pickFromDiscard(afterDiscard, 0, 'KH')).toBeNull();

    const afterPick = pickFromDiscard(afterDiscard, 0, '6H')!;
    expect(afterPick.hands[0]).toEqual(['2C', '6H']);
    // Unpicked 6D moves to discardPile; prevDiscard is now player 0's discard ['KH'].
    expect(afterPick.discardPile).toEqual(['QS', '6D']);
    expect(afterPick.prevDiscard).toEqual(['KH']);
    expect(afterPick.turn).toBe(1);
    expect(afterPick.subPhase).toBe('discard');
    expect(afterPick.turnsPlayed[0]).toBe(1);
    // Known public card tracked in view.
    expect(afterPick.knownInHand[0]).toEqual(['6H']);

    // Player 1 discards 9S and picks from deck; KH moves to discardPile.
    const p1Disc = discardCards(afterPick, 1, ['9S'])!;
    const p1Pick = pickFromDeck(p1Disc, 1)!;
    expect(p1Pick.hands[1]).toEqual(['3D', 'TC']);
    expect(p1Pick.discardPile).toEqual(['QS', '6D', 'KH']);
    expect(p1Pick.prevDiscard).toEqual(['9S']);
    expect(p1Pick.turn).toBe(2);
    expect(p1Pick.last).toEqual({
      type: 'turn',
      seat: 1,
      discarded: ['9S'],
      pickedFrom: 'deck',
      pickedCard: null,
    });
  });

  it('reshuffles old discardPile into deck when the deck runs out', () => {
    const s = fixed([['KH', '2C'], ['9S', '3D']], {
      turn: 0,
      subPhase: 'pick',
      currentDiscard: ['KH'],
      prevDiscard: ['8S'],
      discardPile: ['4H', '5D', '6C'],
      deck: [],
    });

    const t = pickFromDeck(s, 0)!;
    expect(t).not.toBeNull();
    expect(t.hands[0]).toHaveLength(3);
    const drawn = t.hands[0]![2]!;
    expect(['4H', '5D', '6C']).toContain(drawn);
    expect(t.deck).toHaveLength(2);
    // Remaining prevDiscard ('8S') moved into discardPile after reshuffle.
    expect(t.discardPile).toEqual(['8S']);
  });

  it('enforces Show legality (2nd turn+ and total <= showLimit)', () => {
    const s = fixed([['AS', '2C'], ['9S', 'KD']], {
      turn: 0,
      subPhase: 'discard',
      turnsPlayed: [0, 0],
      cutJoker: null,
      settings: { showLimit: 10 },
    });

    // First turn of round: Show not allowed even though total is 3 <= 10.
    expect(canShow(s, 0)).toBe(false);
    expect(callShow(s, 0, 1000)).toBeNull();

    // Second turn with total 3 <= 10: allowed.
    const s2 = { ...s, turnsPlayed: [1, 1] };
    expect(canShow(s2, 0)).toBe(true);

    // Over showLimit: not allowed.
    const high = fixed([['8S', '5C'], ['9S', 'KD']], {
      turn: 0,
      subPhase: 'discard',
      turnsPlayed: [1, 1],
      cutJoker: null,
      settings: { showLimit: 10 },
    });
    expect(canShow(high, 0)).toBe(false);
    expect(callShow(high, 0, 1000)).toBeNull();

    // During pick subPhase: not allowed.
    expect(canShow({ ...s2, subPhase: 'pick' }, 0)).toBe(false);
  });

  it('resolves successful Show and wrong Show (including ties and setting)', () => {
    // Strictly lowest: caller gets 0, others get their hand total.
    const good = fixed([['AS', '2C'], ['5S', '6D'], ['4H']], {
      turn: 0,
      subPhase: 'discard',
      turnsPlayed: [1, 1, 1],
      cutJoker: null,
      settings: { showLimit: 10, penalty: 40, elim: 200 },
    });
    const resGood = callShow(good, 0, 1000)!;
    expect(resGood.phase).toBe('roundOver');
    expect(resGood.roundResult).toEqual({
      caller: 0,
      wrongShow: false,
      handTotals: [3, 11, 4],
      roundPoints: [0, 11, 4],
    });
    expect(resGood.scores).toEqual([0, 11, 4]);

    // Tie is a wrong show! Default wrongShowOthersScore = false -> others get 0.
    const tied = fixed([['2S', '2C'], ['4D'], ['9H']], {
      turn: 0,
      subPhase: 'discard',
      turnsPlayed: [1, 1, 1],
      cutJoker: null,
      settings: { showLimit: 10, penalty: 40, wrongShowOthersScore: false },
    });
    const resTied = callShow(tied, 0, 1000)!;
    expect(resTied.roundResult).toEqual({
      caller: 0,
      wrongShow: true,
      handTotals: [4, 4, 9],
      roundPoints: [40, 0, 0],
    });
    expect(resTied.scores).toEqual([40, 0, 0]);

    // With wrongShowOthersScore = true, others add their totals too.
    const resTiedAll = callShow({ ...tied, settings: { ...tied.settings, wrongShowOthersScore: true } }, 0, 1000)!;
    expect(resTiedAll.roundResult!.roundPoints).toEqual([40, 4, 9]);
    expect(resTiedAll.scores).toEqual([40, 4, 9]);
  });

  it('handles elimination, dealer rotation, roundOver tick/next, and fixed-rounds mode', () => {
    const s = fixed([['2C'], ['KH', 'KD'], ['5S']], {
      turn: 0,
      dealer: 0,
      scores: [20, 80, 30],
      turnsPlayed: [1, 1, 1],
      cutJoker: null,
      settings: { elim: 100, showLimit: 10 },
    });

    // Seat 1 scores 26 -> 106 >= 100 -> eliminated! Seat 0 (20) and Seat 2 (35) continue.
    const ro = callShow(s, 0, 5000)!;
    expect(ro.eliminated).toEqual([false, true, false]);
    expect(ro.phase).toBe('roundOver');

    // Tick before ROUND_OVER_MS does nothing; tick at ROUND_OVER_MS starts next round.
    expect(tick(ro, 5000 + ROUND_OVER_MS - 1)).toBeNull();
    const r2 = tick(ro, 5000 + ROUND_OVER_MS)!;
    expect(r2.phase).toBe('play');
    expect(r2.round).toBe(2);
    // Dealer rotates skipping eliminated seat 1 -> seat 2 becomes dealer, seat 0 leads.
    expect(r2.dealer).toBe(2);
    expect(r2.hands[1]).toEqual([]);
    expect(r2.turn).toBe(0);

    // Also test { t: 'next' } action in roundOver, and final elimination ending match.
    const r2Next = apply(ro, 2, { t: 'next' }, 6000)!;
    expect(r2Next.round).toBe(2);

    const finalRound = fixed([['AS'], ['KH'], ['2D']], {
      turn: 0,
      scores: [20, 106, 95],
      eliminated: [false, true, false],
      turnsPlayed: [1, 0, 1],
      cutJoker: null,
      settings: { elim: 100 },
    });
    const overElim = callShow(finalRound, 0, 9000)!;
    expect(overElim.eliminated).toEqual([false, true, false]);
    // Seat 2 gets +2 -> 97 < 100, wait let's test elimination with 99 -> 101:
    const overElim2 = callShow({ ...finalRound, scores: [20, 106, 99] }, 0, 9000)!;
    expect(overElim2.eliminated).toEqual([false, true, true]);
    expect(overElim2.phase).toBe('over');
    expect(game.engine.summary(game.engine.view(overElim2, null)).outcome!.winners).toEqual([0]);

    // Fixed-rounds mode: ends on round === settings.rounds with lowest total winning.
    const fixedMode = fixed([['AS'], ['5D'], ['4C']], {
      turn: 0,
      round: 5,
      scores: [30, 15, 25],
      turnsPlayed: [1, 1, 1],
      cutJoker: null,
      settings: { elim: 'off', rounds: 5 },
    });
    const overFixed = callShow(fixedMode, 0, 10000)!;
    expect(overFixed.phase).toBe('over');
    // Scores: P0 = 30, P1 = 20, P2 = 29 -> P1 wins!
    expect(game.engine.summary(game.engine.view(overFixed, null)).outcome!.winners).toEqual([1]);
    expect(nextRound(overFixed)).toBeNull();
  });

  it('redacts hidden cards in views and parseView round-trips & rejects invalid payloads', () => {
    const s = init(players(3), DEFAULT_SETTINGS, 99);
    const v = game.engine.view(s, 1);
    expect(Array.isArray(v.hands[1])).toBe(true);
    expect(typeof v.hands[0]).toBe('number');
    expect(typeof v.hands[2]).toBe('number');
    const json = JSON.stringify(v);
    for (const c of [...s.hands[0]!, ...s.hands[2]!, ...s.deck, ...s.discardPile]) {
      expect(json).not.toContain(`"${c}"`);
    }

    expect(game.engine.parseView(JSON.parse(json))).toEqual(v);
    const full = game.engine.view(s, null);
    expect(game.engine.parseView(JSON.parse(JSON.stringify(full)))).toEqual(full);

    // Rejects tampered / invalid views.
    expect(game.engine.parseView(null)).toBeNull();
    expect(game.engine.parseView({ ...v, hands: [['ZZ'], 7, 7] })).toBeNull();
    expect(game.engine.parseView({ ...v, turn: 5 })).toBeNull();
    expect(game.engine.parseView({ ...v, phase: 'bogus' })).toBeNull();
    expect(game.engine.parseView({ ...v, settings: { ...v.settings, showLimit: 99 } })).toBeNull();

    // parseAction validation & parseSettings clamping.
    expect(game.engine.parseAction({ t: 'discard', cards: ['AS', 'AD'] })).toEqual({ t: 'discard', cards: ['AS', 'AD'] });
    expect(game.engine.parseAction({ t: 'discard', cards: [] })).toBeNull();
    expect(game.engine.parseAction({ t: 'pickDiscard', card: 'ZZ' })).toBeNull();
    expect(game.engine.parseAction({ t: 'show' })).toEqual({ t: 'show' });
    expect(parseSettings({ deal: 99, showLimit: 999, elim: 'nope' })).toEqual(DEFAULT_SETTINGS);
  });

  it('knocks out at 100 by default and collects match facts for the end only', () => {
    expect(DEFAULT_SETTINGS.elim).toBe(100);
    let s = fixed([['AS'], ['KH', 'KD'], ['5S']], { turn: 0, turnsPlayed: [1, 1, 1], cutJoker: null, scores: [10, 60, 99] });
    s = callShow(s, 0, 0)!;
    expect(s.eliminated).toEqual([false, false, true]);
    expect(game.engine.view(s, 0).stats).toBeNull();
    expect(s.stats).toEqual({ history: [[0, 0, 0], [10, 86, 104]], roundsWon: [1, 0, 0], wrongShows: [0, 0, 0], lightest: { seat: 0, total: 1, round: 1 } });
    const next = { ...nextRound(s)!, hands: [['9S'], ['2H'], []], turn: 0, turnsPlayed: [1, 1, 0], cutJoker: null, scores: [70, 86, 104] };
    const end = callShow(next, 0, 0)!;
    expect(end.phase).toBe('over');
    const v = game.engine.view(end, 0);
    expect(v.stats!.wrongShows).toEqual([1, 0, 0]);
    expect(game.engine.parseView(JSON.parse(JSON.stringify(v)))).toEqual(v);
    expect(game.engine.parseView({ ...v, stats: { ...v.stats, roundsWon: [1] } })).toBeNull();
    expect(game.engine.summary(v).lingerMs).toBeGreaterThan(2000);
  });

  it('lets a knocked-out person skip to the result once only bots are left', () => {
    const ps: PlayerInfo[] = [{ seat: 0, name: 'Me', kind: 'human' }, ...players(3, 'normal').slice(1)];
    const s = init(ps, DEFAULT_SETTINGS, 3);
    expect(apply(s, 0, { t: 'skip' }, 0)).toBeNull();
    const out = { ...s, eliminated: [true, false, false], hands: [[], s.hands[1]!, s.hands[2]!], scores: [120, 20, 30], turn: 1 };
    expect(game.engine.view(out, 0).canSkip).toBe(true);
    const end = apply(out, 0, { t: 'skip' }, 0)!;
    expect(end.phase).toBe('over');
    expect(game.engine.summary(game.engine.view(end, 0)).outcome!.winners[0]).toBeGreaterThan(0);
    // Rounds end sooner while a knocked-out person is watching.
    const ro = callShow({ ...out, hands: [[], ['AS'], ['9H']], turnsPlayed: [0, 1, 1] }, 1, 0)!;
    expect(ro.roundEndsAt).toBeLessThan(ROUND_OVER_MS);
  });

  it.each([2, 4, 6])('bots finish a %i-player match in elimination mode', async (n) => {
    let now = 1000;
    const r = new MatchRunner(game, players(n, 'normal'), {}, { manual: true, now: () => now });
    await play(r, (ms) => {
      now += ms;
    });
    expect(r.over).toBe(true);
    expect(r.summary().outcome!.winners.length).toBeGreaterThan(0);
    r.stop();
  });

  it('bots finish a fixed-rounds match (elim off)', async () => {
    let now = 1000;
    const r = new MatchRunner(game, players(4, 'normal'), { elim: 'off', rounds: 5 }, { manual: true, now: () => now });
    await play(r, (ms) => {
      now += ms;
    });
    expect(r.over).toBe(true);
    expect((r.state as LCState).round).toBe(5);
    expect(r.summary().outcome!.winners.length).toBeGreaterThan(0);
    r.stop();
  });
});
