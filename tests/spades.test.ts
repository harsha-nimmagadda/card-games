import { describe, expect, it } from 'vitest';
import game from '../src/games/spades';
import {
  apply,
  DEFAULT_SETTINGS,
  HAND_OVER_MS,
  init,
  parseSettings,
  parseView,
  summary,
  tick,
  TRICK_DONE_MS,
  trickWinner,
  view,
  whyNot,
  contractOf,
  type SpadesState,
} from '../src/games/spades/engine';
import type { BotLevel, PlayerInfo } from '../src/games/types';
import { MatchRunner } from '../src/shell/runner';

const makePlayers = (levels?: [BotLevel, BotLevel, BotLevel, BotLevel]): PlayerInfo[] =>
  [0, 1, 2, 3].map((seat) => ({
    seat,
    name: `P${seat}`,
    kind: levels ? 'bot' : 'human',
    botLevel: levels ? levels[seat] : undefined,
  }));

/** Helper to drive a manual MatchRunner with a fake clock until over or hand cap reached. */
async function playManual(
  levels: [BotLevel, BotLevel, BotLevel, BotLevel],
  settings: unknown = { target: 300 },
  maxHands = 30,
): Promise<{ runner: MatchRunner<SpadesState>; hands: number }> {
  let now = 1000;
  const r = new MatchRunner(game, makePlayers(levels), settings, { manual: true, now: () => now });
  for (let step = 0; step < 6000 && !r.over; step++) {
    await Promise.resolve();
    const st = r.state as SpadesState;
    if (st.handNumber > maxHands) break;
    if (st.phase === 'trickDone') {
      now += TRICK_DONE_MS + 10;
      r.tick();
    } else if (st.phase === 'handOver') {
      now += HAND_OVER_MS + 10;
      r.tick();
    }
  }
  return { runner: r, hands: (r.state as SpadesState).handNumber };
}

