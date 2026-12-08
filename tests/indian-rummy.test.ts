import { describe, expect, it } from 'vitest';
import game from '../src/games/indian-rummy';
import {
  apply,
  DEAL_OVER_WAIT_MS,
  init,
  INVALID_DECLARE_PENALTY,
  parseAction,
  parseSettings,
  parseView,
  tick,
  view,
  type IRSettings,
  type IRState,
} from '../src/games/indian-rummy/engine';
import { bestGrouping, classifyGroup, isPureSequence, isSequence, isSet, validateDeclaration } from '../src/games/indian-rummy/melds';
import type { BotLevel, PlayerInfo } from '../src/games/types';
import { MatchRunner } from '../src/shell/runner';

const players = (n: number, bot?: BotLevel): PlayerInfo[] =>
  Array.from({ length: n }, (_, i) => ({
    seat: i,
    name: `P${i}`,
    kind: bot ? 'bot' : 'human',
    botLevel: bot,
  }));

const fixedState = (
  hands: string[][],
  opts: Partial<IRState> = {},
  settings: Partial<IRSettings> = {},
): IRState => {
  const base = init(players(hands.length), parseSettings(settings), 7, 1000);
  return {
    ...base,
    hands: hands.map((h) => h.slice()),
    turn: 0,
    dealer: hands.length - 1,
    drawn: false,
    phase: 'play',
    ...opts,
  };
};

async function playBotMatch(r: MatchRunner<IRState>, advanceClock: (ms: number) => void, maxSteps = 8000): Promise<number> {
  let steps = 0;
  while (!r.over && steps < maxSteps) {
    await Promise.resolve();
    if (r.state.phase === 'dealOver') {
      advanceClock(DEAL_OVER_WAIT_MS + 100);
      r.tick();
    }
    steps++;
  }
  return steps;
}

