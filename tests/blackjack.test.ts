import { describe, expect, it } from 'vitest';
import game from '../src/games/blackjack';
import {
  allowedPlayActions,
  apply,
  DEALER_TICK_MS,
  dealerShouldHit,
  handTotal,
  init,
  parseAction,
  parseSettings,
  parseView,
  ROUND_OVER_MS,
  summary,
  tick,
  view,
  type BJSettings,
  type BJState,
} from '../src/games/blackjack/engine';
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

const baseSettings: BJSettings = {
  startingChips: 1000,
  minBet: 10,
  rounds: 20,
  decks: 6,
  hitSoft17: false,
};

/** Helper to set a rigged shoe whose top (end of array) deals cards in exact order `dealOrder[0], dealOrder[1], ...`. */
function withShoe(s: BJState, dealOrder: string[], fillerCount = 20): BJState {
  const filler = Array.from({ length: fillerCount }, (_, i) => (i % 2 === 0 ? '2C' : '3D'));
  // draw() pops from the end of `shoe`, so dealOrder[0] must be at the very end.
  return { ...s, shoe: [...filler, ...dealOrder.slice().reverse()] };
}

async function runMatch(r: MatchRunner, advanceClock: (ms: number) => void): Promise<void> {
  for (let i = 0; i < 20000 && !r.over; i++) {
    await Promise.resolve();
    if (r.over) break;
    const sum = r.summary();
    const st = r.state as BJState;
    if (st.phase === 'dealer') {
      advanceClock(DEALER_TICK_MS + 10);
      r.tick();
    } else if (st.phase === 'roundOver') {
      advanceClock(ROUND_OVER_MS + 10);
      r.tick();
    } else if (sum.toAct.length === 0) {
      advanceClock(200);
      r.tick();
    }
  }
}

