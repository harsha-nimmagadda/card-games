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
  summary,
  takenOpen,
  tick,
  view,
  type IRSettings,
  type IRState,
} from '../src/games/indian-rummy/engine';
import { botMove, findDeclaration } from '../src/games/indian-rummy/bot';
import { describeGroup, findFinish, groupBySuit, groupProblem, handNeeds, handPoints, suggestGroups } from '../src/games/indian-rummy/hand';
import { dropSpot, layoutHand, moveCard, tableLayout, type Box } from '../src/games/indian-rummy/layout';
import { seatStats } from '../src/games/indian-rummy/results';
import { makeRng } from '../src/games/rng';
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
    p2 = apply(p2, 1, { t: 'discard', card: p2.hands[1]![0]! }, 2150)!;
    p2 = apply(p2, 2, { t: 'drawDeck' }, 2160)!;
    p2 = apply(p2, 2, { t: 'discard', card: p2.hands[2]![0]! }, 2170)!;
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

describe('indian rummy house rules (approved for the polish pass)', () => {
  const COMPLETE = ['2H', '3H', '4H', '5S', '6S', '7S', '9D', '9C', '9H', 'KS', 'KH', 'KD', 'KC'];
  const JUNK = ['2D', '4D', '7D', '9S', 'JC', 'QH', 'TC', '3S', '5C', '8H', '2S', '3C', '8D'];
  const base = (o: Partial<IRState> = {}) => fixedState([COMPLETE, JUNK], { wildRank: 'A', wildCard: 'AD', deck: ['6C', 'JD'], open: ['4C'], openDealt: false, ...o });

  it('lets a player drop only before drawing', () => {
    for (const t of ['drawDeck', 'drawOpen'] as const) {
      const drawn = apply(base(), 0, { t }, 2000)!;
      expect(drawn.drawn).toBe(true);
      expect(apply(drawn, 0, { t: 'drop' }, 2100)).toBeNull();
    }
    expect(apply(base(), 0, { t: 'drop' }, 2000)!.scores[0]).toBe(20);
    expect(apply(base({ hasDrawn: [true, true] }), 0, { t: 'drop' }, 2000)!.scores[0]).toBe(40);
  });

  it('does not take back the card just picked from the open pile', () => {
    const s = apply(base(), 0, { t: 'drawOpen' }, 2000)!;
    expect(takenOpen(s)).toBe('4C');
    expect(apply(s, 0, { t: 'discard', card: '4C' }, 2100)).toBeNull();
    // finishing with it is a discard too
    const groups = [['2H', '3H', '4H'], ['5S', '6S', '7S'], ['9D', '9C', '9H'], ['KS', 'KH', 'KD', 'KC']];
    expect(apply(s, 0, { t: 'declare', discard: '4C', groups }, 2100)).toBeNull();
    // any other card is fine, and the lock is gone on the next turn
    let n = apply(s, 0, { t: 'discard', card: 'KC' }, 2100)!;
    expect(n.turn).toBe(1);
    n = apply(n, 1, { t: 'drawDeck' }, 2200)!;
    n = apply(n, 1, { t: 'discard', card: '2D' }, 2300)!;
    n = apply(n, 0, { t: 'drawDeck' }, 2400)!;
    expect(takenOpen(n)).toBeNull();
    expect(apply(n, 0, { t: 'discard', card: '4C' }, 2500)).not.toBeNull();
  });

  it('locks the twin of a picked card too (two packs)', () => {
    const s = apply(base({ hands: [['4C', ...COMPLETE.slice(1)], JUNK] }), 0, { t: 'drawOpen' }, 2000)!;
    expect(s.hands[0]!.filter((c) => c === '4C').length).toBe(2);
    expect(apply(s, 0, { t: 'discard', card: '4C' }, 2100)).toBeNull();
  });

  it('keeps a thrown joker on the pile, but lets the card turned up by the deal be taken', () => {
    for (const joker of ['AS', 'X1']) {
      const thrown = base({ open: ['4C', joker] });
      expect(view(thrown, 0).openLocked).toBe(true);
      expect(apply(thrown, 0, { t: 'drawOpen' }, 2000)).toBeNull();
      expect(apply(thrown, 0, { t: 'drawDeck' }, 2000)).not.toBeNull();
      const dealt = base({ open: [joker], openDealt: true });
      expect(view(dealt, 0).openLocked).toBe(false);
      expect(apply(dealt, 0, { t: 'drawOpen' }, 2000)).not.toBeNull();
    }
    // Throwing a joker onto the pile locks it for the next player.
    let s = apply(base({ hands: [['AS', ...COMPLETE.slice(1)], JUNK] }), 0, { t: 'drawDeck' }, 2000)!;
    s = apply(s, 0, { t: 'discard', card: 'AS' }, 2100)!;
    expect(apply(s, 1, { t: 'drawOpen' }, 2200)).toBeNull();
  });

  it('never leaves a player without a card to draw', () => {
    const s = base({ deck: [], open: ['AS'] });
    expect(view(s, 0).openLocked).toBe(false);
    for (const level of ['easy', 'normal', 'hard'] as const) {
      const a = botMove(view(s, 0), s.open, s.lastOpenPick, 0, level, makeRng(1))!;
      expect(apply(s, 0, a, 2000)).not.toBeNull();
    }
  });

  it('gives timed-out players a legal discard after taking the open card', () => {
    const s = apply(base({ turnTimer: 30 }), 0, { t: 'drawOpen' }, 2000)!;
    const out = tick(s, 2000 + 31000)!;
    expect(out.last!.kind).toBe('timeout');
    expect(out.last!.card).not.toBe('4C');
    expect(out.hands[0]!.length).toBe(13);
    expect(out.hands[0]).toContain('4C');
  });

  it('bots only make legal moves around locked cards', () => {
    // The only spare card is the one just taken: finish with another card if a run or set can spare one.
    const hand = ['2H', '3H', '4H', '5S', '6S', '7S', '8S', '9D', '9C', '9H', 'KS', 'KH', 'KD', '4C'];
    expect(findDeclaration(hand, 'A')!.discard).toBe('4C');
    const other = findDeclaration(hand, 'A', '4C');
    expect(other === null || other.discard !== '4C').toBe(true);
    const s = base({ hands: [hand.slice(0, 13), JUNK], drawn: true, last: { seat: 0, kind: 'drawOpen', card: '4C' } });
    const now = { ...s, hands: [hand, JUNK] };
    for (const level of ['easy', 'normal', 'hard'] as const) {
      const a = botMove(view(now, 0), now.open, now.lastOpenPick, 0, level, makeRng(5))!;
      expect(apply(now, 0, a, 2100)).not.toBeNull();
    }
  });

  it('every bot move is legal over many deals, also when the turn limit plays for a person', () => {
    let taken = 0;
    for (let seed = 1; seed <= 24; seed++) {
      const n = 2 + (seed % 5);
      let s = init(players(n), parseSettings({ mode: 'deals2' }), seed, 0);
      const rng = makeRng(seed);
      let guard = 0;
      while (s.phase !== 'over' && guard++ < 4000) {
        if (s.phase === 'dealOver') {
          s = apply(s, 0, { t: 'next' }, 0)!;
          continue;
        }
        const level = (['easy', 'normal', 'hard'] as const)[(seed + s.turn) % 3]!;
        const a = botMove(view(s, s.turn), s.open, s.lastOpenPick, s.turn, level, rng)!;
        if (a.t === 'drawOpen') taken++;
        const next = apply(s, s.turn, a, 0);
        expect(next, JSON.stringify(a)).not.toBeNull();
        s = next!;
        expect(parseView(JSON.parse(JSON.stringify(view(s, s.turn))))).not.toBeNull();
      }
      expect(s.phase).toBe('over');
      expect(s.history.length).toBe(2);
    }
    expect(taken).toBeGreaterThan(20);
  });

  it('records each deal for the score ticket', () => {
    let s = base({ deck: ['JC'] });
    s = { ...s, hands: [COMPLETE.slice(), JUNK.slice(), JUNK.slice()], names: ['A', 'B', 'C'] } as IRState;
    for (const k of ['scores', 'dealPoints', 'turns', 'consecutiveTimeouts'] as const) s = { ...s, [k]: [0, 0, 0] };
    for (const k of ['dropped', 'invalidDeclared', 'eliminated', 'hasDrawn'] as const) s = { ...s, [k]: [false, false, false] };
    s = apply({ ...s, turn: 1, lastOpenPick: [null, null, null] }, 1, { t: 'drop' }, 0)!;
    s = apply({ ...s, turn: 0 }, 0, { t: 'drawDeck' }, 0)!;
    s = apply(s, 0, { t: 'declare', discard: 'JC', groups: [['2H', '3H', '4H'], ['5S', '6S', '7S'], ['9D', '9C', '9H'], ['KS', 'KH', 'KD', 'KC']] }, 0)!;
    expect(s.phase).toBe('dealOver');
    expect(s.history).toEqual([{ points: [0, 20, 80], winner: 0, declared: true, turns: 1, saved: [0, 60, 0] }]);
    expect(seatStats(s.history, 3)).toEqual([
      { dealsWon: 1, fastest: 1, saved: 0 },
      { dealsWon: 0, fastest: null, saved: 60 },
      { dealsWon: 0, fastest: null, saved: 0 },
    ]);
    const v = view(s, 1);
    expect(parseView(JSON.parse(JSON.stringify(v)))).toEqual(v);
    expect(parseView({ ...v, history: [{ ...v.history[0]!, points: [0] }] })).toBeNull();
    expect(parseView({ ...v, openLocked: 1 })).toBeNull();
    expect(summary(v).toAct).toEqual([0, 1, 2]);
    expect(summary(v).quiet).toBe(true);
  });

  it('explains why the match ended', () => {
    const pool = apply(base({ scores: [90, 5] }), 0, { t: 'drop' }, 0)!;
    expect(summary(view(pool, null)).outcome).toEqual({ winners: [1], text: 'P1 finished on 5 points. Everyone else reached 101 and is out.' });
    const deals = apply({ ...base({ scores: [1, 5], deal: 2 }), mode: 'deals2' }, 0, { t: 'drop' }, 0)!;
    expect(summary(view(deals, null)).outcome!.text).toBe('P1 has the lowest total after 2 deals: 5 points.');
  });
});

