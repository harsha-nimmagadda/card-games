import { describe, expect, it } from 'vitest';
import game from '../src/games/bluff';
import {
  acceptClaim,
  callBluff,
  claimText,
  init,
  passTurn,
  playCards,
  tick,
  type BluffSettings,
  type BluffState,
} from '../src/games/bluff/engine';
import { makeRng } from '../src/games/rng';
import type { BotLevel, PlayerInfo } from '../src/games/types';
import { MatchRunner } from '../src/shell/runner';

const players = (n: number, bot?: BotLevel): PlayerInfo[] =>
  Array.from({ length: n }, (_, i) => ({
    seat: i,
    name: `P${i}`,
    kind: bot ? 'bot' : 'human',
    botLevel: bot,
  }));

const fixed = (hands: string[][], settings: Partial<BluffSettings> = {}): BluffState => {
  const st = game.settings.parse(settings);
  const s = init(players(hands.length), st, 1, 1000);
  return {
    ...s,
    hands: hands.map((h) => h.slice()),
    turn: 0,
    pile: [],
    discarded: 0,
    declaredRank: null,
    lastPlay: null,
    reveal: null,
    passed: [],
    windowOpen: false,
    finished: [],
    ownPileCards: hands.map(() => []),
    publicKnown: hands.map(() => ({ cards: [], playedSince: 0 })),
    lastEvent: null,
    moves: 0,
    over: false,
  };
};

async function playMatch(r: MatchRunner, maxSteps = 8000): Promise<void> {
  for (let i = 0; i < maxSteps && !r.over; i++) {
    const s = r.state as BluffState;
    if (s.restUntil > 0) r.state = tick(s, s.restUntil)!;
    r.tick();
    await Promise.resolve();
  }
}