describe('indian rummy melds & bestGrouping', () => {
  it('validates pure sequences (A-low, A-high, no wrap, wild rank natural self)', () => {
    expect(isPureSequence(['AH', '2H', '3H'])).toBe(true);
    expect(isPureSequence(['QH', 'KH', 'AH'])).toBe(true);
    expect(isPureSequence(['4H', '5H', '6H', '7H'])).toBe(true);
    // Wild rank card used as natural self is still pure
    expect(classifyGroup(['4H', '5H', '6H'], '5')).toBe('pure');
    // Invalid cases
    expect(isPureSequence(['KH', 'AH', '2H'])).toBe(false); // no wrap
    expect(isPureSequence(['AH', '2S', '3H'])).toBe(false); // mixed suits
    expect(isPureSequence(['4H', 'X1', '6H'])).toBe(false); // printed joker
    expect(isPureSequence(['4H', '4H', '5H'])).toBe(false); // duplicate rank
    expect(isPureSequence(['4H', '5H'])).toBe(false); // too short
  });

  it('validates impure sequences with jokers and rejects wrap/duplicates', () => {
    expect(isSequence(['2S', 'X1', '4S'], '9')).toBe(true);
    expect(isSequence(['QH', 'X1', 'AH'], '9')).toBe(true);
    expect(isSequence(['KH', 'AH', 'X1'], '9')).toBe(true);
    expect(isSequence(['4H', '5D', '6H'], '5')).toBe(true); // 5D is wild joker
    expect(isSequence(['X1', 'X2', '5D'], '5')).toBe(true); // 3 jokers
    expect(isSequence(['4H', '6H', 'X1', 'X2'], '9')).toBe(true);
    // Wrap invalid even with jokers
    expect(isSequence(['KH', 'AH', '2H', 'X1'], '9')).toBe(false);
    // Duplicate non-joker rank invalid
    expect(isSequence(['4H', '4H', 'X1'], '9')).toBe(false);
    // Mixed suits among naturals invalid
    expect(isSequence(['4H', '5S', 'X1'], '9')).toBe(false);
  });

  it('validates sets with jokers and rejects duplicate suits', () => {
    expect(isSet(['7H', '7S', '7D'], '9')).toBe(true);
    expect(isSet(['7H', '7S', '7D', '7C'], '9')).toBe(true);
    expect(isSet(['7H', '7S', 'X1'], '9')).toBe(true);
    expect(isSet(['7H', '5D', '5C', 'X1'], '5')).toBe(true);
    // Duplicate suits invalid when not wild
    expect(isSet(['7H', '7H', '7D'], '9')).toBe(false);
    expect(isSet(['7H', '7H', 'X1'], '9')).toBe(false);
    // Mixed ranks or wrong size invalid
    expect(isSet(['7H', '8S', 'X1'], '9')).toBe(false);
    expect(isSet(['7H', '7S'], '9')).toBe(false);
    expect(isSet(['7H', '7S', '7D', '7C', 'X1'], '9')).toBe(false);
  });

  it('validates declarations (13 cards, >= 2 sequences, >= 1 pure)', () => {
    const valid = [
      ['2H', '3H', '4H'], // pure
      ['5S', 'X1', '7S'], // impure seq
      ['9D', '9C', '9H'], // set
      ['KS', 'KH', 'KD', 'KC'], // set of 4
    ];
    expect(validateDeclaration(valid, 'A')).toBe(true);

    // No pure sequence -> invalid
    const noPure = [
      ['2H', 'X2', '4H'],
      ['5S', 'X1', '7S'],
      ['9D', '9C', '9H'],
      ['KS', 'KH', 'KD', 'KC'],
    ];
    expect(validateDeclaration(noPure, 'A')).toBe(false);

    // Only 1 sequence (even though pure) + sets -> invalid
    const oneSeq = [
      ['2H', '3H', '4H'],
      ['5S', '5H', '5D'],
      ['9D', '9C', '9H'],
      ['KS', 'KH', 'KD', 'KC'],
    ];
    expect(validateDeclaration(oneSeq, 'A')).toBe(false);

    // Wrong total card count -> invalid
    expect(validateDeclaration(valid.slice(0, 3), 'A')).toBe(false);
  });

  it('computes exact bestGrouping points on known hands', () => {
    // 1. No pure sequence: all cards count, jokers 0, cap 80
    const noPureHand = ['2H', '4H', '6H', '9S', 'TS', 'QS', 'KC', 'KD', 'KH', 'AC', 'AD', 'X1', '5C'];
    // Wild = '5' -> X1=0, 5C=0; 2+4+6 + 9+10+10 + 10+10+10 + 10+10 = 91 -> capped at 80
    const r1 = bestGrouping(noPureHand, '5');
    expect(r1.groups).toEqual([]);
    expect(r1.points).toBe(80);
    expect(r1.rawPoints).toBe(91);

    // 2. One pure sequence, no 2nd sequence: sets don't count, only pure sequence excluded
    const onePureHand = ['2H', '3H', '4H', 'KS', 'KH', 'KD', '9C', '5C', 'TC', '8D', '4D', '2S', '6S'];
    // Wild = 'A'; pure seq 2H-3H-4H excluded; remaining = 30+9+5+10+8+4+2+6 = 74
    const r2 = bestGrouping(onePureHand, 'A');
    expect(r2.groups.length).toBe(1);
    expect(r2.points).toBe(74);

    // 3. Pure sequence + 2nd sequence + set + deadwood
    const twoSeqHand = ['2H', '3H', '4H', '5S', 'X1', '7S', 'KS', 'KH', 'KD', '8C', '4D', '2C', '9D'];
    // Remaining deadwood: 8C+4D+2C+9D = 23
    const r3 = bestGrouping(twoSeqHand, 'A');
    expect(r3.points).toBe(23);
    expect(r3.groups.length).toBe(3);

    // 4. Wild rank card dual role: 5H can be natural in 4H-5H-6H (34 pts deadwood) OR joker in 9D-TD-[5H] (25 pts deadwood)!
    const dualHand = ['4H', '5H', '6H', '2S', '3S', '4S', '9D', 'TD', 'KC', 'KH', 'KS', '7C', '8C'];
    // Wild = '5': 2S-3S-4S is pure, so using 5H as joker in 9D-TD-[5H] leaves 4H+6H+7C+8C = 25 (beats 34)
    const r4 = bestGrouping(dualHand, '5');
    expect(r4.points).toBe(25);

    // 5. Spare 0-pt joker folded into meld for 0-point 13-card declaration
    const spareJokerHand = ['2H', '3H', '4H', '5S', '6S', '7S', '9D', '9C', '9H', 'KS', 'KH', 'KD', 'X1'];
    const r5 = bestGrouping(spareJokerHand, 'A');
    expect(r5.points).toBe(0);
    expect(r5.deadwood).toEqual([]);
    expect(validateDeclaration(r5.groups, 'A')).toBe(true);
  });

  it('runs bestGrouping in < 30 ms on complex 14-card hands', () => {
    const complex14 = ['2H', '3H', '4H', '5H', '6H', '7H', '8H', '9H', 'TH', 'JH', 'X1', 'X2', '5S', '5D'];
    const t0 = performance.now();
    const res = bestGrouping(complex14, '5');
    const elapsed = performance.now() - t0;
    expect(elapsed).toBeLessThan(30);
    expect(res.points).toBe(0);
  });
});

