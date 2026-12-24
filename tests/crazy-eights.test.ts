import { describe, expect, it } from 'vitest';
import game from '../src/games/crazy-eights';
import {
  cardPoints,
  handPoints,
  isCard,
  makeDeck,
  parseCard,
  parseCards,
  type CECard,
} from '../src/games/crazy-eights/cards';
import {
  CATCH_BOT_MS,
  CATCH_WAIT_MS,
  DRAW_REST_MS,
  ROUND_OVER_MS,
  apply,
  endReason,
  init,
  parseAction,
  parseView,
  summary,
  tick,
  view,
  type CESettings,
  type CEState,
} from '../src/games/crazy-eights/engine';
import type { BotLevel, PlayerInfo } from '../src/games/types';
import { MatchRunner } from '../src/shell/runner';

const players = (n: number, bot?: BotLevel): PlayerInfo[] =>
  Array.from({ length: n }, (_, i) => ({
    seat: i,
    name: `P${i}`,
    kind: bot ? 'bot' : 'human',
    botLevel: bot,
  }));

const DEF: CESettings = { scoring: 'single', strictWild4: true, stacking: false };

const zeros = (n: number) => Array.from({ length: n }, () => 0);

function fixed(
  hands: CECard[][],
  discard: CECard[],
  drawPile: CECard[],
  overrides: Partial<CEState> = {},
): CEState {
  const n = hands.length;
  const top = discard[discard.length - 1]!;
  const col = top === 'W' || top === 'W4' ? 'R' : (top[0] as 'R' | 'Y' | 'G' | 'B');
  return {
    names: hands.map((_, i) => `P${i}`),
    people: hands.map(() => true),
    hands,
    drawPile,
    discard,
    currentColor: col,
    dir: 1,
    turn: 0,
    drawnCard: null,
    drawnAt: 0,
    pendingDraw: 0,
    pendingKind: null,
    pendingBy: 0,
    catchable: null,
    catchAt: 0,
    lacks: Array.from({ length: n }, () => []),
    scores: Array.from({ length: n }, () => 0),
    round: 1,
    roundWinner: null,
    roundPoints: 0,
    roundOverAt: 0,
    phase: 'play',
    stalledPasses: 0,
    last: null,
    moves: 0,
    settings: DEF,
    stats: { made: zeros(n), streak: zeros(n), catches: zeros(n), caught: zeros(n), eights: zeros(n), roundsWon: zeros(n), history: [] },
    runs: zeros(n),
    rng: 12345,
    ...overrides,
  };
}

async function playBots(r: MatchRunner, maxSteps = 10000): Promise<void> {
  for (let i = 0; i < maxSteps && !r.over; i++) {
    await Promise.resolve();
  }
}

describe('crazy eights deck & cards', () => {
  it('builds a 100-card deck in which every eight is wild', () => {
    const deck = makeDeck();
    expect(deck).toHaveLength(100);
    expect(deck.filter((c) => c === 'W')).toHaveLength(4);
    expect(deck.filter((c) => c === 'W4')).toHaveLength(4);
    for (const col of ['R', 'Y', 'G', 'B']) {
      expect(deck.filter((c) => c === `${col}0`)).toHaveLength(1);
      for (const v of ['1', '2', '3', '4', '5', '6', '7', '9', 'S', 'R', 'D']) {
        expect(deck.filter((c) => c === `${col}${v}`)).toHaveLength(2);
      }
    }
  });

  it('parses and validates cards cleanly', () => {
    expect(isCard('R7')).toBe(true);
    expect(isCard('YS')).toBe(true);
    expect(isCard('GR')).toBe(true);
    expect(isCard('BD')).toBe(true);
    expect(isCard('W')).toBe(true);
    expect(isCard('W4')).toBe(true);
    expect(isCard('R8')).toBe(false);
    expect(isCard('X1')).toBe(false);
    expect(isCard('R10')).toBe(false);
    expect(isCard('')).toBe(false);
    expect(parseCard('BD')).toEqual({ color: 'B', value: 'D', kind: 'draw2', points: 20 });
    expect(parseCard('W4')).toEqual({ color: null, value: 'W4', kind: 'wild4', points: 50 });
    expect(parseCard('G9')).toEqual({ color: 'G', value: '9', kind: 'number', points: 9 });
    expect(parseCards(['R0', 'W', 'W4'])).toEqual(['R0', 'W', 'W4']);
    expect(parseCards(['R0', 'BAD'])).toBeNull();
  });
});

