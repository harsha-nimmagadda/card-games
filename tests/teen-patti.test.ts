import { describe, expect, it } from 'vitest';
import game from '../src/games/teen-patti';
import {
  apply,
  betOptions,
  init,
  tick,
  view,
  type TPSettings,
  type TPState,
} from '../src/games/teen-patti/engine';
import { compareHands, evaluateHand, HandCategory } from '../src/games/teen-patti/ranking';
import type { BotLevel, PlayerInfo } from '../src/games/types';
import { MatchRunner } from '../src/shell/runner';

const players = (n: number, bot?: BotLevel): PlayerInfo[] =>
  Array.from({ length: n }, (_, i) => ({
    seat: i,
    name: `P${i}`,
    kind: bot ? 'bot' : 'human',
    botLevel: bot,
  }));

const DEFAULT_ST: TPSettings = game.settings.defaults;

/** Build a controlled position at hand 1 with dealer=0, turn=1 (or specified). */
function fixed(
  hands: string[][],
  opts: {
    chips?: number[];
    contrib?: number[];
    pot?: number;
    stake?: number;
    seen?: boolean[];
    packed?: boolean[];
    turn?: number;
    dealer?: number;
    settings?: Partial<TPSettings>;
  } = {},
): TPState {
  const settings: TPSettings = { ...DEFAULT_ST, ...opts.settings };
  const base = init(players(hands.length), settings, 1, 1000);
  const n = hands.length;
  return {
    ...base,
    settings,
    hands: hands.map((h) => h.slice()),
    chips: opts.chips ?? base.chips.slice(),
    contrib: opts.contrib ?? Array.from({ length: n }, () => settings.boot),
    pot: opts.pot ?? n * settings.boot,
    stake: opts.stake ?? settings.boot,
    seen: opts.seen ?? new Array(n).fill(false),
    packed: opts.packed ?? new Array(n).fill(false),
    busted: new Array(n).fill(false),
    ledger: Array.from({ length: n }, (_, i) => [[opts.contrib?.[i] ?? settings.boot, opts.contrib?.[i] ?? settings.boot]]),
    publicRevealed: new Array(n).fill(false),
    sideshowReveals: Array.from({ length: n }, () => new Array(n).fill(false)),
    dealer: opts.dealer ?? 0,
    turn: opts.turn ?? 1 % n,
    phase: 'play',
    pendingSideshow: null,
    hand: 1,
    handOverAt: 0,
    handResult: null,
    moves: 0,
  };
}

function sumChips(s: TPState): number {
  return s.chips.reduce((a, b) => a + b, 0) + s.pot;
}