describe('indian rummy engine', () => {
  it('deals 13 cards each with 1 deck+joker for 2p and 2 decks+2 jokers for 3-6p', () => {
    const s2 = init(players(2), parseSettings({}), 11, 1000);
    expect(s2.hands.every((h) => h.length === 13)).toBe(true);
    expect(s2.hands.reduce((a, h) => a + h.length, 0) + s2.deck.length + s2.open.length + 1).toBe(53);

    for (const n of [3, 4, 6]) {
      const sn = init(players(n), parseSettings({}), 11 + n, 1000);
      expect(sn.hands.every((h) => h.length === 13)).toBe(true);
      expect(sn.hands.reduce((a, h) => a + h.length, 0) + sn.deck.length + sn.open.length + 1).toBe(106);
    }
  });

  it('sets wildRank to A when cut card is a printed joker', () => {
    // Check across many seeds until a printed joker is cut, plus verify rule directly.
    let foundJokerCut = false;
    for (let seed = 1; seed < 500; seed++) {
      const s = init(players(2), parseSettings({}), seed, 1000);
      if (s.wildCard === 'X1' || s.wildCard === 'X2') {
        expect(s.wildRank).toBe('A');
        foundJokerCut = true;
        break;
      }
    }
    expect(foundJokerCut).toBe(true);
  });

  it('reshuffles open pile (except top card) into closed deck when closed deck runs out', () => {
    const s = fixedState(
      [
        ['2H', '3H', '4H', '5S', '6S', '7S', '9D', '9C', '9H', 'KS', 'KH', 'KD', '2C'],
        ['2D', '3D', '4D', '5C', '6C', '7C', '8S', '8H', '8D', 'JS', 'JH', 'JD', '3C'],
      ],
      {
        deck: [],
        open: ['AS', '4C', '7D', 'TC'],
      },
    );
    const afterDraw = apply(s, 0, { t: 'drawDeck' }, 2000)!;
    expect(afterDraw).not.toBeNull();
    expect(afterDraw.drawn).toBe(true);
    expect(afterDraw.hands[0]!.length).toBe(14);
    expect(afterDraw.open).toEqual(['TC']); // top card stayed
    expect(afterDraw.deck.length).toBe(2); // 3 buried cards reshuffled, 1 drawn -> 2 left
  });

  it('applies first drop and middle drop penalties for Pool 101 and Pool 201', () => {
    const s101 = fixedState(
      [
        Array(13).fill('2H'),
        Array(13).fill('3H'),
        Array(13).fill('4H'),
      ],
      {},
      { mode: 'pool101' },
    );
    // Seat 0 first drop -> 20 pts, turn passes to seat 1
    const afterFirstDrop = apply(s101, 0, { t: 'drop' }, 2000)!;
    expect(afterFirstDrop.scores[0]).toBe(20);
    expect(afterFirstDrop.dropped[0]).toBe(true);
    expect(afterFirstDrop.turn).toBe(1);

    // Seat 1 draws and discards (so hasDrawn[1] becomes true), seat 2 draws and discards, now seat 1 drops -> middle drop 40 pts
    let cur = apply(afterFirstDrop, 1, { t: 'drawDeck' }, 2100)!;
    cur = apply(cur, 1, { t: 'discard', card: cur.hands[1]![0]! }, 2200)!;
    cur = apply(cur, 2, { t: 'drawDeck' }, 2300)!;
    cur = apply(cur, 2, { t: 'discard', card: cur.hands[2]![0]! }, 2400)!;
    const afterMiddleDrop = apply(cur, 1, { t: 'drop' }, 2500)!;
    expect(afterMiddleDrop.scores[1]).toBe(40);
    // Only seat 2 remains -> deal ends, seat 2 scores 0
    expect(afterMiddleDrop.phase).toBe('dealOver');
    expect(afterMiddleDrop.scores[2]).toBe(0);

    // Pool 201: 25 first drop / 50 middle drop
    const s201 = fixedState(
      [Array(13).fill('2H'), Array(13).fill('3H'), Array(13).fill('4H')],
      {},
      { mode: 'pool201' },
    );
    const p1 = apply(s201, 0, { t: 'drop' }, 2000)!;
    expect(p1.scores[0]).toBe(25);
    let p2 = apply(p1, 1, { t: 'drawDeck' }, 2100)!;
    p2 = apply(p2, 1, { t: 'drop' }, 2200)!;
    expect(p2.scores[1]).toBe(50);
  });

  it('penalizes invalid declaration with 80 pts and eliminates at pool threshold', () => {
    // 3 players in Pool 101: seat 0 already has 30 pts, declares invalidly (+80 -> 110 >= 101)
    const s = fixedState(
      [
        ['2H', '4H', '6H', '8S', 'TS', 'QS', '3D', '5D', '7D', '9C', 'JC', 'KC', '2S'],
        ['2D', '3D', '4D', '5C', '6C', '7C', '8H', '8D', '8C', 'JS', 'JH', 'JD', '3C'],
        ['AH', '2H', '3H', '4S', '5S', '6S', '9H', '9S', '9D', 'QS', 'QH', 'QD', '4C'],
      ],
      { scores: [30, 0, 0], wildRank: 'A', wildCard: 'AD' },
      { mode: 'pool101' },
    );
    const drawn = apply(s, 0, { t: 'drawDeck' }, 2000)!;
    const discard = drawn.hands[0]![13]!;
    const badGroups = [
      drawn.hands[0]!.slice(0, 3),
      drawn.hands[0]!.slice(3, 6),
      drawn.hands[0]!.slice(6, 9),
      drawn.hands[0]!.slice(9, 13),
    ];
    const afterBad = apply(drawn, 0, { t: 'declare', discard, groups: badGroups }, 2100)!;
    expect(afterBad.scores[0]).toBe(30 + INVALID_DECLARE_PENALTY);
    expect(afterBad.dropped[0]).toBe(true);
    expect(afterBad.phase).toBe('play'); // 2 players still active in deal
    expect(afterBad.turn).toBe(1);

    // Now test pool elimination when deal ends in 2-player Pool 101
    const s2 = fixedState(
      [
        ['2H', '3H', '4H', '5S', '6S', '7S', '9D', '9C', '9H', 'KS', 'KH', 'KD', '2C'],
        ['2D', '3D', '4D', '5C', '6C', '7C', '8H', '8D', '8C', 'JS', 'JH', 'JD', '3C'],
      ],
      { scores: [90, 0], wildRank: 'A', wildCard: 'AD' },
      { mode: 'pool101' },
    );
    const d2 = apply(s2, 0, { t: 'drawDeck' }, 2000)!;
    // Seat 0 drops on first turn (+20 -> 110 >= 101) -> eliminated -> seat 1 wins match!
    const dDrop = apply(s2, 0, { t: 'drop' }, 2000)!;
    expect(dDrop.scores[0]).toBe(110);
    expect(dDrop.eliminated[0]).toBe(true);
    expect(dDrop.phase).toBe('over');
    expect(dDrop.winnerSeats).toEqual([1]);
    expect(d2.drawn).toBe(true);
  });

  it('handles valid declaration, dealOver phase, and next/tick transition', () => {
    // Seat 0 valid 13-card hand + 1 discard; seat 1 has no pure sequence (sum = 81 -> capped at 80)
    const sValid = fixedState(
      [
        ['2H', '3H', '4H', '5S', '6S', '7S', '9D', '9C', '9H', 'KS', 'KH', 'KD', 'KC'],
        ['2D', '4D', '7D', '9S', 'JC', 'QH', 'TC', '3S', '5C', '8H', '2S', '3C', '8D'],
      ],
      { wildRank: 'A', wildCard: 'AD', deck: ['JC'], open: ['4C'] },
      { mode: 'deals2' },
    );
    const dValid = apply(sValid, 0, { t: 'drawDeck' }, 2000)!;
    const afterDecl = apply(
      dValid,
      0,
      {
        t: 'declare',
        discard: 'JC',
        groups: [
          ['2H', '3H', '4H'],
          ['5S', '6S', '7S'],
          ['9D', '9C', '9H'],
          ['KS', 'KH', 'KD', 'KC'],
        ],
      },
      2100,
    )!;
    expect(afterDecl.phase).toBe('dealOver');
    expect(afterDecl.scores[0]).toBe(0);
    expect(afterDecl.scores[1]).toBe(80); // 81 raw capped at 80
    expect(afterDecl.dealGroups![0]!.status).toBe('declared');

    // Wait 5s -> still dealOver; wait 6s -> deal 2 starts
    expect(tick(afterDecl, 2100 + 5000)).toBeNull();
    const deal2 = tick(afterDecl, 2100 + DEAL_OVER_WAIT_MS)!;
    expect(deal2.phase).toBe('play');
    expect(deal2.deal).toBe(2);
    expect(deal2.hands[0]!.length).toBe(13);

    // Or trigger immediately with { t: 'next' }
    const deal2Manual = apply(afterDecl, 1, { t: 'next' }, 3000)!;
    expect(deal2Manual.phase).toBe('play');
    expect(deal2Manual.deal).toBe(2);
  });

  it('handles turn timer timeouts and drops on 3 consecutive timeouts', () => {
    const s = init(players(2), parseSettings({ mode: 'pool101', turnTimer: 30 }), 12, 1000);
    const seat = s.turn;
    const opp = 1 - seat;

    // 1st timeout for `seat`
    expect(tick(s, 29000)).toBeNull();
    let cur = tick(s, 31000)!;
    expect(cur.last!.kind).toBe('timeout');
    expect(cur.turn).toBe(opp);
    expect(cur.consecutiveTimeouts[seat]).toBe(1);

    // Opponent acts manually
    cur = apply(cur, opp, { t: 'drawDeck' }, 32000)!;
    cur = apply(cur, opp, { t: 'discard', card: cur.hands[opp]![0]! }, 33000)!;
    expect(cur.turn).toBe(seat);

    // 2nd timeout for `seat`
    cur = tick(cur, 64000)!;
    expect(cur.consecutiveTimeouts[seat]).toBe(2);

    // Opponent acts manually
    cur = apply(cur, opp, { t: 'drawDeck' }, 65000)!;
    cur = apply(cur, opp, { t: 'discard', card: cur.hands[opp]![0]! }, 66000)!;

    // 3rd timeout for `seat` -> dropped (middle drop = 40 since seat auto-drew before)
    cur = tick(cur, 97000)!;
    expect(cur.last!.kind).toBe('timeoutDrop');
    expect(cur.scores[seat]).toBe(40);
    expect(cur.phase).toBe('dealOver');
  });

  it('redacts hidden hands/deck in view and validates parseView/parseAction', () => {
    const s = fixedState(
      [
        ['2H', '3H', '4H', '5S', '6S', '7S', '9D', '9C', '9H', 'KS', 'KH', 'KD', 'KC'],
        ['2D', '4D', '7D', '9S', 'JC', 'QH', 'TC', '3S', '5C', '8H', '6D', '3C', '8D'],
      ],
      { wildCard: 'AS', wildRank: 'A', deck: ['AD', 'AC', 'AH'], open: ['4C', '5D'] },
    );
    const v0 = view(s, 0);
    expect(Array.isArray(v0.hands[0])).toBe(true);
    expect(v0.hands[1]).toBe(13);
    expect(v0.deck).toBe(3);
    expect(v0.open).toBe('5D');
    const json = JSON.stringify(v0);
    // Secret cards in seat 1 hand, deck, and buried open card '4C' must not appear
    for (const secret of [...s.hands[1]!, ...s.deck, '4C']) {
      expect(json).not.toContain(`"${secret}"`);
    }

    expect(parseView(JSON.parse(json))).toEqual(v0);
    const full = view(s, null);
    expect(parseView(JSON.parse(JSON.stringify(full)))).toEqual(full);

    // Reject malformed views
    expect(parseView(null)).toBeNull();
    expect(parseView({ ...v0, turn: 5 })).toBeNull();
    expect(parseView({ ...v0, hands: [['ZZ'], 13] })).toBeNull();
    expect(parseView({ ...v0, wildRank: 'Z' })).toBeNull();
    expect(parseView({ ...v0, phase: 'bad' })).toBeNull();

    // Action parsing
    expect(parseAction({ t: 'drawDeck' })).toEqual({ t: 'drawDeck' });
    expect(parseAction({ t: 'discard', card: 'AS' })).toEqual({ t: 'discard', card: 'AS' });
    expect(parseAction({ t: 'discard', card: 'NOPE' })).toBeNull();
    expect(parseAction({ t: 'declare', discard: 'AS', groups: [['2H', '3H', '4H']] })).toBeNull(); // not 13 cards
  });
});

