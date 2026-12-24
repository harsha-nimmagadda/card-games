import { describe, expect, it } from 'vitest';
import { shuffledDeck, type Card } from '../src/cards/deck';
import { makeRng } from '../src/games/rng';
import type { BotLevel, PlayerInfo } from '../src/games/types';
import game from '../src/games/texas-holdem';
import { botMove } from '../src/games/texas-holdem/bot';
import { apply, describePots, init, startNextHand, tick, view, type THSettings, type THState } from '../src/games/texas-holdem/engine';
import { cardToInt, evaluateHand, HandCategory, score7Fast } from '../src/games/texas-holdem/handEval';
import { MatchRunner } from '../src/shell/runner';

const players = (n: number, bot?: BotLevel): PlayerInfo[] =>
  Array.from({ length: n }, (_, i) => ({ seat: i, name: `P${i}`, kind: bot ? 'bot' : 'human', botLevel: bot }));

const playMatch = async (r: MatchRunner, maxSteps = 20000): Promise<void> => {
  for (let i = 0; i < maxSteps && !r.over; i++) await Promise.resolve();
};

const totalChips = (s: THState): number =>
  s.stacks.reduce((a, b) => a + b, 0) + s.totalBets.reduce((a, b) => a + b, 0);

describe('texas holdem hand evaluator', () => {
  it('ranks all 9 categories + royal flush in strict order', () => {
    const hands: [Card[], HandCategory, string][] = [
      [['AS', 'KD', 'QC', '9H', '4S', '2D', '7C'], HandCategory.HighCard, 'High card, Ace'],
      [['AS', 'AD', 'KC', '9H', '4S', '2D', '7C'], HandCategory.OnePair, 'Pair of Aces'],
      [['JS', 'JD', '4C', '4H', 'AS', '2D', '7C'], HandCategory.TwoPair, 'Two pair, Jacks and Fours'],
      [['QS', 'QD', 'QC', '9H', '4S', '2D', '7C'], HandCategory.ThreeOfAKind, 'Three of a kind, Queens'],
      [['TS', '9D', '8C', '7H', '6S', '2D', 'AC'], HandCategory.Straight, 'Straight, Ten high'],
      [['AS', 'KS', '9S', '5S', '2S', 'QD', '7C'], HandCategory.Flush, 'Flush, Ace high'],
      [['KS', 'KD', 'KC', '7H', '7S', '2D', 'AC'], HandCategory.FullHouse, 'Full house, Kings over Sevens'],
      [['9S', '9D', '9C', '9H', 'AS', '2D', '7C'], HandCategory.FourOfAKind, 'Four of a kind, Nines'],
      [['9S', '8S', '7S', '6S', '5S', 'AD', 'KC'], HandCategory.StraightFlush, 'Straight flush, Nine high'],
      [['AS', 'KS', 'QS', 'JS', 'TS', '2D', '3C'], HandCategory.StraightFlush, 'Royal flush'],
    ];

    const evals = hands.map(([cards]) => evaluateHand(cards));
    for (let i = 0; i < hands.length; i++) {
      expect(evals[i]!.category).toBe(hands[i]![1]);
      expect(evals[i]!.name).toBe(hands[i]![2]);
      expect(evals[i]!.cards).toHaveLength(5);
      if (i > 0) expect(evals[i]!.score).toBeGreaterThan(evals[i - 1]!.score);
    }
  });

  it('handles wheel straights (A-2-3-4-5) and wheel straight flushes', () => {
    const trips = evaluateHand(['7S', '7D', '7C', 'AS', '2D', '9H', 'KC']);
    const wheel = evaluateHand(['AS', '2D', '3C', '4H', '5S', '9D', 'KC']);
    const sixHigh = evaluateHand(['6S', '2D', '3C', '4H', '5S', '9D', 'KC']);
    const wheelSF = evaluateHand(['AS', '2S', '3S', '4S', '5S', 'KD', 'QC']);
    const sixSF = evaluateHand(['6S', '2S', '3S', '4S', '5S', 'AD', 'KC']);

    expect(wheel.category).toBe(HandCategory.Straight);
    expect(wheel.name).toBe('Straight, Five high');
    expect(wheel.score).toBeGreaterThan(trips.score);
    expect(sixHigh.score).toBeGreaterThan(wheel.score);

    expect(wheelSF.category).toBe(HandCategory.StraightFlush);
    expect(wheelSF.name).toBe('Straight flush, Five high');
    expect(sixSF.score).toBeGreaterThan(wheelSF.score);
  });

  it('breaks ties accurately with kickers and split pots', () => {
    const pairA_K = evaluateHand(['AS', 'AD', 'KC', '9H', '4S', '2D', '3C']);
    const pairA_Q = evaluateHand(['AH', 'AC', 'QD', '9S', '4D', '2C', '3H']);
    expect(pairA_K.score).toBeGreaterThan(pairA_Q.score);

    const twoPair_J4_A = evaluateHand(['JS', 'JD', '4C', '4H', 'AS', '2D', '3C']);
    const twoPair_J4_K = evaluateHand(['JH', 'JC', '4D', '4S', 'KH', '2C', '3D']);
    expect(twoPair_J4_A.score).toBeGreaterThan(twoPair_J4_K.score);

    const fh_K7 = evaluateHand(['KS', 'KD', 'KC', '7H', '7S', '2D', '3C']);
    const fh_K6 = evaluateHand(['KH', 'KC', 'KD', '6H', '6S', 'AD', 'QC']);
    expect(fh_K7.score).toBeGreaterThan(fh_K6.score);

    // Exact split pot (board plays)
    const p1 = evaluateHand(['2C', '3D', 'AS', 'KS', 'QS', 'JS', 'TS']);
    const p2 = evaluateHand(['4H', '5C', 'AS', 'KS', 'QS', 'JS', 'TS']);
    expect(p1.score).toBe(p2.score);
  });

  it('score7Fast matches evaluateHand on 2,000 random 7-card hands', () => {
    const rng = makeRng(12345);
    for (let i = 0; i < 2000; i++) {
      const deck = shuffledDeck(rng);
      const seven = deck.slice(0, 7);
      const ev = evaluateHand(seven);
      const ints = seven.map(cardToInt);
      const fast = score7Fast(ints[0]!, ints[1]!, ints[2]!, ints[3]!, ints[4]!, ints[5]!, ints[6]!);
      expect(fast).toBe(ev.score);
    }
  });
});