describe('teen patti hand ranking', () => {
  it('ranks all 6 categories in strict order from Trail down to High Card', () => {
    const trail = ['2S', '2H', '2D'];
    const pureSeq = ['AS', 'KS', 'QS'];
    const seq = ['AH', 'KD', 'QC'];
    const color = ['AS', 'JS', '9S'];
    const pair = ['AH', 'AD', '2C'];
    const high = ['AS', 'KD', '9C'];

    expect(evaluateHand(trail).category).toBe(HandCategory.Trail);
    expect(evaluateHand(pureSeq).category).toBe(HandCategory.PureSequence);
    expect(evaluateHand(seq).category).toBe(HandCategory.Sequence);
    expect(evaluateHand(color).category).toBe(HandCategory.Color);
    expect(evaluateHand(pair).category).toBe(HandCategory.Pair);
    expect(evaluateHand(high).category).toBe(HandCategory.HighCard);

    expect(compareHands(trail, pureSeq)).toBeGreaterThan(0);
    expect(compareHands(pureSeq, seq)).toBeGreaterThan(0);
    expect(compareHands(seq, color)).toBeGreaterThan(0);
    expect(compareHands(color, pair)).toBeGreaterThan(0);
    expect(compareHands(pair, high)).toBeGreaterThan(0);
  });

  it('orders Trails AAA highest down to 222 lowest', () => {
    expect(compareHands(['AS', 'AH', 'AD'], ['KS', 'KH', 'KD'])).toBeGreaterThan(0);
    expect(compareHands(['3S', '3H', '3D'], ['2S', '2H', '2D'])).toBeGreaterThan(0);
  });

  it('orders sequences A-K-Q > A-2-3 > K-Q-J > ... > 4-3-2 and treats K-A-2 as non-sequence', () => {
    const akq = ['AS', 'KH', 'QD'];
    const a23 = ['AH', '2D', '3C'];
    const kqj = ['KS', 'QH', 'JD'];
    const qj10 = ['QS', 'JH', 'TD'];
    const four32 = ['4S', '3H', '2D'];
    const ka2 = ['KS', 'AH', '2D'];

    expect(compareHands(akq, a23)).toBeGreaterThan(0);
    expect(compareHands(a23, kqj)).toBeGreaterThan(0);
    expect(compareHands(kqj, qj10)).toBeGreaterThan(0);
    expect(compareHands(qj10, four32)).toBeGreaterThan(0);
    expect(evaluateHand(ka2).category).toBe(HandCategory.HighCard);
    expect(compareHands(four32, ka2)).toBeGreaterThan(0);

    // Pure sequence follows identical sequence ordering.
    expect(compareHands(['AS', 'KS', 'QS'], ['AH', '2H', '3H'])).toBeGreaterThan(0);
    expect(compareHands(['AH', '2H', '3H'], ['KD', 'QD', 'JD'])).toBeGreaterThan(0);
  });

  it('breaks ties within Pair, Color, and High Card and returns 0 for identical ranks across suits', () => {
    expect(compareHands(['KS', 'KH', '2D'], ['QS', 'QH', 'AD'])).toBeGreaterThan(0);
    expect(compareHands(['KS', 'KH', 'AD'], ['KC', 'KD', 'QC'])).toBeGreaterThan(0);
    expect(compareHands(['AS', 'KS', '9S'], ['AH', 'KH', '8H'])).toBeGreaterThan(0);
    expect(compareHands(['AS', 'KD', '7C'], ['AH', 'KC', '6D'])).toBeGreaterThan(0);

    expect(compareHands(['AS', 'KH', 'QD'], ['AD', 'KC', 'QS'])).toBe(0);
    expect(compareHands(['AS', '8S', '4S'], ['AH', '8H', '4H'])).toBe(0);
    expect(compareHands(['9S', '9H', '3D'], ['9C', '9D', '3S'])).toBe(0);
  });
});

