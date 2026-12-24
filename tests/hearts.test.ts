import { describe, expect, it } from 'vitest';
import { makeDeck } from '../src/cards/deck';
import game from '../src/games/hearts';
import {
  DEFAULT_SETTINGS,
  HAND_OVER_MS,
  TRICK_DONE_MS,
  apply,
  init,
  legalPlays,
  parseAction,
  parseSettings,
  parseView,
  passDirection,
  passTarget,
  summary,
  tick,
  trickWinner,
  view,
  whyNot,
  type HeartsSettings,
  type HeartsState,
} from '../src/games/hearts/engine';
import { getGame } from '../src/games/registry';
import { makeRng } from '../src/games/rng';
import type { BotLevel, PlayerInfo } from '../src/games/types';
import { MatchRunner } from '../src/shell/runner';

const fourPlayers = (levels: BotLevel | BotLevel[] = 'normal'): PlayerInfo[] =>
  Array.from({ length: 4 }, (_, i) => ({
    seat: i,
    name: `P${i}`,
    kind: 'bot',
    botLevel: Array.isArray(levels) ? levels[i] : levels,
  }));

const humanPlayers = (): PlayerInfo[] =>
  Array.from({ length: 4 }, (_, i) => ({ seat: i, name: `P${i}`, kind: 'human' }));

function makePlayState(
  hands: string[][],
  overrides: Partial<HeartsState> = {},
  settings: HeartsSettings = DEFAULT_SETTINGS,
): HeartsState {
  const base = init(humanPlayers(), settings, 1);
  return {
    ...base,
    phase: 'play',
    passDir: 'none',
    hands: hands.map((h) => h.slice()),
    passed: [null, null, null, null],
    received: [null, null, null, null],
    turn: 0,
    leader: 0,
    trickNum: 0,
    trick: [],
    lastTrick: null,
    played: [],
    voids: [[], [], [], []],
    heartsBroken: false,
    heartsTaken: [0, 0, 0, 0],
    qsTakenBy: null,
    scores: [0, 0, 0, 0],
    handDelta: null,
    moonShooter: null,
    phaseUntil: 0,
    ...overrides,
  };
}

async function runMatchToEnd(
  r: MatchRunner<HeartsState>,
  clock: { now: number },
  maxSteps = 8000,
): Promise<void> {
  for (let i = 0; i < maxSteps && !r.over; i++) {
    await Promise.resolve();
    if (r.over) break;
    const st = r.state;
    if (st.phase === 'trickDone') {
      clock.now += TRICK_DONE_MS;
      r.tick();
    } else if (st.phase === 'handOver') {
      clock.now += HAND_OVER_MS;
      r.tick();
    }
  }
}