describe('texas holdem engine rules', () => {
  const defaultSt: THSettings = { startingStack: 1000, bigBlind: 20, doubleBlinds: true, matchLength: 'elimination', turnTimer: 0 };

  it('enforces heads-up blind and acting order (dealer=SB acts first preflop, last postflop)', () => {
    const s = init(players(2), defaultSt, 1, 1000);
    expect(s.sbSeat).toBe(s.dealer);
    expect(s.bbSeat).toBe(1 - s.dealer);
    expect(s.turn).toBe(s.dealer); // dealer/SB acts first preflop
    expect(s.bets[s.sbSeat]).toBe(10);
    expect(s.bets[s.bbSeat]).toBe(20);

    // SB calls 10, BB checks -> flop
    let t = apply(s, s.dealer, { t: 'call' }, 1100)!;
    expect(t.turn).toBe(s.bbSeat);
    t = apply(t, s.bbSeat, { t: 'check' }, 1200)!;
    expect(t.street).toBe('flop');
    expect(t.community).toHaveLength(3);
    // BB (non-dealer) acts first postflop
    expect(t.turn).toBe(s.bbSeat);
    t = apply(t, s.bbSeat, { t: 'check' }, 1300)!;
    expect(t.turn).toBe(s.dealer);
  });

  it('enforces 3-player blind and acting order + doubles blinds every 10 hands', () => {
    let s = init(players(3), defaultSt, 7, 1000);
    expect(s.sbSeat).toBe((s.dealer + 1) % 3);
    expect(s.bbSeat).toBe((s.dealer + 2) % 3);
    expect(s.turn).toBe(s.dealer); // UTG in 3-handed is the button
    expect(s.sb).toBe(10);
    expect(s.bb).toBe(20);

    // Simulate up to hand 11 via quick folds to verify blind doubling
    for (let h = 1; h < 11; h++) {
      while (s.phase === 'play') {
        s = apply(s, s.turn, { t: 'fold' }, 2000 + h)!;
      }
      if (s.phase === 'handOver') {
        s = apply(s, 0, { t: 'next' }, 3000 + h)!;
      }
    }
    expect(s.handNum).toBe(11);
    expect(s.sb).toBe(20);
    expect(s.bb).toBe(40);
  });

  it('enforces min-raise rules and rejects short all-in reopening for players who already acted', () => {
    const base = init(players(3), defaultSt, 5, 1000);
    // Move to flop cleanly
    let s = apply(base, base.turn, { t: 'call' }, 1010)!;
    s = apply(s, s.turn, { t: 'call' }, 1020)!;
    s = apply(s, s.turn, { t: 'check' }, 1030)!;
    expect(s.street).toBe('flop');

    // Give p0=500, p1=500, p2=130 in stacks cleanly on the flop
    const p0 = s.turn; // first to act on flop
    const p1 = (p0 + 1) % 3;
    const p2 = (p0 + 2) % 3;
    s = {
      ...s,
      stacks: s.stacks.map((_, i) => (i === p2 ? 130 : 500)),
    };

    // p0 bets 100 (legal; < bb=20 would be illegal)
    expect(apply(s, p0, { t: 'raise', to: 15 }, 1100)).toBeNull();
    s = apply(s, p0, { t: 'raise', to: 100 }, 1100)!;

    // p1 min-raise must be at least 200 (100 + 100)
    expect(apply(s, p1, { t: 'raise', to: 150 }, 1110)).toBeNull();
    // p1 calls 100
    s = apply(s, p1, { t: 'call' }, 1110)!;

    // p2 goes all-in for 130 (raise of +30 < lastRaiseSize 100 -> short raise!)
    expect(s.turn).toBe(p2);
    s = apply(s, p2, { t: 'raise', to: 130 }, 1120)!;

    // Action returns to p0 (who already acted!). p0 faces 30 to call, CANNOT raise!
    expect(s.turn).toBe(p0);
    const v0 = view(s, p0);
    expect(v0.toCall).toBe(30);
    expect(v0.canRaise).toBe(false);
    expect(apply(s, p0, { t: 'raise', to: 230 }, 1130)).toBeNull();
    expect(apply(s, p0, { t: 'allin' }, 1130)).toBeNull();

    // p0 calls 30 -> p1 also faces 30 and cannot raise
    s = apply(s, p0, { t: 'call' }, 1130)!;
    expect(s.turn).toBe(p1);
    expect(view(s, p1).canRaise).toBe(false);
    expect(apply(s, p1, { t: 'raise', to: 230 }, 1140)).toBeNull();
  });

  it('resolves side pots with 3 all-ins of different sizes + odd chip left of button', () => {
    const s0 = init(players(4), defaultSt, 11, 1000);
    // Construct deterministic river state right before final call/resolution:
    // Dealer = 0.
    // P0: stacks 0 (all-in for 50 total), best hand: Royal flush (AS KS on board QS JS TS 2D 3C)
    // P1: stacks 0 (all-in for 120 total), second best: King-high flush (9S 8S)
    // P2: stacks 0 (all-in for 250 total), ties P3 on board? No, give P2 pair of Aces (AD 4D)
    // P3: stacks 100, has put 200 so far, calls 50 to match 250 with pair of Kings (KD 4C) -> P2 wins side pot 2!
    const custom: THState = {
      ...s0,
      phase: 'play',
      street: 'river',
      dealer: 0,
      sbSeat: 1,
      bbSeat: 2,
      turn: 3,
      community: ['QS', 'JS', 'TS', '2D', '3C'],
      holeCards: [
        ['AS', 'KS'], // P0: Royal flush -> wins Main pot
        ['9S', '8S'], // P1: Flush -> wins Side pot 1
        ['AD', '4D'], // P2: Pair of Aces -> wins Side pot 2
        ['KD', '4C'], // P3: Pair of Kings -> loses all
      ],
      stacks: [0, 0, 0, 50],
      bets: [0, 0, 0, 0], // suppose all previous bets were 50,120,250,200 + P3 calling 50 on river
      totalBets: [50, 120, 250, 200],
      folded: [false, false, false, false],
      allIn: [true, true, true, false],
      acted: [true, true, true, false],
      highBet: 50,
      lastRaiseSize: 50,
    };

    // P3 calls 50 on river (matching 250 total)
    const fin = apply(custom, 3, { t: 'call' }, 2000)!;
    expect(fin.phase).toBe('handOver');
    expect(fin.handResult!.showdown).toBe(true);
    // Main pot: 50*4 = 200 -> P0
    // Side pot 1: 70*3 = 210 -> P1
    // Side pot 2: 130*2 = 260 -> P2
    expect(fin.handResult!.pots).toHaveLength(3);
    expect(fin.stacks[0]).toBe(200);
    expect(fin.stacks[1]).toBe(210);
    expect(fin.stacks[2]).toBe(260);
    expect(fin.stacks[3]).toBe(0);
    expect(fin.stacks.reduce((a, b) => a + b, 0)).toBe(670);

    // Now test odd chip distribution: 3-way split of 101 chips with dealer = 1 -> winners [0, 2, 3] -> left of dealer=1 is 2, then 3, then 0!
    const splitBase = init(players(4), defaultSt, 12, 1000);
    const splitState: THState = {
      ...splitBase,
      phase: 'play',
      street: 'river',
      dealer: 1,
      turn: 0,
      community: ['AS', 'KS', 'QS', 'JS', 'TS'], // Royal flush on board -> all 3 tie!
      holeCards: [
        ['2C', '3D'],
        ['4H', '5C'], // folded
        ['6D', '7H'],
        ['8C', '9D'],
      ],
      stacks: [100, 500, 0, 0],
      bets: [0, 0, 0, 0],
      totalBets: [33, 2, 33, 33], // pot = 101 (33+33+33 + 2 dead from P1)
      folded: [false, true, false, false],
      allIn: [false, false, true, true],
      acted: [false, true, true, true],
      highBet: 0,
    };
    const splitDone = apply(splitState, 0, { t: 'check' }, 3000)!;
    expect(splitDone.phase).toBe('handOver');
    // 101 / 3 = 33 remainder 2 -> first two left of dealer=1 are seat 2 and seat 3 (each +34), seat 0 gets +33.
    expect(splitDone.stacks[2]).toBe(34);
    expect(splitDone.stacks[3]).toBe(34);
    expect(splitDone.stacks[0]).toBe(133);
  });

  it('wins without showing on fold-out and hides winner cards from opponents', () => {
    const s = init(players(2), defaultSt, 3, 1000);
    const winner = s.bbSeat;
    const loser = s.sbSeat;
    const fin = apply(s, loser, { t: 'fold' }, 1500)!;
    expect(fin.phase).toBe('handOver');
    expect(fin.handResult!.showdown).toBe(false);
    expect(fin.stacks[winner]).toBe(1010);
    expect(fin.stacks[loser]).toBe(990);

    // Winner's hole cards are NOT exposed to loser!
    const vLoser = view(fin, loser);
    const json = JSON.stringify(vLoser);
    for (const c of fin.holeCards[winner]!) expect(json).not.toContain(`"${c}"`);
  });

  it('advances handOver on {t:next} or tick after 5s, and handles turn timer timeout', () => {
    const timed: THSettings = { ...defaultSt, turnTimer: 30 };
    const s0 = init(players(2), timed, 8, 1000);
    // Timeout when facing BB (toCall > 0) -> folds!
    expect(tick(s0, 29000)).toBeNull();
    const s1 = tick(s0, 31000)!;
    expect(s1.phase).toBe('handOver');
    expect(s1.lastAction[s0.turn]).toBe('Fold');

    // Tick after 5s advances to hand 2
    expect(tick(s1, 35000)).toBeNull();
    const s2 = tick(s1, 36000)!;
    expect(s2.phase).toBe('play');
    expect(s2.handNum).toBe(2);

    // Timeout when toCall === 0 (BB option after SB calls) -> checks!
    const s3 = apply(s2, s2.turn, { t: 'call' }, 37000)!;
    const s4 = tick(s3, 67000)!;
    expect(s4.street).toBe('flop');
  });

  it('redacts hidden cards & deck from views, and parseView round-trips & rejects invalid JSON', () => {
    const s = init(players(4), defaultSt, 9, 1000);
    for (let seat = 0; seat < 4; seat++) {
      const v = view(s, seat);
      const json = JSON.stringify(v);
      for (let other = 0; other < 4; other++) {
        if (other !== seat) {
          for (const c of s.holeCards[other]!) expect(json).not.toContain(`"${c}"`);
        }
      }
      for (const c of s.deck) expect(json).not.toContain(`"${c}"`);
      expect(game.engine.parseView(JSON.parse(json))).toEqual(v);
    }

    const full = view(s, null);
    expect(game.engine.parseView(JSON.parse(JSON.stringify(full)))).toEqual(full);

    const v0 = view(s, 0);
    expect(game.engine.parseView(null)).toBeNull();
    expect(game.engine.parseView({ ...v0, phase: 'bad' })).toBeNull();
    expect(game.engine.parseView({ ...v0, holeCards: [['ZZ', 'AS'], 2, 2, 2] })).toBeNull();
    expect(game.engine.parseView({ ...v0, turn: 9 })).toBeNull();
    expect(game.engine.parseView({ ...v0, community: ['AS', 'KS'] })).toBeNull(); // 2 community cards is invalid
    expect(game.engine.parseView({ ...v0, stacks: [1000] })).toBeNull();
  });

  it('skips busted players and switches to heads-up order when 3 becomes 2', () => {
    const s0 = init(players(3), defaultSt, 15, 1000);
    // Bust seat 1 on hand 1
    const bustedHand: THState = {
      ...s0,
      phase: 'handOver',
      dealer: 0,
      stacks: [2000, 0, 1000],
      bets: [0, 0, 0],
      totalBets: [0, 0, 0],
    };
    const h2 = apply(bustedHand, 0, { t: 'next' }, 5000)!;
    expect(h2.busted).toEqual([false, true, false]);
    expect(h2.holeCards[1]).toEqual([]);
    expect(h2.dealer).toBe(2); // skipped busted seat 1
    // Heads-up: dealer (seat 2) is SB and acts first preflop; seat 0 is BB
    expect(h2.sbSeat).toBe(2);
    expect(h2.bbSeat).toBe(0);
    expect(h2.turn).toBe(2);
  });

  it('validates settings and actions strictly', () => {
    expect(game.settings.parse(null)).toEqual(game.settings.defaults);
    expect(game.settings.parse({ startingStack: 999, bigBlind: 30, doubleBlinds: 'yes', matchLength: 'foo', turnTimer: 15 })).toEqual(game.settings.defaults);
    expect(game.settings.parse({ startingStack: 5000, bigBlind: 50, doubleBlinds: false, matchLength: '30hands', turnTimer: 30 })).toEqual({
      startingStack: 5000,
      bigBlind: 50,
      doubleBlinds: false,
      matchLength: '30hands',
      turnTimer: 30,
    });

    expect(game.engine.parseAction(null)).toBeNull();
    expect(game.engine.parseAction({ t: 'raise', to: -10 })).toBeNull();
    expect(game.engine.parseAction({ t: 'raise', to: 12.5 })).toBeNull();
    expect(game.engine.parseAction({ t: 'raise', to: 100 })).toEqual({ t: 'raise', to: 100 });
    expect(game.engine.parseAction({ t: 'allin' })).toEqual({ t: 'allin' });
  });
});

