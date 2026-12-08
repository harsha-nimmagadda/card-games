/**
 * Crazy Eights bots. Uses ONLY `view(s, seat)` (never inspects other hands or the draw pile).
 *  - easy: random legal card, forgets "Last card!" 30% of the time, sometimes misses catches.
 *  - normal: prefers matching colour, holds Wilds for later, picks most-held colour, calls/catches reliably.
 *  - hard: attacks fewest-card opponent with actions, saves +4 for threats, targets colours opponents drew on.
 */
import type { BotLevel, Rng, Seat } from '../types';
import {
  COLORS,
  cardColor,
  cardPoints,
  cardValue,
  isWild,
  type CECard,
  type CardColor,
} from './cards';
import { canPlayOnView, nextSeat, view, type CEAction, type CEState, type CEView } from './engine';

function countByColor(hand: readonly CECard[], excludeCard?: CECard): Record<CardColor, number> {
  const counts: Record<CardColor, number> = { R: 0, Y: 0, G: 0, B: 0 };
  let skippedOne = false;
  for (const c of hand) {
    if (excludeCard && !skippedOne && c === excludeCard) {
      skippedOne = true;
      continue;
    }
    const col = cardColor(c);
    if (col) counts[col]++;
  }
  return counts;
}

function oppCount(v: CEView, s: Seat): number {
  const h = v.hands[s];
  return typeof h === 'number' ? h : h!.length;
}

function pickNormalColor(hand: readonly CECard[], excludeCard: CECard, rng: Rng): CardColor {
  const counts = countByColor(hand, excludeCard);
  let best = COLORS[0]!;
  let bestScore = -1;
  for (const col of COLORS) {
    const score = counts[col] + rng.next() * 0.1;
    if (score > bestScore) {
      bestScore = score;
      best = col;
    }
  }
  return best;
}

function pickHardColor(v: CEView, seat: Seat, hand: readonly CECard[], excludeCard: CECard, rng: Rng): CardColor {
  const n = v.names.length;
  const counts = countByColor(hand, excludeCard);
  const nxt = nextSeat(seat, v.dir, n);
  const nxtCards = oppCount(v, nxt);
  let best = COLORS[0]!;
  let bestScore = -Infinity;

  for (const col of COLORS) {
    let score = counts[col] * 3.5;
    if (v.voidColors[nxt]!.includes(col)) {
      score += nxtCards <= 3 ? 12 : 7;
    }
    for (let s = 0; s < n; s++) {
      if (s === seat || s === nxt) continue;
      if (v.voidColors[s]!.includes(col)) {
        score += oppCount(v, s) <= 2 ? 4 : 2;
      }
    }
    score += rng.next() * 0.05;
    if (score > bestScore) {
      bestScore = score;
      best = col;
    }
  }
  return best;
}

function scoreHardCard(
  v: CEView,
  seat: Seat,
  card: CECard,
  hand: readonly CECard[],
  counts: Record<CardColor, number>,
  rng: Rng,
): number {
  const n = v.names.length;
  const nxt = nextSeat(seat, v.dir, n);
  const prv = nextSeat(seat, v.dir === 1 ? -1 : 1, n);
  const nxtCount = oppCount(v, nxt);
  const prvCount = oppCount(v, prv);
  let minOpp = Infinity;
  for (let s = 0; s < n; s++) {
    if (s !== seat) minOpp = Math.min(minOpp, oppCount(v, s));
  }

  const val = cardValue(card);
  const col = cardColor(card);
  let score = 0;

  // Winning play
  if (hand.length === 1) return 1000;

  // At 2 cards, prefer keeping a Wild as an un-blockable final card.
  if (hand.length === 2 && isWild(card)) {
    score -= 25;
  }

  // Wild conservation vs threat response
  if (card === 'W4') {
    if (nxtCount <= 2) score += 45;
    else if (nxtCount === 3 || minOpp <= 2) score += 20;
    else score -= 45;
  } else if (card === 'W') {
    if (minOpp <= 2) score += 5;
    else score -= 22;
  }

  // Action card tactics against low-card opponents & chaining extra turns
  if (val === 'D') {
    if (nxtCount === 1) score += 60;
    else if (nxtCount <= 3) score += 36;
    else if (!v.settings.stacking && col && counts[col] >= 2) score += 20;
    else score += 8;
  } else if (val === 'S') {
    if (nxtCount === 1) score += 55;
    else if (nxtCount <= 3) score += 32;
    else if (n === 2 && col && counts[col] >= 2) score += 24;
    else if (n === 2) score += 14;
    else score += 5;
  } else if (val === 'R') {
    if (n === 2) {
      if (nxtCount <= 2) score += 45;
      else if (col && counts[col] >= 2) score += 24;
      else score += 14;
    } else {
      if (nxtCount <= 2 && prvCount > nxtCount) score += 32;
      else if (prvCount <= 2 && nxtCount > prvCount) score -= 28;
      else score += 3;
    }
  }

  // Colour matching and opponent void-colour exploitation
  if (col !== null) {
    if (v.voidColors[nxt]!.includes(col)) {
      score += nxtCount <= 3 ? 22 : 14;
    }
    for (let s = 0; s < n; s++) {
      if (s !== seat && s !== nxt && v.voidColors[s]!.includes(col)) {
        score += 3;
      }
    }
    // Prefer switching to / staying in our strongest colour
    score += counts[col] * 2.2;
    if (col === v.currentColor) score += 3;
  }

  // Shed high-point cards earlier when opponents get low
  if (minOpp <= 4 && !isWild(card)) {
    score += cardPoints(card) * 0.35;
  } else if (!isWild(card)) {
    score += cardPoints(card) * 0.12;
  }

  return score + rng.next() * 0.05;
}