describe('crazy eights engine rules', () => {
  it('deals 7 cards each, accounts for all 100 cards, and never starts with W4 on top', () => {
    for (const n of [2, 3, 6]) {
      for (let seed = 1; seed <= 25; seed++) {
        const s = init(players(n), DEF, seed, 0);
        expect(s.discard[0]).not.toBe('W4');
        const total =
          s.hands.reduce((a, h) => a + h.length, 0) + s.drawPile.length + s.discard.length;
        expect(total).toBe(100);
      }
    }
  });

  it('matches by colour, number/symbol, or Wild and rejects illegal plays', () => {
    const s = fixed([['R5', 'B5', 'GS', 'Y9', 'W'], ['R1', 'Y2']], ['R7'], ['G1']);
    expect(apply(s, 1, { t: 'play', card: 'R1' }, 10)).toBeNull(); // out of turn
    expect(apply(s, 0, { t: 'play', card: 'Y9' }, 10)).toBeNull(); // no match
    expect(apply(s, 0, { t: 'play', card: 'GS' }, 10)).toBeNull(); // no match
    expect(apply(s, 0, { t: 'play', card: 'W' }, 10)).toBeNull(); // wild without colour
    expect(apply(s, 0, { t: 'play', card: 'R9' }, 10)).toBeNull(); // not in hand

    const byColor = apply(s, 0, { t: 'play', card: 'R5' }, 10)!;
    expect(byColor.currentColor).toBe('R');
    expect(byColor.turn).toBe(1);

    const sNum = fixed([['B7', 'G1'], ['R1']], ['R7'], ['Y1']);
    const byNum = apply(sNum, 0, { t: 'play', card: 'B7' }, 10)!;
    expect(byNum.currentColor).toBe('B');
    expect(byNum.turn).toBe(1);

    const byWild = apply(s, 0, { t: 'play', card: 'W', color: 'G' }, 10)!;
    expect(byWild.currentColor).toBe('G');
    expect(byWild.discard[byWild.discard.length - 1]).toBe('W');
    expect(byWild.turn).toBe(1);
  });

  it('handles Skip, 3+ Reverse, 2-player Reverse, Draw Two, and Wild +4', () => {
    // Skip in 3p
    const sSkip = fixed([['RS', 'R1'], ['R2'], ['R3']], ['R4'], ['G1']);
    const afterSkip = apply(sSkip, 0, { t: 'play', card: 'RS' }, 10)!;
    expect(afterSkip.turn).toBe(2);

    // Reverse in 3p
    const sRev3 = fixed([['RR', 'R1'], ['R2'], ['R3']], ['R4'], ['G1']);
    const afterRev3 = apply(sRev3, 0, { t: 'play', card: 'RR' }, 10)!;
    expect(afterRev3.dir).toBe(-1);
    expect(afterRev3.turn).toBe(2);

    // Reverse in 2p acts as Skip (same player goes again)
    const sRev2 = fixed([['RR', 'R1'], ['R2', 'R3']], ['R4'], ['G1']);
    const afterRev2 = apply(sRev2, 0, { t: 'play', card: 'RR' }, 10)!;
    expect(afterRev2.turn).toBe(0);

    // Draw Two (stacking off)
    const sD2 = fixed([['RD', 'R1'], ['R2'], ['R3']], ['R4'], ['G1', 'G2', 'G3']);
    const afterD2 = apply(sD2, 0, { t: 'play', card: 'RD' }, 10)!;
    expect(afterD2.hands[1]).toHaveLength(3);
    expect(afterD2.turn).toBe(2);

    // Wild +4 (stacking off)
    const sW4 = fixed([['W4', 'B1'], ['R2'], ['R3']], ['R4'], ['G1', 'G2', 'G3', 'G4']);
    const afterW4 = apply(sW4, 0, { t: 'play', card: 'W4', color: 'Y' }, 10)!;
    expect(afterW4.currentColor).toBe('Y');
    expect(afterW4.hands[1]).toHaveLength(5);
    expect(afterW4.turn).toBe(2);
  });

  it('enforces Strict +4 when enabled and allows bluffing when disabled', () => {
    const handWithRed: CECard[] = ['R2', 'W4', 'B5'];
    const sStrict = fixed([handWithRed, ['G1']], ['R7'], ['Y1'], {
      settings: { ...DEF, strictWild4: true },
    });
    expect(apply(sStrict, 0, { t: 'play', card: 'W4', color: 'B' }, 10)).toBeNull();

    // Legal when holding no card of currentColor (even if holding other colours and Wilds)
    const handNoRed: CECard[] = ['B2', 'W', 'W4'];
    const sClean = fixed([handNoRed, ['G1']], ['R7'], ['Y1', 'Y2', 'Y3', 'Y4'], {
      settings: { ...DEF, strictWild4: true },
    });
    expect(apply(sClean, 0, { t: 'play', card: 'W4', color: 'G' }, 10)).not.toBeNull();

    // Legal with strictWild4 off even when holding currentColor
    const sLax = fixed([handWithRed, ['G1']], ['R7'], ['Y1', 'Y2', 'Y3', 'Y4'], {
      settings: { ...DEF, strictWild4: false },
    });
    expect(apply(sLax, 0, { t: 'play', card: 'W4', color: 'B' }, 10)).not.toBeNull();
  });

  it('supports stacking +2 on +2 and +4 on +4 when enabled', () => {
    const stackSettings: CESettings = { scoring: 'single', strictWild4: true, stacking: true };
    const s = fixed(
      [['RD', 'R1'], ['BD', 'B1', 'W4'], ['GD', 'G1'], ['Y1', 'Y2']],
      ['R5'],
      ['R0', 'Y0', 'G0', 'B0', 'R9', 'Y9'],
      { settings: stackSettings },
    );

    const s1 = apply(s, 0, { t: 'play', card: 'RD' }, 10)!;
    expect(s1.pendingDraw).toBe(2);
    expect(s1.pendingKind).toBe('draw2');
    expect(s1.turn).toBe(1);
    // P1 cannot play non-D or W4 against +2
    expect(apply(s1, 1, { t: 'play', card: 'B1' }, 11)).toBeNull();
    expect(apply(s1, 1, { t: 'play', card: 'W4', color: 'B' }, 11)).toBeNull();

    const s2 = apply(s1, 1, { t: 'play', card: 'BD' }, 12)!;
    expect(s2.pendingDraw).toBe(4);
    expect(s2.currentColor).toBe('B');
    expect(s2.turn).toBe(2);

    // P2 chooses to take the 4-card penalty
    const s3 = apply(s2, 2, { t: 'draw' }, 13)!;
    expect(s3.hands[2]).toHaveLength(6);
    expect(s3.pendingDraw).toBe(0);
    expect(s3.pendingKind).toBeNull();
    expect(s3.turn).toBe(3);

    // +4 stacked onto +4
    const sW4 = fixed(
      [['W4', 'B1'], ['W4', 'R2'], ['G1']],
      ['R5'],
      ['R0', 'Y0', 'G0', 'B0', 'R9', 'Y9', 'G9', 'B9'],
      { settings: stackSettings },
    );
    const w1 = apply(sW4, 0, { t: 'play', card: 'W4', color: 'R' }, 10)!;
    expect(w1.pendingDraw).toBe(4);
    expect(w1.pendingKind).toBe('wild4');
    // P1 can stack W4 even while holding R2 when answering W4
    const w2 = apply(w1, 1, { t: 'play', card: 'W4', color: 'G' }, 11)!;
    expect(w2.pendingDraw).toBe(8);
    expect(w2.turn).toBe(2);
    const w3 = apply(w2, 2, { t: 'draw' }, 12)!;
    expect(w3.hands[2]).toHaveLength(9);
  });

  it('supports draw-then-play or pass, and passes by itself if the drawn card is unplayable', () => {
    // Draw unplayable card -> turn passes immediately
    const sUnplay = fixed([['B1', 'B2'], ['G1']], ['R5'], ['Y9']);
    const afterUnplay = apply(sUnplay, 0, { t: 'draw' }, 10)!;
    expect(afterUnplay.hands[0]).toHaveLength(3);
    // The turn rests here for a moment, so that nobody can tell from it what was drawn.
    expect(afterUnplay.turn).toBe(0);
    expect(apply(afterUnplay, 0, { t: 'play', card: 'Y9' }, 11)).toBeNull();
    expect(apply(afterUnplay, 0, { t: 'draw' }, 11)).toBeNull();
    expect(tick(afterUnplay, 10 + DRAW_REST_MS - 1)).toBeNull();
    expect(tick(afterUnplay, 10 + DRAW_REST_MS)!.turn).toBe(1);
    expect(apply(afterUnplay, 0, { t: 'pass' }, 11)!.turn).toBe(1);

    // Draw playable card -> can play it OR pass, cannot play another card from hand
    const sPlay = fixed([['B1', 'B2'], ['G1']], ['R5'], ['R6']);
    const afterDraw = apply(sPlay, 0, { t: 'draw' }, 10)!;
    expect(afterDraw.turn).toBe(0);
    expect(afterDraw.drawnCard).toBe('R6');
    // A card that can be played waits for its owner to decide.
    expect(tick(afterDraw, 1e9)).toBeNull();
    // Cannot play B1 after drawing R8
    expect(apply(afterDraw, 0, { t: 'play', card: 'B1' }, 11)).toBeNull();
    // Can pass
    const passed = apply(afterDraw, 0, { t: 'pass' }, 11)!;
    expect(passed.turn).toBe(1);
    expect(passed.drawnCard).toBeNull();
    // Or can play drawn card immediately
    const played = apply(afterDraw, 0, { t: 'play', card: 'R6' }, 11)!;
    expect(played.discard[played.discard.length - 1]).toBe('R6');
    expect(played.turn).toBe(1);
  });

  it('handles Last card! call and Catch! penalty + expiration', () => {
    const s = fixed([['R1', 'R2'], ['R3', 'R4', 'B4'], ['R5', 'R6']], ['R9'], ['G1', 'G2', 'G3']);

    // Playing 2nd-to-last card WITH call: true -> not catchable
    const called = apply(s, 0, { t: 'play', card: 'R1', call: true }, 10)!;
    expect(called.catchable).toBeNull();
    expect(apply(called, 1, { t: 'catch', target: 0 }, 11)).toBeNull();

    // Playing 2nd-to-last card WITHOUT call -> catchable by other seats
    const forgot = apply(s, 0, { t: 'play', card: 'R1' }, 10)!;
    expect(forgot.catchable).toBe(0);
    expect(apply(forgot, 0, { t: 'catch', target: 0 }, 11)).toBeNull(); // cannot catch self

    const caught = apply(forgot, 2, { t: 'catch', target: 0 }, 11)!;
    expect(caught.hands[0]).toHaveLength(3);
    expect(caught.catchable).toBeNull();
    expect(caught.turn).toBe(1); // turn unchanged

    // Catch opportunity expires after next player plays or draws
    const movedOn = apply(forgot, 1, { t: 'play', card: 'R3' }, 11)!;
    expect(movedOn.catchable).toBeNull();
    expect(apply(movedOn, 2, { t: 'catch', target: 0 }, 12)).toBeNull();
  });

  it('reshuffles the discard pile (keeping top card) when the draw pile runs out', () => {
    const sW4 = fixed([['W4', 'B1'], ['G1']], ['R1', 'R2', 'R3', 'R4', 'R5'], ['Y1']);
    const after = apply(sW4, 0, { t: 'play', card: 'W4', color: 'G' }, 10)!;
    expect(after.hands[1]).toHaveLength(5); // drew 1 from drawPile + 3 from reshuffled discard
    expect(after.discard).toEqual(['W4']); // old top R5 and below were reshuffled into drawPile, only W4 remains
    expect(after.drawPile).toHaveLength(2);
    const totalCards =
      after.hands.reduce((a, h) => a + h.length, 0) + after.drawPile.length + after.discard.length;
    expect(totalCards).toBe(9);
  });

  it('scores hands correctly in single round and First to 500 with roundOver phase', () => {
    // Scoring values check
    expect(handPoints(['R0', 'B9', 'GS', 'YR', 'BD', 'W', 'W4'])).toBe(0 + 9 + 20 + 20 + 20 + 50 + 50);
    expect(cardPoints('Y5')).toBe(5);

    // Single round ends immediately
    const sSingle = fixed([['R1'], ['G5', 'BS', 'W']], ['R2'], ['Y1'], {
      settings: { ...DEF, scoring: 'single' },
    });
    const winSingle = apply(sSingle, 0, { t: 'play', card: 'R1' }, 100)!;
    expect(winSingle.phase).toBe('over');
    expect(winSingle.roundPoints).toBe(5 + 20 + 50);
    expect(winSingle.scores[0]).toBe(75);
    expect(summary(view(winSingle, null)).outcome!.winners).toEqual([0]);

    // First to 500 goes to roundOver when < 500, advances on next or tick, and finishes at >= 500
    const s500 = fixed([['R1'], ['G5', 'W']], ['R2'], ['Y1'], {
      settings: { ...DEF, scoring: '500' },
      scores: [450, 100],
    });
    // First test winning < 500
    const sUnder = fixed([['R1'], ['G5']], ['R2'], ['Y1'], {
      settings: { ...DEF, scoring: '500' },
      scores: [450, 100],
    });
    const round1 = apply(sUnder, 0, { t: 'play', card: 'R1' }, 1000)!;
    expect(round1.phase).toBe('roundOver');
    expect(round1.scores[0]).toBe(455);
    expect(summary(view(round1, 0)).outcome).toBeNull();
    // Views reveal all hands during roundOver
    expect(Array.isArray(view(round1, 0).hands[1])).toBe(true);

    // Tick too early does nothing
    expect(tick(round1, 1000 + ROUND_OVER_MS - 1)).toBeNull();
    // Tick in time starts round 2
    const r2Tick = tick(round1, 1000 + ROUND_OVER_MS)!;
    expect(r2Tick.phase).toBe('play');
    expect(r2Tick.round).toBe(2);
    expect(r2Tick.scores).toEqual([455, 100]);

    // Or { t: 'next' } starts round 2 immediately
    const r2Next = apply(round1, 1, { t: 'next' }, 1500)!;
    expect(r2Next.phase).toBe('play');
    expect(r2Next.round).toBe(2);

    // Crossing 500 finishes match
    const matchOver = apply(s500, 0, { t: 'play', card: 'R1' }, 2000)!;
    expect(matchOver.scores[0]).toBe(505);
    expect(matchOver.phase).toBe('over');
    expect(summary(view(matchOver, null)).outcome!.winners).toEqual([0]);
  });

  it('redacts hidden hands and drawnCard, and parseView/parseAction validate inputs', () => {
    const s = fixed([['R5', 'B6'], ['G3', 'Y4'], ['W', 'W4']], ['R1'], ['B2', 'G9']);
    const afterDraw = apply(s, 0, { t: 'draw' }, 10); // wait: G9 is unplayable on R1; let's put R9 at top of drawPile
    expect(afterDraw).not.toBeNull();

    const sPlayDraw = fixed([['B6', 'G4'], ['G3', 'Y4'], ['W', 'W4']], ['R1'], ['R9']);
    const drawn = apply(sPlayDraw, 0, { t: 'draw' }, 10)!;
    expect(drawn.drawnCard).toBe('R9');

    const v1 = view(drawn, 1);
    expect(typeof v1.hands[0]).toBe('number');
    expect(Array.isArray(v1.hands[1])).toBe(true);
    expect(typeof v1.hands[2]).toBe('number');
    expect(v1.drawnCard).toBeNull();
    expect(v1.drew).toBe(true);
    const json1 = JSON.stringify(v1);
    expect(json1).not.toContain('"R9"');
    expect(json1).not.toContain('"B6"');
    expect(json1).not.toContain('"W4"');

    const v0 = view(drawn, 0);
    expect(v0.drawnCard).toBe('R9');

    // Nobody else can tell whether the drawn card could be played: the views differ in nothing.
    const dud = apply(fixed([['B6', 'G4'], ['G3', 'Y4'], ['W', 'W4']], ['R1'], ['Y9']), 0, { t: 'draw' }, 10)!;
    expect(view(dud, 0).drawnCard).toBe('Y9');
    for (const seat of [1, 2]) {
      expect(view(dud, seat)).toEqual(view(drawn, seat));
      expect(summary(view(dud, seat))).toEqual(summary(view(drawn, seat)));
      expect(view(apply(dud, 0, { t: 'pass' }, 20)!, seat)).toEqual(view(apply(drawn, 0, { t: 'pass' }, 20)!, seat));
    }
    expect(parseView({ ...v1, last: { t: 'draw', seat: 0, count: 1, playable: true } })).toBeNull();

    // parseView round-trip
    expect(parseView(JSON.parse(JSON.stringify(v1)))).toEqual(v1);
    const vFull = view(drawn, null);
    expect(parseView(JSON.parse(JSON.stringify(vFull)))).toEqual(vFull);

    // parseView rejections
    expect(parseView(null)).toBeNull();
    expect(parseView({ ...v1, hands: [['BAD'], 2, 2] })).toBeNull();
    expect(parseView({ ...v1, turn: 9 })).toBeNull();
    expect(parseView({ ...v1, currentColor: 'Z' })).toBeNull();
    expect(parseView({ ...v1, dir: 2 })).toBeNull();
    expect(parseView({ ...v1, scores: [1] })).toBeNull();

    // parseAction rejections
    expect(parseAction({ t: 'play', card: 'BAD' })).toBeNull();
    expect(parseAction({ t: 'play', card: 'W', color: 'Z' })).toBeNull();
    expect(parseAction({ t: 'catch', target: 9 })).toBeNull();
    expect(parseAction({ t: 'play', card: 'W', color: 'B', call: true })).toEqual({
      t: 'play',
      card: 'W',
      color: 'B',
      call: true,
    });
  });
});