describe('hearts engine', () => {
  it('requires 4 players and deals 13 unique cards each', () => {
    expect(() => init(humanPlayers().slice(0, 3), DEFAULT_SETTINGS, 1)).toThrow();
    const s = init(humanPlayers(), DEFAULT_SETTINGS, 42);
    expect(s.hands).toHaveLength(4);
    for (const h of s.hands) expect(h).toHaveLength(13);
    const all = new Set(s.hands.flat());
    expect(all.size).toBe(52);
  });

  it('follows passing rotation (left, right, across, none, repeat) and target seats', () => {
    expect(passDirection(0)).toBe('left');
    expect(passDirection(1)).toBe('right');
    expect(passDirection(2)).toBe('across');
    expect(passDirection(3)).toBe('none');
    expect(passDirection(4)).toBe('left');

    expect(passTarget(0, 'left')).toBe(1);
    expect(passTarget(3, 'left')).toBe(0);
    expect(passTarget(0, 'right')).toBe(3);
    expect(passTarget(1, 'right')).toBe(0);
    expect(passTarget(0, 'across')).toBe(2);
    expect(passTarget(1, 'across')).toBe(3);
  });

  it('handles simultaneous passing and redacts hidden cards before and after pass', () => {
    let s = init(humanPlayers(), DEFAULT_SETTINGS, 7);
    expect(s.phase).toBe('pass');
    expect(s.passDir).toBe('left');
    expect(summary(view(s, null)).toAct).toEqual([0, 1, 2, 3]);

    const p0Cards = s.hands[0]!.slice(0, 3);
    const p1Cards = s.hands[1]!.slice(0, 3);
    const p2Cards = s.hands[2]!.slice(0, 3);
    const p3Cards = s.hands[3]!.slice(0, 3);

    // Reject illegal pass: wrong count, duplicates, cards not in hand
    expect(apply(s, 0, { t: 'pass', cards: p0Cards.slice(0, 2) }, 0)).toBeNull();
    expect(apply(s, 0, { t: 'pass', cards: [p0Cards[0]!, p0Cards[0]!, p0Cards[1]!] }, 0)).toBeNull();
    expect(apply(s, 0, { t: 'pass', cards: p1Cards }, 0)).toBeNull();

    // Seat 0 passes
    s = apply(s, 0, { t: 'pass', cards: p0Cards }, 0)!;
    expect(s.phase).toBe('pass');
    // Seat 0 cannot pass twice
    expect(apply(s, 0, { t: 'pass', cards: p0Cards }, 0)).toBeNull();
    expect(summary(view(s, null)).toAct).toEqual([1, 2, 3]);

    // Seat 1 cannot see the cards Seat 0 is passing to Seat 1 until everyone passes!
    const v1Before = view(s, 1);
    expect(v1Before.myReceived).toBeNull();
    expect(v1Before.myPassed).toBeNull();
    const v1Json = JSON.stringify(v1Before);
    for (const c of s.hands[0]!) expect(v1Json).not.toContain(`"${c}"`);
    for (const c of s.hands[2]!) expect(v1Json).not.toContain(`"${c}"`);
    for (const c of s.hands[3]!) expect(v1Json).not.toContain(`"${c}"`);

    // Seat 0 sees its own passed cards
    const v0Before = view(s, 0);
    expect(v0Before.myPassed).toEqual(p0Cards);
    expect(v0Before.myReceived).toBeNull();

    // Remaining seats pass
    s = apply(s, 1, { t: 'pass', cards: p1Cards }, 0)!;
    s = apply(s, 2, { t: 'pass', cards: p2Cards }, 0)!;
    s = apply(s, 3, { t: 'pass', cards: p3Cards }, 0)!;

    expect(s.phase).toBe('play');
    expect(s.hands.every((h) => h.length === 13)).toBe(true);
    // Left pass: seat 1 receives p0Cards, seat 2 receives p1Cards, etc.
    expect(view(s, 1).myReceived).toEqual(p0Cards);
    expect(view(s, 2).myReceived).toEqual(p1Cards);
    expect(view(s, 3).myReceived).toEqual(p2Cards);
    expect(view(s, 0).myReceived).toEqual(p3Cards);
    for (const c of p0Cards) expect(s.hands[1]).toContain(c);
    expect(s.hands[s.turn]).toContain('2C');
  });

  it('enforces 2C lead and first-trick no-points rule', () => {
    const s = makePlayState(
      [
        ['2C', 'AS', 'KH'],
        ['3C', 'QS', '2H'],
        ['4D', 'QS', '3H'], // void in clubs; holds 4D, QS, 3H (must play 4D when noPointsFirstTrick=true)
        ['AH', 'JH'], // void in clubs and only points (allowed when nothing else)
      ],
      { trickNum: 0, turn: 0 },
    );

    // Seat 0 must lead 2C
    expect(legalPlays(s.hands[0]!, s.trick, 0, false, s.settings)).toEqual(['2C']);
    expect(apply(s, 0, { t: 'play', card: 'AS' }, 0)).toBeNull();
    let cur = apply(s, 0, { t: 'play', card: '2C' }, 100)!;

    // Seat 1 must follow suit (3C)
    expect(apply(cur, 1, { t: 'play', card: 'QS' }, 100)).toBeNull();
    cur = apply(cur, 1, { t: 'play', card: '3C' }, 100)!;

    // Seat 2 is void in clubs, has 4D, QS, 3H: cannot play QS or 3H on first trick
    expect(legalPlays(cur.hands[2]!, cur.trick, 0, false, cur.settings)).toEqual(['4D']);
    expect(apply(cur, 2, { t: 'play', card: 'QS' }, 100)).toBeNull();
    expect(apply(cur, 2, { t: 'play', card: '3H' }, 100)).toBeNull();
    cur = apply(cur, 2, { t: 'play', card: '4D' }, 100)!;
    expect(cur.voids[2]).toContain('C');

    // Seat 3 has ONLY hearts: allowed to play a heart on first trick
    expect(legalPlays(cur.hands[3]!, cur.trick, 0, false, cur.settings)).toEqual(['AH', 'JH']);
    cur = apply(cur, 3, { t: 'play', card: 'AH' }, 100)!;
    expect(cur.heartsBroken).toBe(true);
    expect(cur.phase).toBe('trickDone');

    // With noPointsFirstTrick: false, seat 2 could play QS or 3H on first trick
    const sAllowPts = makePlayState(
      [
        ['2C', 'AS'],
        ['3C', '4C'],
        ['4D', 'QS', '3H'],
        ['5C', '6C'],
      ],
      { trickNum: 0, turn: 0 },
      { target: 100, noPointsFirstTrick: false },
    );
    let cur2 = apply(sAllowPts, 0, { t: 'play', card: '2C' }, 0)!;
    cur2 = apply(cur2, 1, { t: 'play', card: '3C' }, 0)!;
    expect(legalPlays(cur2.hands[2]!, cur2.trick, 0, false, cur2.settings)).toEqual(['4D', 'QS', '3H']);
  });

  it('enforces follow suit, hearts lead restriction, and breaking hearts on H or QS', () => {
    // Cannot lead hearts before heartsBroken unless holding only hearts
    const s = makePlayState(
      [
        ['4S', 'AH'],
        ['QS', '2S'],
        ['5S', '6D'],
        ['7S', '8D'],
      ],
      { trickNum: 1, turn: 0, heartsBroken: false },
    );
    expect(legalPlays(s.hands[0]!, [], 1, false, s.settings)).toEqual(['4S']);
    expect(apply(s, 0, { t: 'play', card: 'AH' }, 0)).toBeNull();

    // Only hearts in hand -> allowed to lead hearts even if unbroken
    expect(legalPlays(['2H', '9H'], [], 1, false, s.settings)).toEqual(['2H', '9H']);

    // Playing QS breaks hearts
    let cur = apply(s, 0, { t: 'play', card: '4S' }, 0)!;
    cur = apply(cur, 1, { t: 'play', card: 'QS' }, 0)!;
    expect(cur.heartsBroken).toBe(true);
  });

  it('says why a card may not be played', () => {
    const st = DEFAULT_SETTINGS;
    expect(whyNot(['2C', 'AS'], 'AS', [], 0, false, st)).toMatch(/2♣/);
    expect(whyNot(['4S', 'AH'], 'AH', [], 3, false, st)).toMatch(/lead a heart/);
    expect(whyNot(['4S', 'AH'], 'AH', [], 3, true, st)).toBeNull();
    const led = [{ seat: 1, card: '9C' }];
    expect(whyNot(['3C', 'AH'], 'AH', led, 4, true, st)).toMatch(/still have clubs/);
    expect(whyNot(['3D', 'QS'], 'QS', led, 0, false, st)).toMatch(/first trick/);
    expect(whyNot(['3D', 'QS'], 'QS', led, 1, false, st)).toBeNull();
  });

  it('collects match facts and shows them only at the end', () => {
    const s = makePlayState([['2D'], ['3D'], ['AD'], ['KH']], { trickNum: 12, heartsBroken: true, heartsTaken: [0, 5, 7, 0], qsTakenBy: 2, scores: [20, 40, 90, 10] });
    let cur = s;
    for (const [seat, card] of [[0, '2D'], [1, '3D'], [2, 'AD'], [3, 'KH']] as const) cur = apply(cur, seat, { t: 'play', card }, 0)!;
    cur = tick(cur, TRICK_DONE_MS)!;
    expect(view(cur, 0).stats).toBeNull();
    cur = apply(cur, 0, { t: 'next' }, 0)!;
    const v = view(cur, 0);
    expect(v.stats).toEqual({ history: [[0, 0, 0, 0], [20, 45, 111, 10]], queens: [0, 0, 1, 0], clean: [1, 0, 0, 1], moons: [0, 0, 0, 0] });
    expect(parseView(JSON.parse(JSON.stringify(v)))).toEqual(v);
    expect(parseView({ ...v, stats: { ...v.stats, moons: [1] } })).toBeNull();
  });

  it('determines trick winner by highest card of led suit only', () => {
    expect(
      trickWinner([
        { seat: 2, card: 'TD' },
        { seat: 3, card: 'AS' }, // off-suit ace cannot win
        { seat: 0, card: 'KD' },
        { seat: 1, card: 'AH' }, // off-suit ace cannot win
      ]),
    ).toBe(0);
    expect(
      trickWinner([
        { seat: 1, card: '2C' },
        { seat: 2, card: 'AC' },
        { seat: 3, card: 'KC' },
        { seat: 0, card: 'QC' },
      ]),
    ).toBe(2);
  });

  it('scores hearts (1) and QS (13), and Shoot the Moon (0 for shooter, +26 others)', () => {
    // Last trick of a hand where seat 2 has taken all 12 previous hearts + QS and wins the 13th heart
    const s = makePlayState(
      [['2D'], ['3D'], ['AD'], ['KH']],
      {
        trickNum: 12,
        turn: 0,
        leader: 0,
        heartsBroken: true,
        heartsTaken: [0, 0, 12, 0],
        qsTakenBy: 2,
      },
    );
    let cur = apply(s, 0, { t: 'play', card: '2D' }, 1000)!;
    cur = apply(cur, 1, { t: 'play', card: '3D' }, 1000)!;
    cur = apply(cur, 2, { t: 'play', card: 'AD' }, 1000)!;
    cur = apply(cur, 3, { t: 'play', card: 'KH' }, 1000)!;

    expect(cur.phase).toBe('trickDone');
    expect(cur.turn).toBe(2);
    expect(cur.heartsTaken[2]).toBe(13);

    // Wait 1200ms tick -> handOver
    expect(tick(cur, 1000 + TRICK_DONE_MS - 1)).toBeNull();
    cur = tick(cur, 1000 + TRICK_DONE_MS)!;
    expect(cur.phase).toBe('handOver');
    expect(cur.moonShooter).toBe(2);
    expect(cur.handDelta).toEqual([26, 26, 0, 26]);
    expect(cur.scores).toEqual([26, 26, 0, 26]);
  });

  it('ends game when someone reaches target score (50/100) with lowest score winning and ties shared', () => {
    const s = makePlayState(
      [['2C'], ['3C'], ['4C'], ['AH']],
      {
        trickNum: 12,
        turn: 0,
        leader: 0,
        heartsBroken: true,
        heartsTaken: [5, 3, 4, 0],
        qsTakenBy: 1,
        scores: [30, 88, 30, 60],
      },
      { target: 100, noPointsFirstTrick: true },
    );
    let cur = apply(s, 0, { t: 'play', card: '2C' }, 0)!;
    cur = apply(cur, 1, { t: 'play', card: '3C' }, 0)!;
    cur = apply(cur, 2, { t: 'play', card: '4C' }, 0)!;
    cur = apply(cur, 3, { t: 'play', card: 'AH' }, 0)!;

    // Seat 2 wins trick (+1H -> 5), seat 1 had 3 + 13 = 16 -> total 104 >= 100
    cur = tick(cur, TRICK_DONE_MS)!;
    expect(cur.phase).toBe('handOver');
    expect(cur.scores).toEqual([35, 104, 35, 60]);

    // Advance via {t:'next'} -> over, seats 0 and 2 tie with 35
    cur = apply(cur, 0, { t: 'next' }, TRICK_DONE_MS)!;
    expect(cur.phase).toBe('over');
    const sum = summary(view(cur, null));
    expect(sum.outcome).not.toBeNull();
    expect(sum.outcome!.winners).toEqual([0, 2]);
  });

  it('trickDone can also be cleared immediately by the winner leading the next trick', () => {
    const s = makePlayState(
      [
        ['2C', '5D'],
        ['3C', '6D'],
        ['AC', '7D'],
        ['4C', '8D'],
      ],
      { trickNum: 0, turn: 0 },
    );
    let cur = apply(s, 0, { t: 'play', card: '2C' }, 100)!;
    cur = apply(cur, 1, { t: 'play', card: '3C' }, 100)!;
    cur = apply(cur, 2, { t: 'play', card: 'AC' }, 100)!;
    cur = apply(cur, 3, { t: 'play', card: '4C' }, 100)!;
    expect(cur.phase).toBe('trickDone');
    expect(cur.turn).toBe(2);

    // Non-winner cannot lead
    expect(apply(cur, 0, { t: 'play', card: '5D' }, 200)).toBeNull();
    // Winner leads immediately before TRICK_DONE_MS
    cur = apply(cur, 2, { t: 'play', card: '7D' }, 200)!;
    expect(cur.phase).toBe('play');
    expect(cur.trickNum).toBe(1);
    expect(cur.trick).toEqual([{ seat: 2, card: '7D' }]);
    expect(cur.turn).toBe(3);
  });

  it('validates parseView round-trip, redaction, parseAction, and parseSettings', () => {
    const s = init(humanPlayers(), DEFAULT_SETTINGS, 19);
    const v1 = view(s, 1);
    expect(Array.isArray(v1.hands[1])).toBe(true);
    expect(typeof v1.hands[0]).toBe('number');
    expect(typeof v1.hands[2]).toBe('number');
    expect(typeof v1.hands[3]).toBe('number');

    const json1 = JSON.stringify(v1);
    for (const c of [...s.hands[0]!, ...s.hands[2]!, ...s.hands[3]!]) {
      expect(json1).not.toContain(`"${c}"`);
    }

    expect(parseView(JSON.parse(json1))).toEqual(v1);
    const full = view(s, null);
    expect(parseView(JSON.parse(JSON.stringify(full)))).toEqual(full);

    // Reject junk views
    expect(parseView(null)).toBeNull();
    expect(parseView({ ...v1, hands: [['ZZ'], 13, 13, 13] })).toBeNull();
    expect(parseView({ ...v1, hands: [13, 13, 13] })).toBeNull();
    expect(parseView({ ...v1, turn: 4 })).toBeNull();
    expect(parseView({ ...v1, passDir: 'diagonal' })).toBeNull();
    expect(parseView({ ...v1, phase: 'unknown' })).toBeNull();
    expect(parseView({ ...v1, handDelta: [0, 0, 0, 99] })).toBeNull();

    // Actions & settings
    expect(parseAction({ t: 'play', card: 'AS' })).toEqual({ t: 'play', card: 'AS' });
    expect(parseAction({ t: 'play', card: 'X1' })).toBeNull();
    expect(parseAction({ t: 'pass', cards: ['2C', '3C', '4C'] })).toEqual({ t: 'pass', cards: ['2C', '3C', '4C'] });
    expect(parseAction({ t: 'pass', cards: ['2C', '2C', '4C'] })).toBeNull();
    expect(parseAction({ t: 'next' })).toEqual({ t: 'next' });
    expect(parseAction({ t: 'bogus' })).toBeNull();

    expect(parseSettings({ target: 50, noPointsFirstTrick: false })).toEqual({
      target: 50,
      noPointsFirstTrick: false,
    });
    expect(parseSettings({ target: 999, noPointsFirstTrick: 'yes' })).toEqual(DEFAULT_SETTINGS);
  });

  it('registers hearts in the game registry with expected metadata', () => {
    const g = getGame('hearts');
    expect(g).toBeDefined();
    expect(g!.minPlayers).toBe(4);
    expect(g!.maxPlayers).toBe(4);
    expect(g!.hiddenInfo).toBe(true);
    expect(g!.order).toBe(50);
    expect(g!.settings.summary({ target: 50, noPointsFirstTrick: false })).toContain('50');
  });

  it('hard bot blocks an opponent moon attempt and shoots with a monster hand', () => {
    // Seat 1 is about to take the 12th heart and has the queen; the last heart is still out. Winning this trick stops the moon.
    const hands = [['AC', '3C'], ['AD'], ['5C'], ['KH']];
    const blockState = makePlayState(hands, {
      trickNum: 11,
      turn: 0,
      leader: 1,
      trick: [
        { seat: 1, card: 'KC' },
        { seat: 2, card: '2H' },
        { seat: 3, card: '4D' },
      ],
      played: makeDeck().filter((c) => !hands.flat().includes(c)),
      heartsBroken: true,
      heartsTaken: [0, 11, 0, 0],
      qsTakenBy: 1,
    });
    const blockMove = game.engine.bot(blockState, 0, 'hard', makeRng(1), 0);
    expect(blockMove).toEqual({ t: 'play', card: 'AC' });

    // Seat 0 has taken 15 pts already (only scorer) and holds high bosses -> hard bot leads boss to shoot moon
    const moonState = makePlayState(
      [
        ['AS', 'AH', 'KH'],
        ['2S', '3S', '4S'],
        ['5S', '6S', '7S'],
        ['2D', '3D', '4D'],
      ],
      {
        trickNum: 9,
        turn: 0,
        leader: 0,
        heartsBroken: true,
        heartsTaken: [2, 0, 0, 0],
        qsTakenBy: 0,
      },
    );
    const moonMove = game.engine.bot(moonState, 0, 'hard', makeRng(1), 0);
    // Any of the three highest cards left takes the trick.
    expect(['AS', 'AH', 'KH']).toContain((moonMove as { card: string }).card);
  });

  it.each(['easy', 'normal', 'hard'] as const)('4 %s bots complete a full game to 100', async (level) => {
    const clock = { now: 1000 };
    const r = new MatchRunner<HeartsState>(game, fourPlayers(level), { target: 100 }, { manual: true, now: () => clock.now });
    await runMatchToEnd(r, clock);
    expect(r.over).toBe(true);
    expect(Math.max(...r.state.scores)).toBeGreaterThanOrEqual(100);
    expect(r.summary().outcome!.winners.length).toBeGreaterThan(0);
    r.stop();
  });

  it('4 normal bots complete a full game to 50', async () => {
    const clock = { now: 1000 };
    const r = new MatchRunner<HeartsState>(game, fourPlayers('normal'), { target: 50 }, { manual: true, now: () => clock.now });
    await runMatchToEnd(r, clock);
    expect(r.over).toBe(true);
    expect(Math.max(...r.state.scores)).toBeGreaterThanOrEqual(50);
    r.stop();
  });
});