describe('spades engine', () => {
  it('deals 13 cards to each of 4 players and rotates dealer across hands', () => {
    const s = init(makePlayers(), DEFAULT_SETTINGS, 42, 0);
    expect(s.hands.map((h) => h.length)).toEqual([13, 13, 13, 13]);
    const all = new Set(s.hands.flat());
    expect(all.size).toBe(52);
    expect(s.phase).toBe('bid');
    expect(s.turn).toBe((s.dealer + 1) % 4);
  });

  it('enforces follow suit and allows trumping or sloughing only when void', () => {
    const base = init(makePlayers(), DEFAULT_SETTINGS, 1, 0);
    const s: SpadesState = {
      ...base,
      phase: 'play',
      turn: 1,
      bids: [3, 3, 3, 4],
      hands: [['AS'], ['KH', '2H', '9S'], ['3C'], ['4D']],
      trick: [{ seat: 0, card: 'AH' }],
      spadesBroken: false,
    };
    // Seat 1 holds Hearts so cannot play 9S
    expect(apply(s, 1, { t: 'play', card: '9S' }, 10)).toBeNull();
    // Out-of-turn rejected
    expect(apply(s, 2, { t: 'play', card: '3C' }, 10)).toBeNull();
    // Legal follow suit works
    const afterFollow = apply(s, 1, { t: 'play', card: '2H' }, 10);
    expect(afterFollow).not.toBeNull();
    expect(afterFollow!.spadesBroken).toBe(false);

    // Seat 1 void in Hearts can trump with 9S and breaks spades
    const voidState: SpadesState = {
      ...s,
      hands: [['AS'], ['9S', '3C'], ['4C'], ['4D']],
    };
    const afterTrump = apply(voidState, 1, { t: 'play', card: '9S' }, 10);
    expect(afterTrump).not.toBeNull();
    expect(afterTrump!.spadesBroken).toBe(true);
  });

  it('enforces spades breaking and lead rules', () => {
    const base = init(makePlayers(), DEFAULT_SETTINGS, 2, 0);
    const s: SpadesState = {
      ...base,
      phase: 'play',
      turn: 0,
      bids: [3, 3, 3, 4],
      hands: [['AS', '4D'], ['2D'], ['3D'], ['5D']],
      trick: [],
      spadesBroken: false,
    };
    // Cannot lead spades before broken while holding Diamonds
    expect(apply(s, 0, { t: 'play', card: 'AS' }, 10)).toBeNull();
    expect(apply(s, 0, { t: 'play', card: '4D' }, 10)).not.toBeNull();

    // Allowed to lead spades if holding ONLY spades
    const onlySpades: SpadesState = {
      ...s,
      hands: [['AS', '2S'], ['2D'], ['3D'], ['5D']],
    };
    const ledSpade = apply(onlySpades, 0, { t: 'play', card: '2S' }, 10);
    expect(ledSpade).not.toBeNull();
    expect(ledSpade!.spadesBroken).toBe(true);

    // Allowed to lead spades once broken
    const broken: SpadesState = { ...s, spadesBroken: true };
    expect(apply(broken, 0, { t: 'play', card: 'AS' }, 10)).not.toBeNull();
  });

  it('determines trick winner correctly (highest spade else highest of led suit)', () => {
    expect(
      trickWinner([
        { seat: 0, card: 'QH' },
        { seat: 1, card: 'AH' },
        { seat: 2, card: 'KD' }, // off-suit non-spade cannot win
        { seat: 3, card: '2C' },
      ]),
    ).toBe(1);

    expect(
      trickWinner([
        { seat: 0, card: 'AH' },
        { seat: 1, card: '2S' }, // trump beats Ace of led suit
        { seat: 2, card: 'KH' },
        { seat: 3, card: 'AC' },
      ]),
    ).toBe(1);

    expect(
      trickWinner([
        { seat: 0, card: 'AH' },
        { seat: 1, card: '2S' },
        { seat: 2, card: 'TS' },
        { seat: 3, card: 'AS' },
      ]),
    ).toBe(3);
  });

  it('scores made and failed contracts, bags, and 10-bag penalty', () => {
    const base = init(makePlayers(), DEFAULT_SETTINGS, 3, 0);
    // Simulate end of 13th trick during trickDone
    const endTrick: SpadesState = {
      ...base,
      phase: 'trickDone',
      phaseAt: 100,
      bids: [3, 4, 2, 2], // Team 0 contract = 5, Team 1 contract = 6
      tricksWon: [4, 2, 3, 4], // Team 0 won 7 (+2 bags -> 52), Team 1 won 6 (+0 bags -> 60)
      teamScores: [100, 100],
      teamBags: [9, 0], // Team 0 has 9 bags + 2 = 11 -> -100 penalty, 1 bag left!
      trickWinner: 0,
    };
    const handOver = tick(endTrick, 100 + TRICK_DONE_MS)!;
    expect(handOver.phase).toBe('handOver');
    expect(handOver.teamScores).toEqual([100 + 52 - 100, 160]);
    expect(handOver.teamBags).toEqual([1, 0]);
    expect(handOver.handBreakdown![0].bagPenalty).toBe(-100);
    expect(handOver.handBreakdown![0].overtricks).toBe(2);

    // Failed contract: Team 0 bids 6, wins 5 -> -60
    const failedState: SpadesState = {
      ...base,
      phase: 'trickDone',
      phaseAt: 100,
      bids: [4, 3, 2, 4], // Team 0 contract = 6, Team 1 contract = 7
      tricksWon: [2, 4, 3, 4], // Team 0 won 5 (-60), Team 1 won 8 (+71)
      teamScores: [0, 0],
      teamBags: [0, 0],
      trickWinner: 1,
    };
    const failedOver = tick(failedState, 100 + TRICK_DONE_MS)!;
    expect(failedOver.teamScores).toEqual([-60, 71]);
    expect(failedOver.teamBags).toEqual([0, 1]);
  });

  it('scores nil success and nil failure (failed nil tricks count as bags, not toward partner contract)', () => {
    const base = init(makePlayers(), DEFAULT_SETTINGS, 4, 0);
    // Seat 0 bids Nil and takes 0 -> +100. Seat 2 bids 5 and takes 5 -> +50. Total +150.
    // Seat 1 bids Nil and takes 2 -> -100 and +2 bags. Seat 3 bids 6 and takes 6 -> +60 (failed nil tricks don't help, and don't add contract overtricks!).
    const st: SpadesState = {
      ...base,
      phase: 'trickDone',
      phaseAt: 0,
      bids: [0, 0, 5, 6],
      tricksWon: [0, 2, 5, 6],
      teamScores: [0, 0],
      teamBags: [0, 0],
      trickWinner: 0,
    };
    const ho = tick(st, TRICK_DONE_MS)!;
    expect(ho.teamScores).toEqual([150, -40]);
    expect(ho.teamBags).toEqual([0, 2]);
    expect(ho.handBreakdown![0].nils).toEqual([{ seat: 0, made: true, tricks: 0 }]);
    expect(ho.handBreakdown![1].nils).toEqual([{ seat: 1, made: false, tricks: 2 }]);

    // Verify failed nil tricks do NOT rescue partner's short contract:
    // Seat 1 bids 0, takes 2. Seat 3 bids 5, takes 4 -> Team 1 contract (5) fails (-50) AND nil fails (-100) AND +2 bags!
    const st2: SpadesState = {
      ...base,
      phase: 'trickDone',
      phaseAt: 0,
      bids: [3, 0, 4, 5],
      tricksWon: [3, 2, 4, 4],
      teamScores: [0, 0],
      teamBags: [0, 0],
      trickWinner: 2,
    };
    const ho2 = tick(st2, TRICK_DONE_MS)!;
    expect(ho2.teamScores[1]).toBe(-150);
    expect(ho2.teamBags[1]).toBe(2);
  });

  it('handles game end conditions (target reached, both reach target, -200 floor) and summary scores', () => {
    const base = init(makePlayers(), { target: 500, nil: true, bagsPenalty: true }, 5, 0);
    // Both reach >= 500: higher wins
    const bothOver: SpadesState = {
      ...base,
      phase: 'handOver',
      teamScores: [510, 540],
      phaseAt: 0,
    };
    const over1 = apply(bothOver, 0, { t: 'next' }, 10)!;
    expect(over1.phase).toBe('over');
    const sum1 = summary(view(over1, null));
    expect(sum1.outcome!.winners).toEqual([1, 3]);
    expect(sum1.scores).toEqual([510, 540, 510, 540]);

    // Team 1 at -200 loses to Team 0
    const floorLose: SpadesState = {
      ...base,
      phase: 'handOver',
      teamScores: [120, -200],
      phaseAt: 0,
    };
    const over2 = apply(floorLose, 2, { t: 'next' }, 10)!;
    expect(over2.phase).toBe('over');
    expect(summary(view(over2, null)).outcome!.winners).toEqual([0, 2]);

    // Exact tie at target continues to a tiebreaker hand
    const tieTarget: SpadesState = {
      ...base,
      phase: 'handOver',
      teamScores: [500, 500],
      phaseAt: 0,
    };
    const nextHand = apply(tieTarget, 0, { t: 'next' }, 10)!;
    expect(nextHand.phase).toBe('bid');
    expect(nextHand.handNumber).toBe(2);
  });

  it('redacts hidden hands in views and validates parseView / parseAction / settings', () => {
    const s = init(makePlayers(), DEFAULT_SETTINGS, 9, 0);
    const v1 = view(s, 1);
    expect(Array.isArray(v1.hands[1])).toBe(true);
    expect(typeof v1.hands[0]).toBe('number');
    expect(typeof v1.hands[2]).toBe('number');
    expect(typeof v1.hands[3]).toBe('number');

    const json = JSON.stringify(v1);
    for (const c of [...s.hands[0]!, ...s.hands[2]!, ...s.hands[3]!]) {
      expect(json).not.toContain(`"${c}"`);
    }

    expect(parseView(JSON.parse(json))).toEqual(v1);
    const full = view(s, null);
    expect(parseView(JSON.parse(JSON.stringify(full)))).toEqual(full);

    // Reject junk views
    expect(parseView(null)).toBeNull();
    expect(parseView({ ...v1, phase: 'bogus' })).toBeNull();
    expect(parseView({ ...v1, turn: 4 })).toBeNull();
    expect(parseView({ ...v1, hands: [['ZZ'], 13, 13, 13] })).toBeNull();
    expect(parseView({ ...v1, bids: [14, null, null, null] })).toBeNull();
    expect(parseView({ ...v1, trick: [{ seat: 0, card: 'XX' }] })).toBeNull();

    // parseAction & settings
    expect(game.engine.parseAction({ t: 'bid', n: 0 })).toEqual({ t: 'bid', n: 0 });
    expect(game.engine.parseAction({ t: 'bid', n: 14 })).toBeNull();
    expect(game.engine.parseAction({ t: 'play', card: 'AS' })).toEqual({ t: 'play', card: 'AS' });
    expect(game.engine.parseAction({ t: 'play', card: '1S' })).toBeNull();
    expect(game.engine.parseAction({ t: 'next' })).toEqual({ t: 'next' });
    expect(parseSettings({ target: 999, nil: 'yes' })).toEqual(DEFAULT_SETTINGS);
    expect(parseSettings({ target: 300, nil: false, bagsPenalty: false })).toEqual({
      target: 300,
      nil: false,
      bagsPenalty: false,
    });
  });

  it('skips 10-bag penalty when bagsPenalty setting is false', () => {
    const base = init(makePlayers(), { target: 500, nil: true, bagsPenalty: false }, 11, 0);
    const st: SpadesState = {
      ...base,
      phase: 'trickDone',
      phaseAt: 0,
      bids: [3, 3, 2, 3], // Team 0 contract 5, Team 1 contract 6
      tricksWon: [4, 3, 3, 3], // Team 0 wins 7 (+2 bags -> 52), Team 1 wins 6 (+0)
      teamScores: [100, 100],
      teamBags: [9, 0],
      trickWinner: 0,
    };
    const ho = tick(st, TRICK_DONE_MS)!;
    expect(ho.teamScores[0]).toBe(152);
    expect(ho.teamBags[0]).toBe(11);
    expect(ho.handBreakdown![0].bagPenalty).toBe(0);
  });

  it('rejects nil bid when nil setting is disabled', () => {
    const s = init(makePlayers(), { target: 500, nil: false, bagsPenalty: true }, 12, 0);
    expect(apply(s, s.turn, { t: 'bid', n: 0 }, 10)).toBeNull();
    expect(apply(s, s.turn, { t: 'bid', n: 1 }, 10)).not.toBeNull();
  });

  it('bots complete full 4-player games cleanly via MatchRunner', async () => {
    const { runner, hands } = await playManual(['normal', 'normal', 'normal', 'normal'], { target: 500, nil: true }, 40);
    expect(hands).toBeLessThanOrEqual(40);
    expect(runner.over).toBe(true);
    expect(runner.summary().outcome!.winners.length).toBe(2);
    runner.stop();
  });

  it('says why a card may not be played', () => {
    expect(whyNot(['AS', '4D'], 'AS', [], false)).toMatch(/only be led/);
    expect(whyNot(['AS', '4D'], 'AS', [], true)).toBeNull();
    expect(whyNot(['AS', '4D'], 'AS', [{ seat: 1, card: '9D' }], true)).toMatch(/still have diamonds/);
    expect(whyNot(['AS', '4C'], 'AS', [{ seat: 1, card: '9D' }], false)).toBeNull();
  });

  it('tells how a contract stands, without the tricks of a nil bidder', () => {
    expect(contractOf({ bids: [3, 4, 2, 0], tricksWon: [3, 1, 2, 1] }, 0)).toEqual({ bid: 5, won: 5, state: 'made' });
    expect(contractOf({ bids: [3, 4, 2, 0], tricksWon: [3, 1, 2, 1] }, 1)).toEqual({ bid: 4, won: 1, state: 'open' });
    expect(contractOf({ bids: [3, 4, 2, 0], tricksWon: [6, 1, 3, 1] }, 1)).toEqual({ bid: 4, won: 1, state: 'set' });
    expect(contractOf({ bids: [0, 4, 0, 3], tricksWon: [0, 0, 0, 0] }, 0).state).toBe('none');
  });

  it('collects match facts and shows them only at the end', () => {
    const base = init(makePlayers(), DEFAULT_SETTINGS, 3, 0);
    let s: SpadesState = { ...base, phase: 'trickDone', phaseAt: 0, bids: [0, 4, 5, 4], tricksWon: [0, 3, 6, 4], teamScores: [430, 100], trickWinner: 2 };
    s = tick(s, TRICK_DONE_MS)!;
    expect(view(s, 0).stats).toBeNull();
    s = apply(s, 0, { t: 'next' }, 0)!;
    const v = view(s, 0);
    expect(v.phase).toBe('over');
    expect(v.stats).toEqual({ history: [[0, 0], [581, 20]], made: [1, 0], bid: [1, 1], nilsMade: [1, 0], nils: [1, 0], bags: [1, 0] });
    expect(parseView(JSON.parse(JSON.stringify(v)))).toEqual(v);
    expect(parseView({ ...v, stats: { ...v.stats, nils: [1] } })).toBeNull();
  });

  it('says who won and why the match ended', () => {
    const v = { ...view(init(makePlayers(), DEFAULT_SETTINGS, 3, 0), null), phase: 'over' as const };
    const out = (teamScores: [number, number]) => summary({ ...v, teamScores }).outcome!;
    expect(out([510, 372])).toMatchObject({ winners: [0, 2], title: `${v.names[0]} & ${v.names[2]} win`, text: 'First to 500: 510 to 372' });
    expect(out([506, 523]).text).toBe('Both sides passed 500: 523 to 506');
    expect(out([-210, 80]).text).toMatch(/fell to −200: 80 to −210$/);
    expect(out([520, 520])).toMatchObject({ winners: [], title: undefined });
  });
});