describe('indian rummy bot matches', () => {
  it.each([2, 4, 6])('bots finish Pool 101 match with %i players', async (n) => {
    let clock = 1000;
    const r = new MatchRunner<IRState>(
      game,
      players(n, 'normal'),
      { mode: 'pool101', turnTimer: 0 },
      { manual: true, now: () => clock },
    );
    await playBotMatch(r, (ms) => (clock += ms), 12000);
    expect(r.over).toBe(true);
    expect(r.summary().outcome!.winners.length).toBe(1);
    const winner = r.summary().outcome!.winners[0]!;
    expect(r.state.eliminated[winner]).toBe(false);
    expect(r.state.scores[winner]).toBeLessThan(101);
    r.stop();
  });

  it('bots finish Deals 2 match with lowest total winning', async () => {
    let clock = 1000;
    const r = new MatchRunner<IRState>(
      game,
      players(3, 'normal'),
      { mode: 'deals2', turnTimer: 0 },
      { manual: true, now: () => clock },
    );
    await playBotMatch(r, (ms) => (clock += ms), 12000);
    expect(r.over).toBe(true);
    expect(r.state.deal).toBe(2);
    const minScore = Math.min(...r.state.scores);
    expect(r.summary().outcome!.winners).toEqual(
      r.state.scores.map((s, i) => (s === minScore ? i : -1)).filter((i) => i >= 0),
    );
    r.stop();
  });

  it('bots finish Pool 201 match with 4 players', async () => {
    let clock = 1000;
    const r = new MatchRunner<IRState>(
      game,
      players(4, 'hard'),
      { mode: 'pool201', turnTimer: 0 },
      { manual: true, now: () => clock },
    );
    await playBotMatch(r, (ms) => (clock += ms), 20000);
    expect(r.over).toBe(true);
    expect(r.summary().outcome!.winners.length).toBe(1);
    const winner = r.summary().outcome!.winners[0]!;
    expect(r.state.scores[winner]).toBeLessThan(201);
    r.stop();
  });

  it('hard bot beats easy bot consistently in Pool 101', async () => {
    let hardWins = 0;
    const matches = 12;
    for (let m = 0; m < matches; m++) {
      let clock = 1000;
      const ps: PlayerInfo[] = [
        { seat: 0, name: 'Hard', kind: 'bot', botLevel: 'hard' },
        { seat: 1, name: 'Easy', kind: 'bot', botLevel: 'easy' },
      ];
      const r = new MatchRunner<IRState>(
        game,
        ps,
        { mode: 'pool101', turnTimer: 0 },
        { manual: true, now: () => clock },
      );
      await playBotMatch(r, (ms) => (clock += ms), 8000);
      if (r.over && r.summary().outcome!.winners.includes(0)) hardWins++;
      r.stop();
    }
    expect(hardWins).toBeGreaterThanOrEqual(9);
  });
});
