/**
 * Blackjack bots. Only use public information (view + public discard history of the current shoe):
 *  - easy:   hits below 14, bets on a hunch, occasional insurance.
 *  - normal: simplified basic strategy, steady bets, declines insurance.
 *  - hard:   full basic strategy (for 1/6 decks and S17/H17), card count, and bets sized against the leader.
 */
import type { Card } from '../../cards/deck';
import type { BotLevel, Rng, Seat } from '../types';
import {
  cardPoints,
  handTotal,
  view,
  type BJAction,
  type BJState,
  type BJView,
  type PlayActionName,
} from './engine';

function hiLoValue(c: Card): number {
  const r = c[0];
  if (r === '2' || r === '3' || r === '4' || r === '5' || r === '6') return 1;
  if (r === 'T' || r === 'J' || r === 'Q' || r === 'K' || r === 'A') return -1;
  return 0;
}

/** True count from cards publicly seen so far in this shoe (discarded rounds + face-up table cards). */
function publicTrueCount(s: BJState, v: BJView): number {
  let running = 0;
  for (const c of s.discard) running += hiLoValue(c);
  for (const c of v.dealer) if (c) running += hiLoValue(c);
  for (const seat of v.seats) {
    for (const h of seat.hands) {
      for (const c of h.cards) running += hiLoValue(c);
    }
  }
  const decksLeft = Math.max(0.5, v.shoe / 52);
  return running / decksLeft;
}

function clampBet(amount: number, minBet: number, maxBet: number, chips: number): number {
  const hi = Math.min(maxBet, chips);
  if (hi <= minBet) return hi;
  return Math.max(minBet, Math.min(hi, Math.round(amount)));
}

function dealerUpValue(upCard: Card): number {
  return cardPoints(upCard); // 2..10, 11 for Ace
}

function pickLegal(prefs: PlayActionName[], allowed: readonly PlayActionName[]): PlayActionName {
  for (const a of prefs) if (allowed.includes(a)) return a;
  return allowed.includes('stand') ? 'stand' : allowed[0]!;
}

function normalPlay(cards: readonly Card[], up: number, allowed: readonly PlayActionName[]): PlayActionName {
  if (cards.length === 2 && allowed.includes('split')) {
    const r0 = cards[0]![0];
    const r1 = cards[1]![0];
    if (r0 === r1 && (r0 === 'A' || r0 === '8')) return 'split';
  }
  const { total, soft } = handTotal(cards);
  if (cards.length === 2 && allowed.includes('double') && !soft && (total === 11 || (total === 10 && up <= 9))) {
    return 'double';
  }
  if (soft) {
    if (total >= 19) return pickLegal(['stand'], allowed);
    if (total === 18) return pickLegal([up <= 8 ? 'stand' : 'hit'], allowed);
    return pickLegal(['hit'], allowed);
  }
  if (total >= 17) return pickLegal(['stand'], allowed);
  if (total >= 13 && up <= 6) return pickLegal(['stand'], allowed);
  if (total === 12 && up >= 4 && up <= 6) return pickLegal(['stand'], allowed);
  return pickLegal(['hit'], allowed);
}

function hardPlay(
  cards: readonly Card[],
  up: number,
  allowed: readonly PlayActionName[],
  singleDeck: boolean,
  hitSoft17: boolean,
): PlayActionName {
  const { total, soft } = handTotal(cards);
  const canD = allowed.includes('double');
  const canP = allowed.includes('split');
  const canR = allowed.includes('surrender');

  // 1. Late surrender (initial 2 cards)
  if (canR) {
    if (total === 16 && cards[0]![0] !== '8' && (up >= 9 || up === 11)) return 'surrender';
    if (total === 15 && (up === 10 || (hitSoft17 && up === 11))) return 'surrender';
  }

  // 2. Pair splitting (with DAS)
  if (canP) {
    const p = cardPoints(cards[0]!);
    if (cards[0]![0] === 'A') return 'split';
    if (p === 8) return 'split';
    if (p === 9 && up !== 7 && up !== 10 && up !== 11) return 'split';
    if (p === 7 && (up <= 7 || (singleDeck && up === 8))) return 'split';
    if (p === 6 && up <= 6) return 'split';
    if (p === 4 && (up === 5 || up === 6 || (singleDeck && up === 4))) return 'split';
    if ((p === 2 || p === 3) && up <= 7) return 'split';
    // 5s and 10s never split: fall through to hard total
  }

  // 3. Soft totals (Ace counted as 11)
  if (soft) {
    if (total >= 20) return pickLegal(['stand'], allowed);
    if (total === 19) {
      if ((hitSoft17 || singleDeck) && up === 6 && canD) return 'double';
      return pickLegal(['stand'], allowed);
    }
    if (total === 18) {
      const wantDouble = (hitSoft17 || singleDeck) ? up >= 2 && up <= 6 : up >= 3 && up <= 6;
      if (wantDouble && canD) return 'double';
      if (up <= 8) return pickLegal(['stand'], allowed);
      return pickLegal(['hit'], allowed);
    }
    if (total === 17) {
      if (canD && ((singleDeck && up >= 2 && up <= 6) || (up >= 3 && up <= 6))) return 'double';
      return pickLegal(['hit'], allowed);
    }
    if (total === 15 || total === 16) {
      if (canD && up >= 4 && up <= 6) return 'double';
      return pickLegal(['hit'], allowed);
    }
    if (total === 13 || total === 14) {
      if (canD && ((singleDeck && up >= 4 && up <= 6) || (up === 5 || up === 6))) return 'double';
      return pickLegal(['hit'], allowed);
    }
    return pickLegal(['hit'], allowed);
  }

  // 4. Hard totals
  if (total >= 17) return pickLegal(['stand'], allowed);
  if (total >= 13 && total <= 16) return pickLegal([up <= 6 ? 'stand' : 'hit'], allowed);
  if (total === 12) return pickLegal([up >= 4 && up <= 6 ? 'stand' : 'hit'], allowed);
  if (total === 11) {
    if (canD && (up <= 10 || hitSoft17 || singleDeck)) return 'double';
    return pickLegal(['hit'], allowed);
  }
  if (total === 10) {
    if (canD && up <= 9) return 'double';
    return pickLegal(['hit'], allowed);
  }
  if (total === 9) {
    if (canD && ((singleDeck && up >= 2 && up <= 6) || (up >= 3 && up <= 6))) return 'double';
    return pickLegal(['hit'], allowed);
  }
  return pickLegal(['hit'], allowed);
}