describe('indian rummy hand reading', () => {
  it('says in plain words why a group does not count', () => {
    const why = (c: string[], w = '9') => groupProblem(c, w)[0];
    expect(why(['4H'])).toBe('Needs 2 more');
    expect(why(['4H', '5H'])).toBe('Needs 1 more');
    expect(why(['4H', '4S'])).toBe('Needs 1 more');
    expect(why(['4H', 'KS'])).toBe('No match');
    expect(why(['5H', '7H', '8H'])).toBe('Missing 6♥');
    expect(why(['5H', '8H', 'JH'])).toBe('4 cards missing');
    expect(why(['QH', 'KH', '2H'], '9')).toBe('9 cards missing');
    expect(why(['KH', 'AH', '2H'])).toBe('No run over K, A, 2');
    expect(why(['7H', '7H', '7S'])).toBe('Two 7♥ in one group');
    expect(why(['4H', '4H', '5H'])).toBe('Two 4♥ in one group');
    expect(why(['7H', '7S', '7D', '7C', 'X1'])).toBe('A set is 4 cards at most');
    expect(why(['4H', '5S', '6H'])).toBe('Mixed suits');
    expect(why(['X1'])).toBe('Fits any group');
    for (const c of [['4H'], ['4H', '5H'], ['KH', 'AH', '2H'], ['4H', 'KS', '7D']]) {
      expect(describeGroup(c, '9').title.join(' ')).not.toMatch(/invalid/i);
    }
    expect(describeGroup(['4H', '5H', '6H'], '9').title[0]).toBe('Pure run');
  });

  it('tracks what a declaration still needs, the points at risk and the card to finish with', () => {
    expect(handNeeds([['2H', '3H', '4H'], ['5S', 'X1', '7S'], ['KS', 'KH']], 'A')).toEqual({ pure: true, second: true, grouped: 6 });
    expect(handNeeds([['2H', 'X2', '4H'], ['5S', 'X1', '7S']], 'A')).toEqual({ pure: false, second: false, grouped: 6 });
    const hand = ['2H', '3H', '4H', '5S', 'X1', '7S', 'KS', 'KH', 'KD', '8C', '4D', '2C', '9D'];
    expect(handPoints(hand, 'A')).toBe(23);
    expect(handPoints([...hand, 'QC'], 'A')).toBe(23);
    const groups = [['2H', '3H', '4H'], ['5S', '6S', '7S'], ['9D', '9C', '9H'], ['KS', 'KH', 'KD', 'KC'], ['8D']];
    expect(findFinish(groups, 'A', null)).toEqual([4, 0]);
    expect(findFinish(groups, 'A', '8D')).toBeNull();
    expect(findFinish([...groups.slice(0, 3), ['KS', 'KH', '8D', 'KD', 'KC']], 'A', null)).toEqual([3, 2]);
  });

  it('sorting never loses or invents a card', () => {
    const rng = makeRng(3);
    for (let i = 0; i < 60; i++) {
      const s = init(players(2 + (i % 5)), parseSettings({}), rng.int(1e6), 0);
      const hand = [...s.hands[0]!, s.deck[0]!];
      for (const gs of [suggestGroups(hand, s.wildRank), groupBySuit(hand, s.wildRank)]) {
        expect(gs.flat().sort()).toEqual(hand.slice().sort());
        expect(gs.every((g) => g.length > 0)).toBe(true);
      }
      // suggested runs and sets come first and stay valid after jokers are put in place
      const ok = suggestGroups(hand, s.wildRank).map((g) => classifyGroup(g, s.wildRank) !== 'invalid');
      expect(ok.lastIndexOf(true)).toBeLessThanOrEqual(ok.filter(Boolean).length);
    }
    expect(suggestGroups(['JS', 'KS', 'AS', '5C'], '5')[0]).toEqual(['JS', '5C', 'KS', 'AS']);
  });
});