describe('teen patti engine rules', () => {
  it('antes boot, deals 3 cards each, and handles blind vs seen bet amounts and stake doubling', () => {
    let s = fixed([['AS', 'KH', '2D'], ['7S', '7H', '9C'], ['4D', '5C', '8H']], { turn: 1 });
    expect(sumChips(s)).toBe(3000);
    expect(s.stake).toBe(10);
    expect(s.pot).toBe(30);

    // Seat 1 (blind) calls: pays S=10, stake stays 10.
    s = apply(s, 1, { t: 'call' }, 2000)!;
    expect(s.chips[1]).toBe(980);
    expect(s.stake).toBe(10);
    expect(s.turn).toBe(2);

    // Seat 2 (blind) raises: pays 2S=20, stake becomes 20.
    s = apply(s, 2, { t: 'raise' }, 2100)!;
    expect(s.chips[2]).toBe(970);
    expect(s.stake).toBe(20);
    expect(s.turn).toBe(0);

    // Seat 0 sees cards: free, doesn't end turn, cannot see twice.
    s = apply(s, 0, { t: 'see' }, 2200)!;
    expect(s.seen[0]).toBe(true);
    expect(s.turn).toBe(0);
    expect(s.chips[0]).toBe(990);
    expect(apply(s, 0, { t: 'see' }, 2250)).toBeNull();

    // Seat 0 (seen) calls Chaal: pays 2S=40, stake stays 20.
    s = apply(s, 0, { t: 'call' }, 2300)!;
    expect(s.chips[0]).toBe(950);
    expect(s.stake).toBe(20);

    // Seat 1 sees cards and raises: pays 4S=80, stake becomes 40.
    s = apply(s, 1, { t: 'see' }, 2400)!;
    s = apply(s, 1, { t: 'raise' }, 2500)!;
    expect(s.chips[1]).toBe(900);
    expect(s.stake).toBe(40);
    expect(sumChips(s)).toBe(3000);
  });

  it('caps blind stake S at 128x boot', () => {
    const s = fixed([['AS', 'KH', '2D'], ['7S', '7H', '9C']], {
      chips: [5000, 5000],
      stake: 1280,
      turn: 1,
      settings: { startingChips: 5000, boot: 10, potLimit: 0 },
    });
    expect(apply(s, 1, { t: 'raise' }, 2000)).toBeNull();
    expect(apply(s, 1, { t: 'call' }, 2000)).not.toBeNull();
  });

  it('enforces Show rules: only when 2 left, costs S/2S, ties go to non-requester', () => {
    // 3 active players -> Show rejected.
    const s3 = fixed([['AS', 'KH', 'QD'], ['AD', 'KC', 'QS'], ['2S', '5H', '9C']], { turn: 1 });
    expect(apply(s3, 1, { t: 'show' }, 2000)).toBeNull();

    // 2 active players with identical hands -> player who did NOT ask wins.
    const s2 = fixed([['AS', 'KH', 'QD'], ['AD', 'KC', 'QS']], {
      seen: [true, true],
      stake: 20,
      chips: [990, 990],
      contrib: [10, 10],
      pot: 20,
      turn: 1,
    });
    const res = apply(s2, 1, { t: 'show' }, 2000)!;
    expect(res.phase).toBe('handOver');
    // Seat 1 paid 2*20 = 40 for seen Show; pot became 60; seat 0 (did not ask) wins all 60.
    expect(res.handResult!.winners).toEqual([0]);
    expect(res.chips[0]).toBe(1050);
    expect(res.chips[1]).toBe(950);
    expect(res.publicRevealed).toEqual([true, true]);
    expect(sumChips(res)).toBe(2000);

    // Higher hand wins even if requester asked.
    const s2Win = fixed([['2S', '3H', '5D'], ['AS', 'AH', 'AD']], {
      seen: [false, false], // blind show allowed
      stake: 10,
      turn: 1,
    });
    const resWin = apply(s2Win, 1, { t: 'show' }, 2000)!;
    expect(resWin.handResult!.winners).toEqual([1]);
    expect(resWin.chips[1]).toBe(1010);
    expect(sumChips(resWin)).toBe(2000);
  });

  it('handles Sideshow accept, decline, tie, and private reveal redaction', () => {
    // Setup 3 players, all seen, seat 2's turn -> previous active is seat 1.
    const base = fixed(
      [
        ['4S', '5H', '9D'], // P0: third player
        ['AS', 'KH', 'QD'], // P1: target
        ['AD', 'KC', 'QS'], // P2: requester (ties P1)
      ],
      {
        seen: [true, true, true],
        stake: 10,
        turn: 2,
      },
    );

    // Can't request sideshow if disabled or target is blind.
    const noSide = { ...base, settings: { ...base.settings, sideshow: false } };
    expect(apply(noSide, 2, { t: 'sideshow' }, 2000)).toBeNull();
    const blindTarget = { ...base, seen: [true, false, true] };
    expect(apply(blindTarget, 2, { t: 'sideshow' }, 2000)).toBeNull();

    // P2 requests sideshow with P1 (pays 2S = 20).
    const req = apply(base, 2, { t: 'sideshow' }, 2000)!;
    expect(req.phase).toBe('sideshow');
    expect(req.turn).toBe(1);
    expect(req.chips[2]).toBe(970);
    expect(req.pot).toBe(50);

    // Wrong seat cannot answer; P1 hasn't seen P2's cards yet before accepting.
    expect(apply(req, 0, { t: 'sideshow', accept: true }, 2100)).toBeNull();
    expect(JSON.stringify(view(req, 1))).not.toContain('"AD"');

    // Decline path: neither packs, play advances to seat 0.
    const dec = apply(req, 1, { t: 'sideshow', accept: false }, 2100)!;
    expect(dec.phase).toBe('play');
    expect(dec.packed).toEqual([false, false, false]);
    expect(dec.turn).toBe(0);
    expect(JSON.stringify(view(dec, 1))).not.toContain('"AD"');

    // Accept path with tie: requester (P2) packs!
    const comparing = apply(req, 1, { t: 'sideshow', accept: true }, 2100)!;
    expect(comparing.phase).toBe('compare');
    expect(comparing.looking).toEqual([1, 2]);
    expect(game.engine.summary(view(comparing, 1))).toMatchObject({ toAct: [1, 2], quiet: true });
    // The one who packed sees the other hand too; a third player sees neither.
    expect(view(comparing, 2).hands[1]).toEqual(['AS', 'KH', 'QD']);
    expect(view(comparing, 0).hands.slice(1)).toEqual([3, 3]);
    expect(apply(comparing, 0, { t: 'ok' }, 2150)).toBeNull();
    expect(apply(comparing, 2, { t: 'call' }, 2150)).toBeNull();
    const one = apply(comparing, 1, { t: 'ok' }, 2150)!;
    expect(one.phase).toBe('compare');
    expect(one.looking).toEqual([2]);
    // Nobody can hold up the table for ever.
    expect(tick(one, 2200)).toBeNull();
    expect(tick(one, 2150 + 20_000)!.phase).toBe('play');
    const acc = apply(one, 2, { t: 'ok' }, 2200)!;
    expect(acc.phase).toBe('play');
    expect(acc.stats.sideshowWins).toEqual([0, 1, 0]);
    expect(acc.packed[2]).toBe(true);
    expect(acc.packed[1]).toBe(false);
    expect(acc.turn).toBe(0);

    // Private reveal: P1 sees P2, P2 sees P1, P0 MUST NOT see either P1 or P2!
    const v1 = view(acc, 1);
    const v2 = view(acc, 2);
    const v0 = view(acc, 0);
    expect(v1.hands[2]).toEqual(['AD', 'KC', 'QS']);
    expect(v2.hands[1]).toEqual(['AS', 'KH', 'QD']);
    expect(typeof v0.hands[1]).toBe('number');
    expect(typeof v0.hands[2]).toBe('number');
    const json0 = JSON.stringify(v0);
    for (const c of [...acc.hands[1]!, ...acc.hands[2]!]) {
      expect(json0).not.toContain(`"${c}"`);
    }
  });

  it('does not let a seen player demand a Show from a blind one', () => {
    const hands = [['AS', 'KH', '9D'], ['2D', '7C', 'QS']];
    const seenVsBlind = fixed(hands, { seen: [false, true], turn: 1 });
    expect(apply(seenVsBlind, 1, { t: 'show' }, 2000)).toBeNull();
    expect(betOptions(view(seenVsBlind, 1), 1)).toMatchObject({ canShow: false, showBlocked: true, canCall: true });
    // The other way round, and between equals, it is allowed.
    expect(apply({ ...seenVsBlind, turn: 0 }, 0, { t: 'show' }, 2000)!.handResult!.reason).toBe('show');
    expect(apply({ ...seenVsBlind, seen: [true, true] }, 1, { t: 'show' }, 2000)).not.toBeNull();
    expect(apply({ ...seenVsBlind, seen: [false, false] }, 1, { t: 'show' }, 2000)).not.toBeNull();
  });

  it('pays an all-in player only from bets they matched, and names the hand of each pot', () => {
    // Seat 1 has the best hand but goes all-in for exactly the asked amount; seats 0 and 2 go on betting.
    let s = fixed([['KS', 'KH', '2D'], ['AS', 'AH', 'AD'], ['QS', 'QH', '3D']], { chips: [500, 40, 500], stake: 20, seen: [true, true, true], turn: 1 });
    s = apply(s, 1, { t: 'call' }, 2000)!;
    expect(s.chips[1]).toBe(0);
    s = apply(s, 2, { t: 'call' }, 2000)!;
    s = apply(s, 0, { t: 'call' }, 2000)!;
    s = apply(s, 2, { t: 'raise' }, 2000)!; // 80
    s = apply(s, 0, { t: 'call' }, 2000)!; // 80
    s = apply(s, 2, { t: 'call' }, 2000)!; // 80
    s = apply(s, 0, { t: 'pack' }, 2000)!; // seat 2 against the all-in seat 1
    expect(s.handResult!.reason).toBe('allIn');
    expect(s.handResult!.pots).toEqual([
      { amount: 150, winners: [1], handName: 'Trail of Aces' },
      { amount: 240, winners: [2], handName: 'Pair of Queens' },
    ]);
    expect(s.chips[1]).toBe(150);
    expect(sumChips(s)).toBe(40 + 1000 + 30);
    expect(s.handResult!.handName).toBe('Trail of Aces');
    // Two pots are shown one after the other, so the next deal waits longer.
    expect(tick(s, 2000 + 5000)).toBeNull();
    expect(tick(s, 2000 + 7300)!.hand).toBe(2);
    expect(game.engine.summary(view(s, 0)).status).toContain('won the main pot (Trail of Aces)');
    const v = view(s, 0);
    expect(game.engine.parseView(JSON.parse(JSON.stringify(v)))).toEqual(v);
    expect(game.engine.parseView({ ...v, handResult: { ...v.handResult, pots: [{ amount: 1, winners: [7], handName: null }] } })).toBeNull();
  });

  it('counts blind and seen bets alike when an all-in is matched, and returns the unmatched rest', () => {
    // Blind seat 1 puts in its last 20 (20 units). Seen seat 0 has to pay 40 chips for the same 20 units.
    let s = fixed([['2S', '5H', '9D'], ['AS', 'AH', 'AD']], { chips: [500, 20], stake: 20, seen: [true, false], turn: 1 });
    s = apply(s, 1, { t: 'call' }, 2000)!;
    expect(betOptions(view(s, 0), 0).canRaise).toBe(false);
    s = apply(s, 0, { t: 'call' }, 2000)!;
    expect(s.chips).toEqual([460, 80]);
    // A short blind all-in for 10 is matched by 20 seen chips; the other 20 go back.
    s = fixed([['2S', '5H', '9D'], ['AS', 'AH', 'AD']], { chips: [500, 10], stake: 20, seen: [true, false], turn: 1 });
    s = apply(apply(s, 1, { t: 'call' }, 2000)!, 0, { t: 'call' }, 2000)!;
    expect(s.chips).toEqual([480, 50]);
    expect(s.handResult!.pots).toHaveLength(1);
    expect(s.handResult!.pot).toBe(50);
  });

  it('collects match facts and sends them only when the match is over', () => {
    let s = fixed([['AS', 'KH', '9D'], ['2D', '7C', 'QS']], { turn: 1 });
    s = apply(s, 1, { t: 'pack' }, 2000)!;
    expect(view(s, 0).stats).toBeNull();
    s = apply({ ...s, settings: { ...s.settings, matchLength: 20 }, hand: 19 }, 0, { t: 'next' }, 2000)!;
    s = apply(s, s.turn, { t: 'show' }, 2000)!;
    expect(s.phase).toBe('over');
    const v = view(s, 0);
    expect(v.stats!.history).toHaveLength(3);
    expect(v.stats!.blindWin!.amount).toBe(30);
    expect(v.stats!.bestHand!.cards).toHaveLength(3);
    expect(game.engine.parseView(JSON.parse(JSON.stringify(v)))).toEqual(v);
  });

  it('triggers forced show at pot limit and splits ties across active players', () => {
    const s = fixed(
      [
        ['AS', 'KH', 'QD'],
        ['AD', 'KC', 'QS'],
        ['2S', '5H', '9D'],
      ],
      {
        settings: { boot: 10, potLimit: 128 }, // limit = 1280
        chips: [600, 600, 600],
        contrib: [400, 400, 400],
        pot: 1200,
        stake: 80,
        seen: [false, true, false],
        turn: 0,
      },
    );
    // P0 blind calls 80 -> pot becomes 1280 == 128 * 10 -> forced show!
    const after = apply(s, 0, { t: 'call' }, 2000)!;
    expect(after.phase).toBe('handOver');
    expect(after.handResult!.reason).toBe('potLimit');
    expect(after.handResult!.winners).toEqual([0, 1]);
    expect(after.publicRevealed).toEqual([true, true, true]);
    expect(sumChips(after)).toBe(3000);
  });

  it('handles fold-out win without revealing winner cards and advances handOver via next or 5s tick', () => {
    let s = fixed([['AS', 'AH', 'AD'], ['2S', '7H', '9D']], { turn: 1 });
    s = apply(s, 1, { t: 'pack' }, 2000)!;
    expect(s.phase).toBe('handOver');
    expect(s.handResult!.reason).toBe('fold');
    expect(s.handResult!.handName).toBeNull();
    expect(s.publicRevealed).toEqual([false, false]);
    expect(s.chips[0]).toBe(1010);
    // P0 is blind, so even in handOver P0's cards stay hidden in view(s, 0) and view(s, 1).
    expect(JSON.stringify(view(s, 0))).not.toContain('"AS"');
    expect(JSON.stringify(view(s, 1))).not.toContain('"AS"');

    // Tick before 5000ms does nothing; tick at 7000ms deals hand 2.
    expect(tick(s, 6999)).toBeNull();
    const ticked = tick(s, 7000)!;
    expect(ticked.phase).toBe('play');
    expect(ticked.hand).toBe(2);
    expect(sumChips(ticked)).toBe(2000);

    // Or { t: 'next' } immediately advances.
    const nexted = apply(s, 1, { t: 'next' }, 2500)!;
    expect(nexted.phase).toBe('play');
    expect(nexted.hand).toBe(2);
    expect(sumChips(nexted)).toBe(2000);
  });

  it('redacts blind player own cards and other hands; parseView round-trips and rejects invalid data', () => {
    const s = init(players(3), DEFAULT_ST, 77, 1000);
    // Seat 1 is blind -> cannot see own cards OR others' cards.
    const vBlind = view(s, 1);
    expect(typeof vBlind.hands[1]).toBe('number');
    expect(vBlind.hands[1]).toBe(3);
    const jsonBlind = JSON.stringify(vBlind);
    for (const c of s.hands.flat()) expect(jsonBlind).not.toContain(`"${c}"`);
    expect(game.engine.parseView(JSON.parse(jsonBlind))).toEqual(vBlind);

    // After seat 1 sees cards -> only seat 1's cards appear in vSeen.
    const s2 = apply(s, s.turn, { t: 'see' }, 1100)!;
    const vSeen = view(s2, s2.turn);
    expect(Array.isArray(vSeen.hands[s2.turn])).toBe(true);
    expect(game.engine.parseView(JSON.parse(JSON.stringify(vSeen)))).toEqual(vSeen);

    const vFull = view(s2, null);
    expect(game.engine.parseView(JSON.parse(JSON.stringify(vFull)))).toEqual(vFull);

    // Rejections
    expect(game.engine.parseView(null)).toBeNull();
    expect(game.engine.parseView({ ...vBlind, turn: 9 })).toBeNull();
    expect(game.engine.parseView({ ...vBlind, hands: [['ZZ', '2S', '3H'], 3, 3] })).toBeNull();
    expect(game.engine.parseView({ ...vBlind, hands: [['AS', '2S'], 3, 3] })).toBeNull();
    expect(game.engine.parseView({ ...vBlind, phase: 'bogus' })).toBeNull();
  });

  it('validates parseAction and settings.parse, and handles short-stack all-in & busted players', () => {
    expect(game.engine.parseAction({ t: 'see' })).toEqual({ t: 'see' });
    expect(game.engine.parseAction({ t: 'sideshow' })).toEqual({ t: 'sideshow' });
    expect(game.engine.parseAction({ t: 'sideshow', accept: true })).toEqual({ t: 'sideshow', accept: true });
    expect(game.engine.parseAction({ t: 'sideshow', accept: 'yes' })).toBeNull();
    expect(game.engine.parseAction({ t: 'bogus' })).toBeNull();

    expect(game.settings.parse({ startingChips: 999, boot: 12, potLimit: 99, sideshow: 'no', matchLength: 5 })).toEqual(
      DEFAULT_ST,
    );
    expect(game.settings.parse({ startingChips: 5000, boot: 50, potLimit: 128, sideshow: false, matchLength: 0 })).toEqual({
      startingChips: 5000,
      boot: 50,
      potLimit: 128,
      sideshow: false,
      matchLength: 0,
    });

    // Short-stack all-in in 3-player game: P1 goes short all-in with 15 chips when seen call is 40,
    // wins main pot against P2 & P0, while P2 (better than P0) wins side pot; chips stay conserved.
    let s = fixed(
      [
        ['4S', '5H', '9D'], // P0: weak
        ['AS', 'AH', 'AD'], // P1: Trail of Aces (short stack)
        ['KS', 'KH', 'KD'], // P2: Trail of Kings
      ],
      {
        chips: [500, 15, 500],
        contrib: [50, 50, 50],
        pot: 150,
        stake: 20,
        seen: [true, true, true],
        turn: 1,
      },
    );
    // P1 calls (short all-in for 15; contrib 65).
    s = apply(s, 1, { t: 'call' }, 2000)!;
    expect(s.chips[1]).toBe(0);
    // P2 calls 40 (contrib 90).
    s = apply(s, 2, { t: 'call' }, 2100)!;
    // P0 calls 40 (contrib 90) -> wait: P1 is all-in, P0 and P2 still have chips, so play continues until P0 packs or shows.
    s = apply(s, 0, { t: 'call' }, 2200)!;
    // P2 packs, leaving P1 (all-in) and P0 (chips > 0, contrib 90 >= 65) -> automatic allIn showdown!
    s = apply(s, 2, { t: 'pack' }, 2300)!;
    expect(s.phase).toBe('handOver');
    expect(s.handResult!.reason).toBe('allIn');
    expect(sumChips(s)).toBe(150 + 500 + 15 + 500);
    // P1 had contrib 65, so P1 wins 65 * 3 = 195; P0 gets excess 25 + 25 = 50 (from P0 and P2 above 65).
    expect(s.chips[1]).toBe(195);
    expect(s.chips[0]).toBe(500 - 40 + 50);

    // Busted player at hand start is excluded in next hand.
    const sBust = fixed([['AS', 'KH', 'QD'], ['2S', '5H', '9D'], ['3S', '6H', 'JD']], {
      chips: [1000, 0, 1000],
      turn: 0,
    });
    const nextHand = apply(
      { ...sBust, phase: 'handOver', handOverAt: 1000 },
      0,
      { t: 'next' },
      2000,
    )!;
    expect(nextHand.busted).toEqual([false, true, false]);
    expect(nextHand.packed).toEqual([false, true, false]);
    expect(nextHand.hands[1]).toEqual([]);
  });
});

async function runBots(r: MatchRunner<TPState>, clock: { now: number }): Promise<void> {
  for (let i = 0; i < 8000 && !r.over; i++) {
    await Promise.resolve();
    const st = r.state;
    expect(sumChips(st)).toBe(r.players.length * st.settings.startingChips);
    if (st.phase === 'handOver') {
      clock.now += 5000;
      r.tick();
    }
  }
}

describe('teen patti bots & runner', () => {
  it.each([2, 3, 6])('bots finish a %i-player match and conserve chips', async (n) => {
    const clock = { now: 1000 };
    const r = new MatchRunner<TPState>(
      game,
      players(n, 'normal'),
      { matchLength: 20, startingChips: 1000, boot: 10 },
      { manual: true, now: () => clock.now },
    );
    await runBots(r, clock);
    expect(r.over).toBe(true);
    expect(sumChips(r.state)).toBe(n * 1000);
    expect(r.summary().outcome!.winners.length).toBeGreaterThan(0);
    r.stop();
  });
});