export function botMove(s: CEState, seat: Seat, level: BotLevel, rng: Rng): CEAction | null {
  const v = view(s, seat);

  if (v.phase === 'over') return null;

  if (v.phase === 'roundOver') {
    // Only auto-advance when there are no human players waiting to read the round result.
    return s.hasHumans ? null : { t: 'next' };
  }

  // Catch an opponent who forgot to call "Last card!"
  if (v.catchable !== null && v.catchable !== seat) {
    if (level !== 'easy' || rng.next() < 0.65) {
      return { t: 'catch', target: v.catchable };
    }
    if (v.turn !== seat) return null;
  }

  if (v.turn !== seat) return null;

  const rawHand = v.hands[seat];
  if (!Array.isArray(rawHand) || rawHand.length === 0) return null;
  const hand = rawHand;

  const pickCall = (): boolean | undefined => {
    if (hand.length !== 2) return undefined;
    if (level === 'easy') return rng.next() >= 0.3;
    return true;
  };

  const pickColor = (card: CECard): CardColor | undefined => {
    if (!isWild(card)) return undefined;
    if (level === 'easy') return COLORS[rng.int(COLORS.length)]!;
    if (level === 'normal') return pickNormalColor(hand, card, rng);
    return pickHardColor(v, seat, hand, card, rng);
  };

  // Just drew a playable card: play or pass
  if (v.canPlayDrawn && v.drawnCard !== null) {
    const c = v.drawnCard;
    if (level === 'hard' && c === 'W4' && hand.length >= 6) {
      const nxtCount = oppCount(v, nextSeat(seat, v.dir, v.names.length));
      if (nxtCount >= 5) return { t: 'pass' };
    }
    const call = pickCall();
    return { t: 'play', card: c, color: pickColor(c), ...(call !== undefined ? { call } : {}) };
  }

  const legal = hand.filter((c) => canPlayOnView(v, seat, c));

  // Pending draw penalty (stacking on)
  if (v.pendingDraw > 0) {
    if (legal.length === 0) return { t: 'draw' };
    if (level === 'easy' && rng.next() < 0.3) return { t: 'draw' };
    let chosen = legal[rng.int(legal.length)]!;
    if (level === 'hard') {
      const counts = countByColor(hand);
      chosen = legal.slice().sort((a, b) => scoreHardCard(v, seat, b, hand, counts, rng) - scoreHardCard(v, seat, a, hand, counts, rng))[0]!;
    }
    const call = pickCall();
    return { t: 'play', card: chosen, color: pickColor(chosen), ...(call !== undefined ? { call } : {}) };
  }

  if (legal.length === 0) return { t: 'draw' };

  let chosen: CECard;
  if (level === 'easy') {
    chosen = legal[rng.int(legal.length)]!;
  } else if (level === 'normal') {
    const nonWilds = legal.filter((c) => !isWild(c));
    if (nonWilds.length > 0) {
      const sameColor = nonWilds.filter((c) => cardColor(c) === v.currentColor);
      const pool = sameColor.length > 0 ? sameColor : nonWilds;
      pool.sort((a, b) => cardPoints(b) - cardPoints(a) || rng.next() - 0.5);
      chosen = pool[0]!;
    } else {
      const regularWilds = legal.filter((c) => c === 'W');
      chosen = regularWilds.length > 0 ? regularWilds[0]! : legal[0]!;
    }
  } else {
    const counts = countByColor(hand);
    chosen = legal.slice().sort((a, b) => scoreHardCard(v, seat, b, hand, counts, rng) - scoreHardCard(v, seat, a, hand, counts, rng))[0]!;
  }

  const call = pickCall();
  return {
    t: 'play',
    card: chosen,
    color: pickColor(chosen),
    ...(call !== undefined ? { call } : {}),
  };
}