describe('bluff engine', () => {
  it('deals all cards as evenly as possible (1 deck for 3-4p, 2 decks for 5-6p in auto)', () => {
    const s3 = init(players(3), { decks: 'auto', challengeWindow: 6 }, 42, 0);
    expect(s3.decks).toBe(1);
    expect(s3.maxPlay).toBe(4);
    expect(s3.hands.map((h) => h.length).sort((a, b) => a - b)).toEqual([17, 17, 18]);

    const s4 = init(players(4), { decks: 'auto', challengeWindow: 6 }, 42, 0);
    expect(s4.decks).toBe(1);
    expect(s4.hands.map((h) => h.length)).toEqual([13, 13, 13, 13]);

    const s5 = init(players(5), { decks: 'auto', challengeWindow: 6 }, 42, 0);
    expect(s5.decks).toBe(2);
    expect(s5.maxPlay).toBe(8);
    expect(s5.hands.map((h) => h.length).sort((a, b) => a - b)).toEqual([20, 21, 21, 21, 21]);

    const s6 = init(players(6), { decks: 'auto', challengeWindow: 6 }, 42, 0);
    expect(s6.decks).toBe(2);
    expect(s6.hands.map((h) => h.length).sort((a, b) => a - b)).toEqual([17, 17, 17, 17, 18, 18]);
  });

  it('follows round flow: start with any rank, follow same rank, all-pass discards and last player starts', () => {
    let s = fixed([['KS', 'KH', '2C'], ['KD', '3S'], ['4H', '5D']]);
    // Cannot pass when starting a round
    expect(passTurn(s, 0)).toBeNull();

    // P0 starts round with 2 Kings
    s = playCards(s, 0, ['KS', 'KH'], 'K', 1000)!;
    expect(s.declaredRank).toBe('K');
    expect(s.pile).toEqual(['KS', 'KH']);
    expect(s.turn).toBe(1);
    expect(s.windowOpen).toBe(true);

    // P1 cannot play with wrong declared rank
    expect(playCards(s, 1, ['KD'], 'A', 1100)).toBeNull();
    // P1 plays 1 King (also closes P0's challenge window)
    s = playCards(s, 1, ['KD'], 'K', 1200)!;
    expect(s.pile).toEqual(['KS', 'KH', 'KD']);
    expect(s.turn).toBe(2);
    expect(s.passed).toEqual([]);

    // P2 passes, P0 passes -> all others passed after P1's play -> pile discarded, P1 starts
    s = passTurn(s, 2)!;
    expect(s.turn).toBe(0);
    expect(s.passed).toEqual([2]);
    s = passTurn(s, 0)!;
    expect(s.pile).toEqual([]);
    expect(s.discarded).toBe(3);
    expect(s.declaredRank).toBeNull();
    expect(s.lastPlay).toBeNull();
    expect(s.turn).toBe(1);
    expect(s.lastEvent?.t).toBe('discard');
  });

  it('resolves challenges right/wrong with pile going to the correct player and non-taker starting', () => {
    // Bluff caught: P0 claims 2 Aces but plays AS, 2C
    let s = fixed([['AS', '2C', '9D'], ['KH', 'QH'], ['JD', 'TD']]);
    s = playCards(s, 0, ['AS', '2C'], 'A', 1000)!;
    s = playCards(s, 1, ['KH'], 'A', 1200)!; // P1 bluffs 1 Ace
    // P2 calls bluff on P1!
    const caught = callBluff(s, 2)!;
    expect(caught.reveal).toMatchObject({ caller: 2, accused: 1, wasBluff: true, loser: 1, pileSize: 3, cards: ['KH'] });
    expect(caught.hands[1]!.sort()).toEqual(['2C', 'AS', 'KH', 'QH'].sort());
    expect(caught.pile).toEqual([]);
    expect(caught.declaredRank).toBeNull();
    expect(caught.turn).toBe(2); // caller did not take pile -> starts new round
    // Only the first call wins
    expect(callBluff(caught, 0)).toBeNull();

    // Truthful play challenged: P0 plays KS, KH as Kings, P2 calls bluff wrongly
    let t = fixed([['KS', 'KH', '9D'], ['3C', '4C'], ['JD', 'TD']]);
    t = playCards(t, 0, ['KS', 'KH'], 'K', 1000)!;
    const wrong = callBluff(t, 2)!;
    expect(wrong.reveal).toMatchObject({ caller: 2, accused: 0, wasBluff: false, loser: 2, pileSize: 2 });
    expect(wrong.hands[2]!.sort()).toEqual(['JD', 'KH', 'KS', 'TD'].sort());
    expect(wrong.turn).toBe(0); // accused did not take pile -> starts new round

    // Everybody looks at the cards first, then the next play clears them.
    expect(playCards(wrong, 0, ['9D'], '9', 1500)).toBeNull();
    expect(game.engine.summary(game.engine.view(wrong, 0)).toAct).toEqual([]);
    expect(tick(wrong, wrong.restUntil - 1)).toBeNull();
    const next = playCards(tick(wrong, wrong.restUntil)!, 0, ['9D'], '9', 1500)!;
    expect(next.reveal).toBeNull();
  });

  it('closes challenge window via tick or when next player acts', () => {
    let s = fixed([['KS', '2C'], ['KD', '3C'], ['4C', '5C']], { challengeWindow: 5 });
    s = playCards(s, 0, ['KS'], 'K', 2000)!;
    expect(s.windowOpen).toBe(true);
    expect(tick(s, 6999)).toBeNull(); // 4.999s < 5s
    const closed = tick(s, 7000)!;
    expect(closed.windowOpen).toBe(false);
    expect(callBluff(closed, 1)).toBeNull(); // too late!

    // Also closes when turn player passes
    const s2 = playCards(fixed([['KS', '2C'], ['KD', '3C'], ['4C', '5C']]), 0, ['KS'], 'K', 2000)!;
    const afterPass = passTurn(s2, 1)!;
    expect(afterPass.windowOpen).toBe(false);
    expect(callBluff(afterPass, 2)).toBeNull();
  });

  it('wins only after last play survives, and continues for places until 1 player left', () => {
    // P0 has 1 card left; bluffs it as Ace -> caught -> does NOT win!
    let s = fixed([['2C'], ['KH', 'QH'], ['JD', 'TD']]);
    s = playCards(s, 0, ['2C'], 'A', 1000)!;
    expect(s.hands[0]).toEqual([]);
    expect(s.finished).toEqual([]); // not finished yet!
    const caught = callBluff(s, 1)!;
    expect(caught.finished).toEqual([]);
    expect(caught.hands[0]).toEqual(['2C']); // took the pile back!

    // P0 plays 2C truthfully as 2, survives via tick -> P0 finishes 1st, P1 & P2 play for 2nd/3rd
    let g = fixed([['2C'], ['KH', 'QH'], ['JD', 'TD']], { challengeWindow: 6 });
    g = playCards(g, 0, ['2C'], '2', 1000)!;
    expect(g.finished).toEqual([]);
    g = tick(g, 7000)!;
    expect(g.finished).toEqual([0]);
    expect(g.over).toBe(false);
    expect(g.turn).toBe(1);

    // P1 plays KH + QH? No, P1 passes, P2 passes -> pile discarded, P1 starts next round
    g = passTurn(g, 1)!;
    g = passTurn(g, 2)!;
    expect(g.discarded).toBe(1);
    expect(g.turn).toBe(1);

    // P1 plays both KH and QH as Kings (last cards!)
    g = playCards(g, 1, ['KH', 'QH'], 'K', 8000)!;
    expect(g.over).toBe(false);
    // P2 passes -> P1's last play survives -> P1 finishes 2nd, P2 is last -> game over!
    g = passTurn(g, 2)!;
    expect(g.over).toBe(true);
    expect(g.finished).toEqual([0, 1, 2]);

    const sum = game.engine.summary(game.engine.view(g, null));
    expect(sum.outcome?.winners).toEqual([0]);
    expect(sum.outcome?.text).toBe('First out of cards. P2 is left holding 2 cards.');
  });

  it('enforces 1-deck (max 4) and 2-deck (max 8) limits and duplicate cards', () => {
    const s1 = fixed([['AS', 'AH', 'AD', 'AC', '2S'], ['3C'], ['4C']], { decks: 1 });
    expect(playCards(s1, 0, ['AS', 'AH', 'AD', 'AC', '2S'], 'A', 1000)).toBeNull();
    expect(playCards(s1, 0, ['AS', 'AH', 'AD', 'AC'], 'A', 1000)).not.toBeNull();

    const s2 = fixed(
      [
        ['AS', 'AS', 'AH', 'AH', 'AD', 'AD', 'AC', 'AC', '2S'],
        ['3C'],
        ['4C'],
        ['5C'],
        ['6C'],
      ],
      { decks: 'auto' },
    );
    expect(s2.decks).toBe(2);
    expect(s2.maxPlay).toBe(8);
    expect(playCards(s2, 0, ['AS', 'AS', 'AH', 'AH', 'AD', 'AD', 'AC', 'AC', '2S'], 'A', 1000)).toBeNull();
    // Duplicate cards not held in hand enough times are rejected
    expect(playCards(s2, 0, ['AS', 'AS', 'AS'], 'A', 1000)).toBeNull();
    // 8 cards succeeds in 2-deck mode
    const ok8 = playCards(s2, 0, ['AS', 'AS', 'AH', 'AH', 'AD', 'AD', 'AC', 'AC'], 'A', 1000)!;
    expect(ok8.pile.length).toBe(8);
    expect(ok8.hands[0]).toEqual(['2S']);
  });

  it('redacts face-down played cards and other hands; parseView round-trips and rejects junk', () => {
    let s = fixed([['AS', '2C', '3D'], ['KH', 'QS', '4C'], ['JD', 'TD', '5H']]);
    s = playCards(s, 0, ['AS', '2C'], 'A', 1000)!;

    for (let seat = 0; seat < 3; seat++) {
      const v = game.engine.view(s, seat);
      const json = JSON.stringify(v);
      // Face-down pile cards never appear in any view before a reveal
      expect(json).not.toContain('"AS"');
      expect(json).not.toContain('"2C"');
      for (let other = 0; other < 3; other++) {
        if (other === seat) continue;
        expect(typeof v.hands[other]).toBe('number');
        for (const c of s.hands[other]!) expect(json).not.toContain(`"${c}"`);
      }
      expect(game.engine.parseView(JSON.parse(json))).toEqual(v);
    }

    // After a reveal, revealed cards are shown to all until next play
    const rev = callBluff(s, 1)!;
    const rv = game.engine.view(rev, 2);
    expect(rv.reveal?.cards).toEqual(['AS', '2C']);
    expect(game.engine.parseView(JSON.parse(JSON.stringify(rv)))).toEqual(rv);

    const full = game.engine.view(s, null);
    expect(game.engine.parseView(JSON.parse(JSON.stringify(full)))).toEqual(full);

    // Reject invalid views
    const v1 = game.engine.view(s, 1);
    expect(game.engine.parseView(null)).toBeNull();
    expect(game.engine.parseView({ ...v1, hands: [['ZZ'], 3, 3] })).toBeNull();
    expect(game.engine.parseView({ ...v1, turn: 9 })).toBeNull();
    expect(game.engine.parseView({ ...v1, pile: -1 })).toBeNull();
    expect(game.engine.parseView({ ...v1, maxPlay: 6 })).toBeNull();
    expect(game.engine.parseView({ ...v1, finished: [0, 0] })).toBeNull();
    expect(game.engine.parseView({ ...v1, declaredRank: 'Z' })).toBeNull();
    expect(game.engine.parseAction({ t: 'play', cards: ['X1'], rank: 'A' })).toBeNull();
    expect(game.engine.parseAction({ t: 'call' })).toEqual({ t: 'call' });
  });

  it('rejects illegal moves and tracks challenge window seq & hard bot impossible-claim detection', () => {
    let s = fixed([['AS', 'AH', '2C'], ['AD', '3C', '4C'], ['KC', '5D', '6D']]);
    // Out of turn
    expect(playCards(s, 1, ['AD'], 'A', 1000)).toBeNull();
    // Cards not in hand
    expect(playCards(s, 0, ['KS'], 'K', 1000)).toBeNull();
    // Call when no window open
    expect(callBluff(s, 1)).toBeNull();

    // P0 plays 2 Aces truthfully -> seq = 1
    s = playCards(s, 0, ['AS', 'AH'], 'A', 1000)!;
    expect(s.windowSeq).toBe(1);
    // Cannot call bluff on your own play
    expect(callBluff(s, 0)).toBeNull();

    // P1 plays AD truthfully -> seq = 2
    s = playCards(s, 1, ['AD'], 'A', 1200)!;
    expect(s.windowSeq).toBe(2);

    // P2 claims 2 Aces (impossible! P0 put 2 Aces in pile and P1 put 1 Ace in pile -> only 1 Ace left in 1 deck!)
    // Actually P0 knows P0 put AS, AH in pile; P1 knows P1 put AD in pile.
    // Test P2 claiming 3 Aces while P0 holds AS, AH (2 Aces in hand):
    let s2 = fixed([['AS', 'AH', '2C'], ['3C', '4C', '5C'], ['AD', 'KD', 'QD']]);
    s2 = playCards(s2, 0, ['2C'], 'A', 1000)!; // P0 still holds AS, AH
    s2 = playCards(s2, 1, ['3C'], 'A', 1100)!;
    s2 = playCards(s2, 2, ['AD', 'KD', 'QD'], 'A', 1200)!; // P2 claims 3 Aces, but P0 holds 2 Aces!
    const hardDecision = game.engine.bot(s2, 0, 'hard', { next: () => 0.99, int: () => 0 }, 9000);
    expect(hardDecision).toEqual({ t: 'call' });

    // Settings validation
    expect(game.settings.parse(null)).toEqual({ decks: 'auto', challengeWindow: 6 });
    expect(game.settings.parse({ decks: 2, challengeWindow: 8 })).toEqual({ decks: 2, challengeWindow: 8 });
    expect(game.settings.parse({ decks: 99, challengeWindow: 1 })).toEqual({ decks: 'auto', challengeWindow: 5 });
  });

  it.each([3, 4, 6])('bots finish a %i-player game cleanly', async (n) => {
    const r = new MatchRunner(game, players(n, 'normal'), {}, { manual: true });
    await playMatch(r);
    expect(r.over).toBe(true);
    const st = r.state as BluffState;
    expect(st.finished.length).toBe(n);
    expect(new Set(st.finished).size).toBe(n);
    const totalCards = st.hands.reduce((a, h) => a + h.length, 0) + st.pile.length + st.discarded;
    expect(totalCards).toBe(52 * st.decks);
    expect(r.summary().outcome!.winners).toEqual([st.finished[0]]);
    r.stop();
  });

  it('letting a claim pass: the window closes once everybody has', () => {
    let s = playCards(fixed([['KS'], ['KD', '3C'], ['4C', '5C']]), 0, ['KS'], 'K', 1000)!;
    expect(acceptClaim(s, 0)).toBeNull();
    s = acceptClaim(s, 2)!;
    expect(s.windowOpen).toBe(true);
    expect(game.engine.summary(game.engine.view(s, 2)).toAct).toEqual([1]);
    expect(acceptClaim(s, 2)).toBeNull();
    // Changing one's mind in time is fine.
    expect(callBluff(s, 2)?.reveal?.caller).toBe(2);
    s = acceptClaim(s, 1)!;
    expect(s.windowOpen).toBe(false);
    expect(s.finished).toEqual([0]);
    expect(game.engine.parseAction({ t: 'accept' })).toEqual({ t: 'accept' });
  });

  it('keeps a public case log, and tells about unseen lies only at the end', () => {
    let s = playCards(fixed([['2C', '9D'], ['KH', 'QH'], ['JD']]), 0, ['2C'], 'A', 1000)!;
    expect(game.engine.view(s, 1).stats).toBeNull();
    expect(game.engine.view(s, 1).log).toEqual([{ seat: 0, count: 1, rank: 'A', caller: null, wasBluff: null }]);
    s = callBluff(s, 1, 2000)!;
    expect(s.log).toEqual([{ seat: 0, count: 1, rank: 'A', caller: 1, wasBluff: true }]);
    const v = game.engine.view({ ...s, over: true, finished: [2, 1, 0] }, null);
    expect(v.stats).toEqual({ plays: [1, 0, 0], lies: [1, 0, 0], caught: [1, 0, 0], calls: [0, 1, 0], right: [0, 1, 0] });
    expect(game.engine.parseView(JSON.parse(JSON.stringify(v)))).toEqual(v);
    expect(game.engine.parseView({ ...v, stats: { plays: [1] } })).toBeNull();
    expect(game.engine.parseView({ ...v, log: [{ seat: 7 }] })).toBeNull();
  });

  it('ends when the last person is out of cards; fewest cards takes the better place', () => {
    const s = playCards({ ...fixed([['2C'], ['KH', 'QH'], ['JD']]), hasHuman: [true, false, false] }, 0, ['2C'], '2', 1000)!;
    const end = game.engine.tick!(s, s.windowUntil) as BluffState;
    expect(end.over).toBe(true);
    expect(end.finished).toEqual([0, 2, 1]);
  });

  it('a bot makes up its mind about a claim once', () => {
    const s = playCards({ ...fixed([['2C', '3C'], ['KH', 'QH'], ['JD', '4D']]), hasHuman: [true, false, true] }, 0, ['2C'], 'A', 1000)!;
    for (let seq = 0; seq < 40; seq++) {
      const at = (now: number) => game.engine.bot({ ...s, windowSeq: seq, hasHuman: [true, false, false] }, 2, 'easy', makeRng(now), now);
      const late = Array.from({ length: 30 }, (_, i) => at(3000 + i)?.t ?? null);
      expect(new Set(late).size).toBe(1);
    }
  });

  it('speaks of "6s", not "6es"', () => {
    expect([claimText({ count: 1, rank: '6' }), claimText({ count: 2, rank: '6' }), claimText({ count: 3, rank: 'T' }), claimText({ count: 2, rank: 'A' })]).toEqual(['one 6', 'two 6s', 'three 10s', 'two Aces']);
  });
});