/** What a seat is worth right now: chips in hand plus the bet already on the table. */
const worth = (v: BJView, i: Seat): number => v.seats[i]!.chips + v.seats[i]!.bet;

/**
 * The match goes to the biggest stack, so the size of the bet matters more than card play:
 *  - easy:   a hunch, one to three minimum bets.
 *  - normal: a steady double minimum, whatever the others have.
 *  - hard:   sits on a safe lead with small bets; without one it bets enough for a single win to build it.
 */
function chooseBet(s: BJState, v: BJView, seat: Seat, level: BotLevel, rng: Rng): number {
  const { minBet: min, maxBet: max } = v;
  const chips = v.seats[seat]!.chips;
  const fit = (n: number): number => clampBet(Math.ceil(n / 5) * 5, min, max, chips);
  if (level === 'easy') return fit(min * (1 + rng.int(3)));

  const rivals = v.seats.map((_, i) => i).filter((i) => i !== seat && !v.seats[i]!.out);
  const behind = rivals.length ? Math.max(...rivals.map((i) => worth(v, i))) - chips : 0;
  if (level === 'normal') return fit(min * 2);

  const tc = publicTrueCount(s, v);
  const count = min * (tc >= 3 ? 4 : tc >= 2 ? 3 : tc >= 1 ? 2 : 1);
  // Rising stakes are about lasting: small bets, and no chasing.
  if (rivals.length === 0 || v.maxRounds === 'broke') return fit(count);
  const left = v.maxRounds - v.round + 1;
  const open = rivals.some((i) => v.seats[i]!.bet === 0);
  const topBet = Math.max(...rivals.map((i) => v.seats[i]!.bet));
  // The lead worth having: more than steady play can win back in the rounds that remain.
  const goal = min * (2 + 2 * Math.sqrt(left));
  if (behind <= -goal) return fit(min);
  // Ahead at the very end: bet about what the nearest rival bets, so both win or lose together.
  if (left <= 1 && behind < 0) return fit(Math.min(chips, open ? -behind - 5 : Math.max(min, topBet + behind + 5)));
  const cap = left <= 1 ? chips : chips * 0.4;
  return fit(Math.min(Math.max(count, behind + goal), cap));
}

export function botMove(s: BJState, seat: Seat, level: BotLevel, rng: Rng): BJAction | null {
  const v = view(s, seat);
  const me = v.seats[seat];
  if (!me || !v.toAct.includes(seat)) return null;

  if (v.phase === 'roundOver') {
    // Wait for the ~4s roundOver timer (or a human click) so players see the results.
    return null;
  }

  if (v.phase === 'bet') {
    return { t: 'bet', amount: chooseBet(s, v, seat, level, rng) };
  }

  if (v.phase === 'insurance') {
    if (level === 'easy') {
      return { t: 'insurance', take: rng.next() < 0.3 };
    }
    if (level === 'hard') {
      const tc = publicTrueCount(s, v);
      return { t: 'insurance', take: tc >= 3 };
    }
    return { t: 'insurance', take: false };
  }

  if (v.phase === 'play') {
    if (v.turnSeat !== seat) return null;
    const hand = me.hands[v.turnHand];
    const upCard = v.dealer[0];
    if (!hand || !upCard || v.allowed.length === 0) return null;

    if (level === 'easy') {
      const { total } = handTotal(hand.cards);
      // Plays only its own cards, never the dealer's, and is afraid of going over.
      return { t: total < 14 && v.allowed.includes('hit') ? 'hit' : pickLegal(['stand'], v.allowed) };
    }

    const up = dealerUpValue(upCard);
    if (level === 'normal') {
      return { t: normalPlay(hand.cards, up, v.allowed) };
    }
    return { t: hardPlay(hand.cards, up, v.allowed, v.decks === 1, v.hitSoft17) };
  }

  return null;
}