describe('crazy eights bots', () => {
  it.each([2, 3, 6])('bots finish a %i-player single-round game', async (n) => {
    const r = new MatchRunner(game, players(n, 'normal'), { scoring: 'single' }, { manual: true });
    await playBots(r);
    expect(r.over).toBe(true);
    expect(r.summary().outcome!.winners.length).toBe(1);
    r.stop();
  });

  it.each([2, 3, 6])('bots finish a %i-player First-to-500 game (with stacking)', async (n) => {
    const r = new MatchRunner(
      game,
      players(n, 'normal').map((p, i) => (i === 0 ? { ...p, botLevel: 'hard' as const } : p)),
      { scoring: '500', stacking: true },
      { manual: true },
    );
    await playBots(r, 25000);
    expect(r.over).toBe(true);
    const st = r.state as CEState;
    expect(Math.max(...st.scores)).toBeGreaterThanOrEqual(500);
    r.stop();
  }, 30_000);

  it('give people time to notice a missing call, then catch', () => {
    const rng = { next: () => 0, int: () => 0 };
    const s = apply(fixed([['R1', 'R2'], ['R3', 'R4'], ['R5', 'R6']], ['R9'], ['G1', 'G2', 'G3']), 0, { t: 'play', card: 'R1' }, 1000)!;
    expect(game.engine.bot(s, 1, 'hard', rng, 1000 + CATCH_BOT_MS - 1)).toBeNull();
    expect(game.engine.bot(s, 1, 'hard', rng, 1000 + CATCH_BOT_MS)).toEqual({ t: 'catch', target: 0 });
    // One that did not notice never does, however often it is asked, and plays on in the end.
    const blind = Array.from({ length: 60 }, (_, k) => ({ ...s, moves: k })).find((x) => game.engine.bot(x, 1, 'easy', rng, 1000 + CATCH_BOT_MS) === null)!;
    for (let t = CATCH_BOT_MS; t < CATCH_WAIT_MS; t += 100) expect(game.engine.bot(blind, 1, 'easy', rng, 1000 + t)).toBeNull();
    expect(game.engine.bot(blind, 1, 'easy', rng, 1000 + CATCH_WAIT_MS)).toMatchObject({ t: 'play' });
  });
});