describe('texas holdem short blinds, runouts and stats', () => {
  const defaultSt: THSettings = { startingStack: 1000, bigBlind: 20, doubleBlinds: true, matchLength: 'elimination', turnTimer: 0 };
  /** Deal hand 2 with the given stacks. */
  const nextHand = (n: number, stacks: number[]): THState => startNextHand({ ...init(players(n), defaultSt, 5, 1000), phase: 'handOver', stacks }, 2000);
  const sum = (a: number[]) => a.reduce((x, y) => x + y, 0);

  it('a big blind who is short on chips does not lower the price to call', () => {
    const probe = nextHand(4, [1000, 1000, 1000, 1000]);
    const stacks = [1000, 1000, 1000, 1000];
    stacks[probe.bbSeat] = 5;
    const s = nextHand(4, stacks);
    expect(s.bets[s.bbSeat]).toBe(5);
    expect(s.allIn[s.bbSeat]).toBe(true);
    const v = view(s, s.turn);
    expect(v.toCall).toBe(20);
    expect(v.minRaiseTo).toBe(40);
  });

  it('heads-up, nobody is asked to call more than a short blind can win', () => {
    const probe = nextHand(2, [1000, 1000]);
    const stacks = [1000, 1000];
    stacks[probe.bbSeat] = 5; // less than the small blind already posted
    const s = nextHand(2, stacks);
    expect(s.runout).toBe(true);
    expect(s.turn).toBe(-1);
    expect(sum(s.stacks) + sum(s.totalBets)).toBe(1005);
    expect(sum(s.totalBets)).toBe(10); // the uncalled part went back
  });

  it('deals an all-in street by street, with live hands face up and folded ones hidden', () => {
    let s = init(players(3), defaultSt, 5, 1000);
    const folder = s.turn;
    s = apply(s, folder, { t: 'fold' }, 1000)!;
    s = apply(s, s.turn, { t: 'allin' }, 1000)!;
    const caller = s.turn;
    s = apply(s, caller, { t: 'call' }, 1000)!;
    expect(s.runout).toBe(true);
    const v = view(s, folder);
    expect(v.holeCards.filter((h) => Array.isArray(h))).toHaveLength(3); // two live hands and my own
    expect(typeof view(s, caller).holeCards[folder]).toBe('number');
    expect(game.engine.parseView(JSON.parse(JSON.stringify(v)))).toEqual(v);
    expect(game.engine.summary(v).toAct).toEqual([]);

    const seen: number[] = [s.community.length];
    let now = 1000;
    for (let i = 0; i < 200 && s.phase === 'play'; i++) {
      now += 200;
      const nx = tick(s, now);
      if (!nx) continue;
      s = nx;
      if (s.community.length !== seen[seen.length - 1]) seen.push(s.community.length);
    }
    expect(seen).toEqual([0, 3, 4, 5]);
    expect(s.phase).not.toBe('play');
    expect(s.runout).toBe(false);
    expect(sum(s.stacks)).toBe(3000);
  });

  it('does not offer a raise when every rival is all-in', () => {
    let s = init(players(2), { ...defaultSt }, 5, 1000);
    s = { ...s, stacks: s.stacks.map((c, i) => (i === s.turn ? 300 : c)) };
    s = apply(s, s.turn, { t: 'allin' }, 1000)!;
    const v = view(s, s.turn);
    expect(v.toCall).toBeGreaterThan(0);
    expect(v.canRaise).toBe(false);
  });

  it('names every side pot winner', () => {
    const pots = [
      { amount: 300, winners: [0], handName: 'Flush, Ace high', winningCards: [] },
      { amount: 80, winners: [1, 2], handName: 'Pair of Tens', winningCards: [] },
    ];
    expect(describePots(pots, ['Ana', 'Ben', 'Cy'])).toBe('Ana wins 300 with Flush, Ace high · side pot: Ben & Cy split 80 with Pair of Tens');
  });

  it('keeps match stats for the results screen and only sends them when the match is over', async () => {
    const r = new MatchRunner(game, players(3, 'normal'), { ...defaultSt, startingStack: 500 }, { manual: true });
    await playMatch(r, 40000);
    const v = view(r.state as THState, 0);
    expect(v.stats!.history[0]).toEqual([500, 500, 500]);
    expect(v.stats!.history[v.stats!.history.length - 1]).toEqual(v.stacks);
    for (const row of v.stats!.history) expect(sum(row)).toBe(1500);
    expect(v.stats!.biggestPot!.amount).toBeGreaterThan(0);
    expect(v.stats!.bestHand!.cards).toHaveLength(5);
    expect(game.engine.parseView(JSON.parse(JSON.stringify(v)))).toEqual(v);
    expect(view(init(players(3), defaultSt, 1, 0), 0).stats).toBeNull();
    r.stop();
  });
});