describe('blackjack engine', () => {
  it('computes hand totals with soft and hard aces', () => {
    expect(handTotal(['AS', '6H'])).toEqual({ total: 17, soft: true, bust: false });
    expect(handTotal(['AS', '6H', '9D'])).toEqual({ total: 16, soft: false, bust: false });
    expect(handTotal(['AS', 'AD'])).toEqual({ total: 12, soft: true, bust: false });
    expect(handTotal(['AS', 'AD', '9C'])).toEqual({ total: 21, soft: true, bust: false });
    expect(handTotal(['AS', 'AD', 'KS'])).toEqual({ total: 12, soft: false, bust: false });
    expect(handTotal(['KH', '7S', '6C'])).toEqual({ total: 23, soft: false, bust: true });
  });

  it('enforces dealer S17 vs H17 rules', () => {
    expect(dealerShouldHit(['AS', '6D'], false)).toBe(false);
    expect(dealerShouldHit(['AS', '6D'], true)).toBe(true);
    expect(dealerShouldHit(['TC', '7H'], false)).toBe(false);
    expect(dealerShouldHit(['TC', '7H'], true)).toBe(false);
    expect(dealerShouldHit(['9C', '7H'], false)).toBe(true);

    // Full round check: player stands on 18, dealer has A+6 (soft 17) and next card is 3 (makes 20)
    const runWithH17 = (hitSoft17: boolean) => {
      let s = init(players(1), { ...baseSettings, hitSoft17 }, 1, 0);
      // Deal order (1P): P0[0], D[0], P0[1], D[1], then dealer draw
      s = withShoe(s, ['TH', 'AS', '8C', '6D', '3S']);
      s = apply(s, 0, { t: 'insurance', take: false }, 10)!; // wait: bet first!
      return s;
    };
    expect(runWithH17(false)).toBeNull(); // sanity check

    const playSoft17 = (hitSoft17: boolean) => {
      let s = withShoe(init(players(1), { ...baseSettings, hitSoft17 }, 1, 0), ['TH', 'AS', '8C', '6D', '3S']);
      s = apply(s, 0, { t: 'bet', amount: 100 }, 10)!;
      expect(s.phase).toBe('insurance');
      s = apply(s, 0, { t: 'insurance', take: false }, 20)!;
      expect(s.phase).toBe('play');
      s = apply(s, 0, { t: 'stand' }, 30)!;
      expect(s.phase).toBe('dealer');
      s = tick(s, 30 + DEALER_TICK_MS)!;
      if (hitSoft17) {
        expect(s.phase).toBe('dealer');
        expect(s.dealer).toEqual(['AS', '6D', '3S']);
        s = tick(s, 30 + DEALER_TICK_MS * 2)!;
      }
      expect(s.phase).toBe('roundOver');
      return s;
    };

    const s17 = playSoft17(false);
    expect(s17.hands[0]![0]!.result).toBe('win'); // 18 beats dealer 17
    expect(s17.chips[0]).toBe(1100);

    const h17 = playSoft17(true);
    expect(h17.hands[0]![0]!.result).toBe('lose'); // dealer hit soft 17 -> 20 beats 18
    expect(h17.chips[0]).toBe(900);
  });

  it('offers insurance when dealer shows Ace, peeks for blackjack, and pays insurance 2:1', () => {
    // Case 1: Dealer shows Ace and HAS blackjack; P0 takes insurance, P1 declines
    let s = init(players(2), baseSettings, 1, 0);
    // Deal order: P0[0], P1[0], D[0], P0[1], P1[1], D[1]
    s = withShoe(s, ['TH', 'AS', 'AC', '9S', 'KD', 'JH']);
    s = apply(s, 0, { t: 'bet', amount: 100 }, 10)!;
    s = apply(s, 1, { t: 'bet', amount: 100 }, 20)!;
    expect(s.phase).toBe('insurance');
    s = apply(s, 0, { t: 'insurance', take: true }, 30)!;
    expect(s.phase).toBe('insurance');
    s = apply(s, 1, { t: 'insurance', take: false }, 40)!;
    expect(s.phase).toBe('roundOver');
    expect(s.dealerRevealed).toBe(true);
    // P0: 19 vs Dealer BJ -> main bet -100, insurance 50 paid 2:1 (+100) => net 0 => 1000 chips
    expect(s.chips[0]).toBe(1000);
    expect(s.insuranceNet[0]).toBe(100);
    expect(s.hands[0]![0]!.result).toBe('lose');
    // P1: natural BJ vs Dealer BJ -> push (0), no insurance => 1000 chips
    expect(s.chips[1]).toBe(1000);
    expect(s.hands[1]![0]!.result).toBe('push');

    // Case 2: Dealer shows Ace and does NOT have blackjack -> insurance lost, play continues
    let s2 = withShoe(init(players(1), baseSettings, 1, 0), ['TH', 'AS', '8C', '6D']);
    s2 = apply(s2, 0, { t: 'bet', amount: 100 }, 10)!;
    s2 = apply(s2, 0, { t: 'insurance', take: true }, 20)!;
    expect(s2.phase).toBe('play');
    expect(s2.insuranceNet[0]).toBe(-50);
    expect(s2.chips[0]).toBe(850); // 1000 - 100 bet - 50 insurance

    // Case 3: Dealer shows 10-value and HAS blackjack -> immediate peek settles without insurance
    let s3 = withShoe(init(players(1), baseSettings, 1, 0), ['TH', 'KS', '9C', 'AD']);
    s3 = apply(s3, 0, { t: 'bet', amount: 100 }, 10)!;
    expect(s3.phase).toBe('roundOver');
    expect(s3.dealerRevealed).toBe(true);
    expect(s3.chips[0]).toBe(900);
  });

  it('supports double down only on first two cards and deals one card', () => {
    let s = withShoe(init(players(1), baseSettings, 1, 0), ['6H', '9S', '5C', '8D', 'TH', '2S']);
    s = apply(s, 0, { t: 'bet', amount: 100 }, 10)!;
    expect(allowedPlayActions(s, 0, 0)).toContain('double');
    s = apply(s, 0, { t: 'double' }, 20)!;
    expect(s.phase).toBe('dealer'); // auto-done after 1 card
    expect(s.hands[0]![0]!.cards).toEqual(['6H', '5C', 'TH']); // 21
    expect(s.hands[0]![0]!.bet).toBe(200);
    expect(s.hands[0]![0]!.doubled).toBe(true);
    s = tick(s, 20 + DEALER_TICK_MS)!;
    expect(s.phase).toBe('roundOver');
    expect(s.chips[0]).toBe(1200); // won 200 on 21 vs dealer 17

    // Cannot double after hitting (3 cards)
    let s2 = withShoe(init(players(1), baseSettings, 1, 0), ['3H', '9S', '5C', '8D', '2H']);
    s2 = apply(s2, 0, { t: 'bet', amount: 100 }, 10)!;
    s2 = apply(s2, 0, { t: 'hit' }, 20)!;
    expect(allowedPlayActions(s2, 0, 0)).not.toContain('double');
    expect(apply(s2, 0, { t: 'double' }, 30)).toBeNull();
  });

  it('supports splitting pairs and ten-value cards up to 4 hands, and split Aces get 1 card with no BJ', () => {
    // Re-split 8s up to 4 hands
    let s = withShoe(init(players(1), baseSettings, 1, 0), [
      '8H', '7S', '8D', '9C', // initial deal: P0 has 8H+8D, D has 7S+9C (16)
      '8C', 'TH', // split 1 -> [8H,8C], [8D,TH]
      '8S', '4D', // split 2 -> [8H,8S], [8C,4D]
      '5H', '6C', // split 3 -> [8H,5H], [8S,6C] (now 4 hands!)
      '9D', '3H', // in case hit
    ]);
    s = apply(s, 0, { t: 'bet', amount: 50 }, 10)!;
    expect(allowedPlayActions(s, 0, 0)).toContain('split');
    s = apply(s, 0, { t: 'split' }, 20)!;
    expect(s.hands[0]!.length).toBe(2);
    s = apply(s, 0, { t: 'split' }, 30)!;
    expect(s.hands[0]!.length).toBe(3);
    s = apply(s, 0, { t: 'split' }, 40)!;
    expect(s.hands[0]!.length).toBe(4);
    // Even if holding a pair on 4th hand, cannot split past 4 hands
    expect(allowedPlayActions(s, 0, 0)).not.toContain('split');
    expect(apply(s, 0, { t: 'split' }, 50)).toBeNull();

    // Any two ten-value cards (e.g. K + Q) can be split
    let sTen = withShoe(init(players(1), baseSettings, 1, 0), ['KH', '7S', 'QD', '9C', '2H', '3D']);
    sTen = apply(sTen, 0, { t: 'bet', amount: 50 }, 10)!;
    expect(allowedPlayActions(sTen, 0, 0)).toContain('split');

    // Split Aces get 1 card each, auto-done, and 21 is NOT 3:2 blackjack
    let sA = withShoe(init(players(1), baseSettings, 1, 0), ['AH', '9S', 'AD', '8C', 'KH', '5D']);
    sA = apply(sA, 0, { t: 'bet', amount: 100 }, 10)!;
    sA = apply(sA, 0, { t: 'split' }, 20)!;
    // Immediately moves to dealer because both split Ace hands are done after 1 card!
    expect(sA.phase).toBe('dealer');
    expect(sA.hands[0]![0]!.cards).toEqual(['AH', 'KH']); // 21
    expect(sA.hands[0]![1]!.cards).toEqual(['AD', '5D']); // 16
    sA = tick(sA, 20 + DEALER_TICK_MS)!;
    expect(sA.phase).toBe('roundOver');
    // Hand 0 (21 from split Ace) pays 1:1 (+100), NOT 3:2 (+150); Hand 1 (16 vs 17) loses (-100) => net 0 => 1000
    expect(sA.hands[0]![0]!.result).toBe('win');
    expect(sA.hands[0]![0]!.net).toBe(100);
    expect(sA.hands[0]![1]!.result).toBe('lose');
    expect(sA.chips[0]).toBe(1000);
  });

  it('supports late surrender only on initial two cards and returns half bet', () => {
    let s = withShoe(init(players(1), baseSettings, 1, 0), ['TH', 'TC', '6D', '7S']);
    s = apply(s, 0, { t: 'bet', amount: 100 }, 10)!;
    expect(allowedPlayActions(s, 0, 0)).toContain('surrender');
    s = apply(s, 0, { t: 'surrender' }, 20)!;
    expect(s.phase).toBe('dealer');
    s = tick(s, 20 + DEALER_TICK_MS)!;
    expect(s.phase).toBe('roundOver');
    expect(s.hands[0]![0]!.result).toBe('surrender');
    expect(s.hands[0]![0]!.net).toBe(-50);
    expect(s.chips[0]).toBe(950);

    // Cannot surrender after hit or after split
    let sHit = withShoe(init(players(1), baseSettings, 1, 0), ['4H', 'TC', '5D', '7S', '2C']);
    sHit = apply(sHit, 0, { t: 'bet', amount: 100 }, 10)!;
    sHit = apply(sHit, 0, { t: 'hit' }, 20)!;
    expect(allowedPlayActions(sHit, 0, 0)).not.toContain('surrender');
    expect(apply(sHit, 0, { t: 'surrender' }, 30)).toBeNull();
  });

  it('pays natural blackjack 3:2', () => {
    let s = withShoe(init(players(1), baseSettings, 1, 0), ['AS', '9H', 'KC', '8D']);
    s = apply(s, 0, { t: 'bet', amount: 100 }, 10)!;
    expect(s.phase).toBe('dealer');
    s = tick(s, 10 + DEALER_TICK_MS)!;
    expect(s.phase).toBe('roundOver');
    expect(s.hands[0]![0]!.result).toBe('blackjack');
    expect(s.hands[0]![0]!.net).toBe(150);
    expect(s.chips[0]).toBe(1150);
  });

  it('reshuffles when 75% of the shoe is used and not before', () => {
    // 1 deck = 52 cards -> reshuffles when shoe.length <= 13 (75% = 39 cards used)
    // First test: 18 cards before dealing 4 cards -> 14 left > 13 -> NO reshuffle
    let sNo = init(players(1), { ...baseSettings, decks: 1 }, 1, 0);
    sNo = withShoe({ ...sNo, discard: sNo.shoe.slice(18) }, ['TH', '9S', '8C', '8D'], 14);
    sNo = apply(sNo, 0, { t: 'bet', amount: 10 }, 10)!;
    sNo = apply(sNo, 0, { t: 'stand' }, 20)!;
    sNo = tick(sNo, 20 + DEALER_TICK_MS)!;
    expect(sNo.shoe.length).toBe(14);
    const nextNo = apply(sNo, 0, { t: 'next' }, 30)!;
    expect(nextNo.shoeSeq).toBe(1);
    expect(nextNo.shuffling).toBe(false);
    expect(nextNo.shoe.length).toBe(14);

    // Second test: 15 cards left before dealing 4 cards -> 11 left <= 13 -> reshuffles!
    let s = init(players(1), { ...baseSettings, decks: 1 }, 1, 0);
    s = { ...s, shoe: s.shoe.slice(0, 15), discard: s.shoe.slice(15) };
    s = apply(s, 0, { t: 'bet', amount: 10 }, 10)!;
    while (s.phase === 'insurance') s = apply(s, 0, { t: 'insurance', take: false }, 20)!;
    while (s.phase === 'play') s = apply(s, 0, { t: 'stand' }, 30)!;
    let t = 30;
    while (s.phase === 'dealer') {
      t += DEALER_TICK_MS;
      s = tick(s, t)!;
    }
    expect(s.phase).toBe('roundOver');
    const next = apply(s, 0, { t: 'next' }, t + 10)!;
    expect(next.phase).toBe('bet');
    expect(next.shoeSeq).toBe(2);
    expect(next.shuffling).toBe(true);
    expect(next.shoe.length).toBe(52);
    expect(next.discard.length).toBe(0);
    expect(next.last).toContain('New shoe');
  });

  it('rejects illegal bets and out-of-turn actions and checks metadata', () => {
    expect(game.id).toBe('blackjack');
    expect(game.minPlayers).toBe(1);
    expect(game.maxPlayers).toBe(6);
    expect(game.hiddenInfo).toBe(false);
    expect(game.order).toBe(30);

    const s = init(players(2), baseSettings, 1, 0);
    expect(apply(s, 0, { t: 'bet', amount: 5 }, 10)).toBeNull(); // below minBet
    expect(apply(s, 0, { t: 'bet', amount: 501 }, 10)).toBeNull(); // above maxBet (50 * 10 = 500)
    expect(apply(s, 0, { t: 'hit' }, 10)).toBeNull(); // wrong phase
    const s1 = apply(s, 0, { t: 'bet', amount: 10 }, 10)!;
    expect(apply(s1, 0, { t: 'bet', amount: 10 }, 20)).toBeNull(); // already bet

    const sPlay = withShoe(init(players(2), baseSettings, 1, 0), ['5H', '6S', '7D', '4C', '3S', '8H']);
    const p1 = apply(sPlay, 0, { t: 'bet', amount: 10 }, 10)!;
    const p2 = apply(p1, 1, { t: 'bet', amount: 10 }, 20)!;
    expect(p2.turnSeat).toBe(0);
    expect(apply(p2, 1, { t: 'hit' }, 30)).toBeNull(); // out of turn
  });

  it('handles roundOver -> next action, tick timeout, broke elimination, and single-player outcome', () => {
    // Single player finishing above starting chips -> winners: [0]
    let s = withShoe(init(players(1), { ...baseSettings, rounds: 10 }, 1, 0), ['AS', '9H', 'KC', '8D']);
    s = { ...s, round: 10 };
    s = apply(s, 0, { t: 'bet', amount: 100 }, 10)!;
    s = tick(s, 10 + DEALER_TICK_MS)!;
    expect(s.phase).toBe('roundOver');
    // Tick before 4000ms does nothing
    expect(tick(s, 10 + DEALER_TICK_MS + 2000)).toBeNull();
    // Tick at >= 4000ms advances to 'over'
    const over = tick(s, 10 + DEALER_TICK_MS + ROUND_OVER_MS)!;
    expect(over.phase).toBe('over');
    const sum = summary(view(over, 0));
    expect(sum.outcome).toEqual({ winners: [0], title: 'You beat the house!', text: 'Finished with 1150 chips (+150)' });

    // Single player finishing below starting chips -> winners: []
    let s2 = withShoe(init(players(1), { ...baseSettings, rounds: 10 }, 1, 0), ['5S', 'TH', '7C', 'KD']);
    s2 = { ...s2, round: 10 };
    s2 = apply(s2, 0, { t: 'bet', amount: 100 }, 10)!;
    s2 = apply(s2, 0, { t: 'stand' }, 20)!;
    s2 = tick(s2, 20 + DEALER_TICK_MS)!;
    const over2 = apply(s2, 0, { t: 'next' }, 100)!;
    expect(over2.phase).toBe('over');
    expect(summary(view(over2, 0)).outcome).toEqual({ winners: [], title: 'The house wins', text: 'Finished with 900 chips (-100)' });

    // Multi-player broke elimination: P0 goes all-in and loses -> out next round
    let s3 = withShoe(init(players(3), { ...baseSettings, startingChips: 500, rounds: 'broke' }, 1, 0), [
      '4S', '5H', '6H', 'KH', 'TD', '8C', '9C', '9D',
    ]);
    s3 = apply(s3, 0, { t: 'bet', amount: 500 }, 10)!;
    s3 = apply(s3, 1, { t: 'bet', amount: 10 }, 20)!;
    s3 = apply(s3, 2, { t: 'bet', amount: 10 }, 20)!;
    s3 = apply(s3, 0, { t: 'stand' }, 30)!;
    s3 = apply(s3, 1, { t: 'stand' }, 40)!;
    s3 = apply(s3, 2, { t: 'stand' }, 40)!;
    let t = 40;
    while (s3.phase === 'dealer') {
      t += DEALER_TICK_MS;
      s3 = tick(s3, t)!;
    }
    const r2 = apply(s3, 1, { t: 'next' }, t + 10)!;
    expect(r2.phase).toBe('bet');
    expect(r2.out[0]).toBe(true);
    expect(r2.out[1]).toBe(false);
    expect(view(r2, 1).toAct).toEqual([1, 2]);
    // With one player left there is nobody to beat: the match ends.
    const alone = apply({ ...s3, chips: [0, 490, 5] }, 1, { t: 'next' }, t + 10)!;
    expect(alone.phase).toBe('over');
    expect(summary(view(alone, 1)).outcome!.winners).toEqual([1]);
  });

  it('rising stakes: the minimum doubles every 8 rounds, and a solo player can break the bank', () => {
    const st: BJSettings = { ...baseSettings, rounds: 'broke' };
    const over = { phase: 'roundOver' as const };
    const s = init(players(1), st, 1, 0);
    expect(apply({ ...s, ...over, round: 7 }, 0, { t: 'next' }, 1)!.minBet).toBe(10);
    const up = apply({ ...s, ...over, round: 8 }, 0, { t: 'next' }, 1)!;
    expect(view(up, 0)).toMatchObject({ minBet: 20, maxBet: 1000, round: 9 });
    expect(up.last).toContain('Minimum bet is now 20');
    expect(apply(up, 0, { t: 'bet', amount: 10 }, 2)).toBeNull();
    expect(apply({ ...s, ...over, round: 40, chips: [300] }, 0, { t: 'next' }, 1)!.phase).toBe('over'); // the minimum is 320
    const rich = apply({ ...s, ...over, round: 5, chips: [5000] }, 0, { t: 'next' }, 1)!;
    expect(summary(view(rich, 0)).outcome!.title).toBe('You broke the bank!');
    // The normal match lengths keep one minimum.
    expect(apply({ ...init(players(1), baseSettings, 1, 0), ...over, round: 16 }, 0, { t: 'next' }, 1)!.minBet).toBe(10);
  });

  it('hurries once every person is out, and collects match facts for the end only', () => {
    const mixed: PlayerInfo[] = [{ seat: 0, name: 'Me', kind: 'human' }, ...players(3, 'normal').slice(1)];
    const s = { ...init(mixed, baseSettings, 1, 0), phase: 'roundOver' as const, phaseAt: 0 };
    expect(tick(s, ROUND_OVER_MS / 2)).toBeNull();
    expect(tick({ ...s, out: [true, false, false], chips: [0, 1000, 1000] }, ROUND_OVER_MS / 2)!.phase).toBe('bet');

    let r = withShoe(init(players(1), baseSettings, 1, 0), ['AS', '9H', 'KC', '8D']);
    r = apply(r, 0, { t: 'bet', amount: 100 }, 10)!;
    r = tick(r, 10 + DEALER_TICK_MS)!;
    expect(view(r, 0).stats).toBeNull();
    const v = view({ ...r, phase: 'over' }, 0);
    expect(v.stats).toEqual({ history: [[1000], [1150]], blackjacks: [1], bestStreak: [1], biggestWin: { seat: 0, amount: 150, round: 1 } });
    expect(parseView(JSON.parse(JSON.stringify(v)))).toEqual(v);
    expect(parseView({ ...v, stats: { ...v.stats, bestStreak: [] } })).toBeNull();
  });

  it('hides dealer hole card and shoe in view; parseView round-trips and rejects invalid data', () => {
    let s = withShoe(init(players(2), baseSettings, 7, 0), ['5H', '6S', '7D', 'TC', '8S', '9H']);
    s = apply(s, 0, { t: 'bet', amount: 20 }, 10)!;
    s = apply(s, 1, { t: 'bet', amount: 20 }, 20)!;
    expect(s.phase).toBe('play');

    for (const perspective of [0, 1, null] as const) {
      const v = view(s, perspective);
      expect(v.dealer[0]).toBe('7D');
      expect(v.dealer[1]).toBeNull();
      const json = JSON.stringify(v);
      expect(json).not.toContain(`"${s.dealer[1]}"`);
      for (const c of s.shoe) expect(json).not.toContain(`"${c}"`);
      expect(parseView(JSON.parse(json))).toEqual(v);
    }

    // Invalid parseAction / parseView rejections
    expect(parseAction({ t: 'bet', amount: 0 })).toBeNull();
    expect(parseAction({ t: 'bogus' })).toBeNull();
    expect(parseAction({ t: 'insurance', take: 'yes' })).toBeNull();

    const validV = view(s, 0);
    expect(parseView(null)).toBeNull();
    expect(parseView({ ...validV, phase: 'bad' })).toBeNull();
    expect(parseView({ ...validV, dealer: ['ZZ', null] })).toBeNull();
    expect(parseView({ ...validV, turnSeat: 9 })).toBeNull();
    expect(parseView({ ...validV, shoe: 999 })).toBeNull();
    expect(parseView({ ...validV, seats: [] })).toBeNull();
    expect(parseSettings({ startingChips: 9999, minBet: 1, rounds: 50, decks: 2, hitSoft17: 'x' })).toEqual(baseSettings);
  });

  it.each([1, 3, 6])('bots finish a %i-seat game', async (n) => {
    let clock = 1000;
    const r = new MatchRunner(
      game,
      players(n, 'normal'),
      { startingChips: 500, minBet: 10, rounds: 10, decks: 6, hitSoft17: false },
      { manual: true, now: () => clock },
    );
    await runMatch(r, (ms) => {
      clock += ms;
    });
    expect(r.over).toBe(true);
    expect(r.summary().outcome).not.toBeNull();
    r.stop();
  });

  it('hard bot loses less money than easy bot over many seeded rounds', () => {
    // Compare paired 1-seat runs across 40 seeds × 20 rounds (800 rounds each) using exact same shoe seeds
    const playBotRounds = (level: BotLevel): number => {
      let totalNet = 0;
      const st: BJSettings = { startingChips: 1000, minBet: 10, rounds: 20, decks: 6, hitSoft17: false };
      for (let seed = 101; seed <= 140; seed++) {
        let now = 0;
        let s = game.engine.init(players(1, level), st, seed, now);
        const rng = makeRng(seed * 997);
        while (s.phase !== 'over') {
          if (s.phase === 'dealer') {
            now += DEALER_TICK_MS;
            s = game.engine.tick!(s, now)!;
          } else if (s.phase === 'roundOver') {
            now += ROUND_OVER_MS;
            s = game.engine.tick!(s, now)!;
          } else {
            const act = game.engine.bot(s, 0, level, rng, now);
            expect(act).not.toBeNull();
            s = game.engine.apply(s, 0, act!, now)!;
            expect(s).not.toBeNull();
          }
        }
        totalNet += s.chips[0]! - st.startingChips;
      }
      return totalNet;
    };

    const hardNet = playBotRounds('hard');
    const easyNet = playBotRounds('easy');
    expect(hardNet).toBeGreaterThan(easyNet);
  });
});