describe('crazy eights: what everybody may know, statistics and the end', () => {
  it('remembers what a player was seen to lack, from public facts only', () => {
    const s = fixed([['B1', 'B2'], ['G1', 'G2']], ['R5'], ['Y9', 'B3']);
    const d = apply(s, 0, { t: 'draw' }, 10)!;
    expect(d.lacks[0]).toEqual([{ color: 'R', value: '5', eights: true, fresh: 1 }]);
    const p = apply(d, 0, { t: 'pass' }, 11)!;
    expect(p.lacks[0]).toEqual([{ color: 'R', value: '5', eights: true, fresh: 0 }]);
    // Playing a card that contradicts it ends the assumption.
    const back = { ...p, turn: 0, hands: [['R7', 'B1', 'B2'], ['G1']] };
    expect(apply(back, 0, { t: 'play', card: 'R7' }, 12)!.lacks[0]).toEqual([]);
  });

  it('counts cards made to draw, streaks and catches, and shows them only at the end', () => {
    const s = fixed([['RD', 'R1', 'R2'], ['G5', 'G6'], ['Y1', 'Y2']], ['R7'], ['G1', 'G2', 'G3', 'G4']);
    const a = apply(s, 0, { t: 'play', card: 'RD' }, 10)!;
    expect(a.stats.made).toEqual([2, 0, 0]);
    expect(view(a, 0).stats).toBeUndefined();
    const b = apply({ ...a, turn: 0 }, 0, { t: 'play', card: 'R1' }, 11)!;
    const c = apply(b, 2, { t: 'catch', target: 0 }, 12)!;
    expect(c.stats.catches).toEqual([0, 0, 1]);
    expect(c.stats.caught).toEqual([1, 0, 0]);
    expect(c.stats.streak[0]).toBe(2);
    const end = apply({ ...b, turn: 0 }, 0, { t: 'play', card: 'R2' }, 13)!;
    const v = view(end, 1);
    expect(v.stats!.streak[0]).toBe(3);
    expect(v.stats!.roundsWon).toEqual([1, 0, 0]);
    expect(parseView(JSON.parse(JSON.stringify(v)))).toEqual(v);
    expect(parseView({ ...v, stats: { ...v.stats, made: [1] } })).toBeNull();
  });

  it('credits a stacked penalty to whoever sent it on', () => {
    const s = fixed([['RD', 'R1'], ['BD', 'B1'], ['G1', 'G2']], ['R5'], ['R0', 'Y0', 'G0', 'B0', 'R9'], { settings: { ...DEF, stacking: true } });
    const x = apply(apply(apply(s, 0, { t: 'play', card: 'RD', call: true }, 1)!, 1, { t: 'play', card: 'BD', call: true }, 2)!, 2, { t: 'draw' }, 3)!;
    expect(x.stats.made).toEqual([0, 4, 0]);
  });

  it('says who won and why', () => {
    const names = ['Player', 'Player 2'];
    const s = fixed([['G5', 'B4'], ['R1']], ['R2'], ['Y1'], { names, turn: 1 });
    const over = summary(view(apply(s, 1, { t: 'play', card: 'R1' }, 1)!, 0));
    expect(over.outcome!.winners).toEqual([1]);
    expect(over.outcome!.text).toBe('Player 2 got rid of every card first. The others were left with 9 points.');
    // Nothing left to draw: the smallest hand wins, and the reason says so.
    let st = fixed([['G5'], ['B1']], ['R2'], [], { names });
    st = apply(st, 0, { t: 'draw' }, 1)!;
    st = apply(st, 1, { t: 'draw' }, 2)!;
    expect(st.phase).toBe('over');
    expect(endReason(view(st, 0))).toMatch(/^Nobody could play and no cards were left to draw, so the smallest hand wins: Player 2\./);
  });
});