describe('texas holdem bots & MatchRunner', () => {
  it.each([2, 3, 6])('bots finish a %i-player 30-hand match and conserve chips every hand', async (n) => {
    const r = new MatchRunner(
      game,
      players(n, 'normal'),
      { startingStack: 1000, bigBlind: 20, doubleBlinds: true, matchLength: '30hands', turnTimer: 0 },
      { manual: true },
    );
    const expectedTotal = n * 1000;
    let minObserved = expectedTotal;
    let maxObserved = 0;

    r.onChange = () => {
      const s = r.state as THState;
      const tot = totalChips(s);
      if (tot < minObserved) minObserved = tot;
      if (tot > maxObserved) maxObserved = tot;
      expect(tot).toBe(expectedTotal);
    };

    await playMatch(r);
    expect(r.over).toBe(true);
    expect(minObserved).toBe(expectedTotal);
    expect(maxObserved).toBe(expectedTotal);
    expect(r.summary().outcome!.winners.length).toBeGreaterThan(0);
    r.stop();
  });

  it.each([2, 3, 6])('bots finish a %i-player elimination match until one player has all chips', async (n) => {
    const r = new MatchRunner(
      game,
      players(n, 'normal'),
      { startingStack: 500, bigBlind: 20, doubleBlinds: true, matchLength: 'elimination', turnTimer: 0 },
      { manual: true },
    );
    await playMatch(r, 40000);
    expect(r.over).toBe(true);
    const st = r.state as THState;
    expect(st.stacks.filter((x) => x > 0)).toHaveLength(1);
    expect(st.stacks.reduce((a, b) => a + b, 0)).toBe(n * 500);
    r.stop();
  });

  it('hard bot runs fast (< 50 ms per move) even in a 6-player hand', () => {
    const s = init(players(6, 'hard'), { startingStack: 1000, bigBlind: 20, doubleBlinds: false, matchLength: '30hands', turnTimer: 0 }, 42, 1000);
    const rng = makeRng(99);
    const v = view(s, s.turn);
    const t0 = performance.now();
    const a = botMove(v, s.turn, 'hard', rng);
    const dt = performance.now() - t0;
    expect(a).not.toBeNull();
    expect(dt).toBeLessThan(50);
  });

  /** Share of seeded 30-hand matches won by the first level, seats swapped every match. */
  const duel = (a: BotLevel, b: BotLevel, matches: number): number => {
    let won = 0;
    for (let g = 0; g < matches; g++) {
      const hero = g % 2;
      const st: THSettings = { startingStack: 1000, bigBlind: 20, doubleBlinds: true, matchLength: '30hands', turnTimer: 0 };
      const rng = makeRng(g * 31 + 5);
      let s = init(players(2, 'normal'), st, 7919 * (g >> 1) + 1, 0);
      while (s.phase !== 'over') {
        const seat = s.phase === 'handOver' ? 0 : s.turn;
        s = apply(s, seat, game.engine.bot(s, seat, seat === hero ? a : b, rng, 0)!, 0)!;
      }
      if (s.stacks[hero]! > s.stacks[1 - hero]!) won++;
    }
    return won / matches;
  };

  it('each bot level is clearly stronger than the one below', () => {
    expect(duel('hard', 'normal', 160)).toBeGreaterThan(0.57);
    expect(duel('hard', 'easy', 100)).toBeGreaterThan(0.72);
    expect(duel('normal', 'easy', 100)).toBeGreaterThan(0.65);
  });
});