describe('indian rummy layout', () => {
  const SIZES: [number, number][] = [[320, 440], [360, 515], [390, 720], [430, 800], [448, 270], [568, 268], [620, 312], [780, 340], [768, 900], [1024, 640], [1280, 675], [1920, 950]];
  const hit = (a: Box, b: Box) => a.x < b.x + b.w && b.x < a.x + a.w && a.y < b.y + b.h && b.y < a.y + a.h;

  it.each(SIZES)('nothing overlaps or leaves the table at %i x %i', (w, hgt) => {
    for (let n = 1; n <= 5; n++) {
      const l = tableLayout(w, hgt, n);
      const ph = l.pileW * 1.4;
      const pile = (p: { x: number; y: number }): Box => ({ x: p.x - l.pileW / 2 - 5, y: p.y - ph / 2 - 5, w: l.pileW + 10, h: ph + 5 + 19 });
      const parts: [string, Box][] = [
        ...l.opps.map((b, i): [string, Box] => [`opp${i}`, b]),
        ['wild', pile(l.wild)], ['deck', pile(l.deck)], ['open', pile(l.open)],
        ['prompt', l.prompt], ['me', l.me], ['hand', l.hand], ['help', l.help],
      ];
      if (l.ticket) parts.push(['ticket', l.ticket]);
      if (l.chai) parts.push(['chai', l.chai]);
      if (l.kind === 'side') parts.push(['sign', l.sign]);
      for (const [name, b] of parts) {
        expect(b.x >= 0 && b.y >= 0 && b.x + b.w <= w && b.y + b.h <= hgt, `${name} inside (${n})`).toBe(true);
      }
      for (let i = 0; i < parts.length; i++) for (let j = i + 1; j < parts.length; j++) expect(hit(parts[i]![1], parts[j]![1]), `${parts[i]![0]} / ${parts[j]![0]} (${n})`).toBe(false);
    }
  });

  it.each(SIZES)('hands of any shape fit at %i x %i', (w, hgt) => {
    const box = tableLayout(w, hgt, 5).hand;
    for (const sizes of [[13], [14], [4, 4, 3, 2], [3, 3, 3, 4, 1], [5, 5, 4], [1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1], [3, 3, 2, 2, 2, 1, 1], [10, 1, 1, 1, 1]]) {
      const l = layoutHand(sizes, box);
      const ch = l.cw * 1.4;
      l.groups.forEach((g) => {
        expect(g.x).toBeGreaterThanOrEqual(box.x - 0.5);
        expect(g.x + g.w).toBeLessThanOrEqual(box.x + box.w + 0.5);
        expect(g.cy - ch / 2 - l.lift).toBeGreaterThanOrEqual(box.y - 0.5);
        expect(g.cy + ch / 2 + l.labelH).toBeLessThanOrEqual(box.y + box.h + 0.5);
      });
    }
  });

  it('shows a wide strip of every card on phones', () => {
    const strip = (w: number, hgt: number, sizes: number[]) => layoutHand(sizes, tableLayout(w, hgt, 3).hand).groups[0]!.step;
    expect(strip(360, 515, [4, 4, 3, 2])).toBeGreaterThanOrEqual(26);
    expect(strip(620, 312, [4, 4, 3, 2])).toBeGreaterThanOrEqual(24);
  });

  it('drops a card where the finger points', () => {
    const box = tableLayout(360, 515, 3).hand;
    const sizes = [4, 4, 3, 3];
    const l = layoutHand(sizes, box);
    const g1 = l.groups[1]!;
    const from = { group: 0, index: 1 };
    expect(dropSpot(l, sizes, { x: g1.x + 1, y: g1.cy }, from)).toEqual({ group: 1, index: 0, fresh: false });
    expect(dropSpot(l, sizes, { x: g1.x + g1.w - 2, y: g1.cy }, from)).toEqual({ group: 1, index: 4, fresh: false });
    expect(dropSpot(l, sizes, { x: l.groups[0]!.x + 2, y: l.groups[0]!.cy }, from)).toEqual({ group: 0, index: 0, fresh: false });
    expect(dropSpot(l, sizes, { x: g1.x - l.gap / 2, y: g1.cy }, from)).toEqual({ group: 1, index: 0, fresh: true });
    expect(dropSpot(l, sizes, { x: 359, y: 510 }, from)!.fresh).toBe(true);

    const gs = [['a', 'b'], ['c'], ['d', 'e']];
    expect(moveCard(gs, { group: 0, index: 0 }, { group: 2, index: 1, fresh: false })).toEqual([['b'], ['c'], ['d', 'a', 'e']]);
    expect(moveCard(gs, { group: 1, index: 0 }, { group: 3, index: 0, fresh: true })).toEqual([['a', 'b'], ['d', 'e'], ['c']]);
    expect(moveCard(gs, { group: 1, index: 0 }, { group: 0, index: 2, fresh: false })).toEqual([['a', 'b', 'c'], ['d', 'e']]);
  });
});
