/**
 * Least Count bots (easy / normal / hard).
 * Bots inspect ONLY `view(s, seat)` — never other players' hidden hands or deck order.
 */
import { isJoker, makeCard, SUITS, type Card } from '../../cards/deck';
import type { BotLevel, Rng, Seat } from '../types';
import {
  canShow,
  cardValue,
  cutRankOf,
  handValue,
  isActiveJoker,
  rankKey,
  view,
  type LCAction,
  type LCSettings,
  type LCState,
  type LCView,
} from './engine';

function groupByRank(hand: readonly Card[]): Map<string, Card[]> {
  const groups = new Map<string, Card[]>();
  for (const c of hand) {
    const r = rankKey(c);
    const list = groups.get(r);
    if (list) list.push(c);
    else groups.set(r, [c]);
  }
  return groups;
}

function nextActiveSeat(from: Seat, eliminated: readonly boolean[]): Seat {
  const n = eliminated.length;
  for (let off = 1; off <= n; off++) {
    const s = (from + off) % n;
    if (!eliminated[s]) return s;
  }
  return from;
}

function avgUnseenValue(v: LCView, myHand: readonly Card[]): number {
  const n = v.names.length;
  const decks = n >= 5 ? 2 : 1;
  const cutRank = cutRankOf(v.cutJoker);
  let totalPts = 0;
  let totalCards = decks * 52 + (v.settings.printedJokers ? decks * 2 : 0);

  for (let r = 1; r <= 13; r++) {
    const sample = makeCard(r, SUITS[0]!);
    const val = cardValue(sample, v.settings, v.cutJoker);
    totalPts += val * 4 * decks;
  }
  if (cutRank) {
    // Cut joker card itself is out of play, already 0 pts; adjust count by 1.
    totalCards -= 1;
  }

  const seen: Card[] = [...myHand, ...v.prevDiscard, ...v.currentDiscard];
  for (let i = 0; i < n; i++) {
    for (const c of v.knownInHand[i] ?? []) seen.push(c);
  }

  let seenPts = 0;
  let seenCount = 0;
  for (const c of seen) {
    seenPts += cardValue(c, v.settings, v.cutJoker);
    seenCount++;
  }
  const remCards = Math.max(1, totalCards - seenCount);
  const remPts = Math.max(0, totalPts - seenPts);
  return remPts / remCards;
}

function estimateOpponents(
  v: LCView,
  seat: Seat,
  baseAvg: number,
  hard: boolean,
): { minEst: number; minRisk: number; exactKnownBeatOrTie: boolean } {
  let minEst = Infinity;
  let minRisk = Infinity;
  let exactKnownBeatOrTie = false;
  const myHand = v.hands[seat] as Card[];
  const myTotal = handValue(myHand, v.settings, v.cutJoker);

  for (let j = 0; j < v.names.length; j++) {
    if (j === seat || v.eliminated[j]) continue;
    const h = v.hands[j]!;
    const count = typeof h === 'number' ? h : h.length;
    const known = v.knownInHand[j] ?? [];
    const knownCount = Math.min(count, known.length);
    let knownPts = 0;
    for (let k = 0; k < knownCount; k++) knownPts += cardValue(known[k]!, v.settings, v.cutJoker);

    if (knownCount === count) {
      // Exact hand is known publicly!
      if (knownPts <= myTotal) exactKnownBeatOrTie = true;
      if (knownPts < minEst) minEst = knownPts;
      if (knownPts < minRisk) minRisk = knownPts;
      continue;
    }

    const unknownCount = count - knownCount;
    const turns = v.turnsPlayed[j] ?? 0;
    const decay = hard ? 0.55 : 0.45;
    const floor = hard ? 3.2 : 3.8;
    let perCard = Math.max(floor, baseAvg - turns * decay);
    if (hard && knownCount > 0) perCard *= 0.9;

    const est = knownPts + unknownCount * perCard;
    const riskPerCard = Math.max(2.0, perCard * (turns >= 2 ? 0.72 : 0.85));
    const risk = knownPts + unknownCount * riskPerCard;

    if (est < minEst) minEst = est;
    if (risk < minRisk) minRisk = risk;
  }

  return { minEst, minRisk, exactKnownBeatOrTie };
}

function chooseBestPickCard(cards: readonly Card[], settings: LCSettings, cutJoker: Card | null): { card: Card; value: number } | null {
  if (cards.length === 0) return null;
  let best = cards[0]!;
  let bestVal = cardValue(best, settings, cutJoker);
  for (let i = 1; i < cards.length; i++) {
    const c = cards[i]!;
    const val = cardValue(c, settings, cutJoker);
    if (val < bestVal) {
      best = c;
      bestVal = val;
    }
  }
  return { card: best, value: bestVal };
}

function easyMove(v: LCView, seat: Seat, rng: Rng): LCAction {
  const hand = v.hands[seat] as Card[];
  if (v.subPhase === 'discard') {
    const total = handValue(hand, v.settings, v.cutJoker);
    if (canShow(v, seat) && (total <= 3 || rng.next() < 0.4)) return { t: 'show' };
    const nonJokers = hand.filter((c) => !isActiveJoker(c, v.cutJoker));
    const pool = nonJokers.length > 0 ? nonJokers : hand;
    const maxVal = Math.max(...pool.map((c) => cardValue(c, v.settings, v.cutJoker)));
    const high = pool.filter((c) => cardValue(c, v.settings, v.cutJoker) >= Math.max(1, maxVal - 3));
    const pickFrom = high.length > 0 ? high : pool;
    const one = pickFrom[rng.int(pickFrom.length)]!;
    // Sometimes notices it can throw the whole set of that rank.
    const set = pool.filter((c) => c[0] === one[0]);
    return { t: 'discard', cards: set.length > 1 && rng.next() < 0.6 ? set : [one] };
  }

  const low = v.prevDiscard.find((c) => cardValue(c, v.settings, v.cutJoker) <= 2);
  if (low && rng.next() < 0.7) return { t: 'pickDiscard', card: low };
  if (v.deck > 0 || v.discardCount > 0) return { t: 'pickDeck' };
  return { t: 'pickDiscard', card: v.prevDiscard[0]! };
}

function normalMove(v: LCView, seat: Seat, rng: Rng): LCAction {
  const hand = v.hands[seat] as Card[];
  if (v.subPhase === 'discard') {
    const myTotal = handValue(hand, v.settings, v.cutJoker);
    if (canShow(v, seat)) {
      const { minEst, exactKnownBeatOrTie } = estimateOpponents(v, seat, 6.4, false);
      const turns = v.turnsPlayed[seat] ?? 0;
      const urgency = Math.max(0, turns - 6) * 0.5;
      if (!exactKnownBeatOrTie && (myTotal <= 3 || myTotal <= minEst - 1.0 + urgency)) return { t: 'show' };
    }

    const groups = groupByRank(hand);
    let bestGroup: Card[] | null = null;
    let bestScore = -1;
    for (const grp of groups.values()) {
      const val = grp.reduce((sum, c) => sum + cardValue(c, v.settings, v.cutJoker), 0);
      if (val === 0) continue;
      // Prefer sets slightly when point value is tied or close.
      const score = val + (grp.length - 1) * 3 + rng.next() * 0.05;
      if (score > bestScore) {
        bestScore = score;
        bestGroup = grp;
      }
    }
    if (!bestGroup) bestGroup = [hand[0]!];
    return { t: 'discard', cards: bestGroup };
  }

  const best = chooseBestPickCard(v.prevDiscard, v.settings, v.cutJoker);
  // Take low cards, and cards that pair with one we hold (the pair can be dumped together next turn: that is
  // how hands shrink below the show limit).
  const pairs = best ? hand.some((c) => c[0] === best.card[0]) : false;
  if (best && (best.value <= 4 || isActiveJoker(best.card, v.cutJoker) || (pairs && best.value <= 8))) {
    return { t: 'pickDiscard', card: best.card };
  }
  if (v.deck > 0 || v.discardCount > 0) return { t: 'pickDeck' };
  return { t: 'pickDiscard', card: best!.card };
}

function hardMove(v: LCView, seat: Seat): LCAction {
  const hand = v.hands[seat] as Card[];
  const avg = avgUnseenValue(v, hand);
  const myTotal = handValue(hand, v.settings, v.cutJoker);

  if (v.subPhase === 'discard') {
    if (canShow(v, seat)) {
      const activeCount = v.eliminated.filter((e) => !e).length;
      const { minEst, minRisk, exactKnownBeatOrTie } = estimateOpponents(v, seat, avg, true);
      if (!exactKnownBeatOrTie) {
        const turns = v.turnsPlayed[seat] ?? 0;
        const urgency = Math.max(0, turns - 6) * 0.5;
        const margin = 2.4 + Math.max(0, activeCount - 2) * 0.7 - urgency;
        const nearElimPenalty = v.settings.elim !== 'off' && v.scores[seat]! + v.settings.penalty >= v.settings.elim ? 1.5 : 0;
        if (myTotal === 0) {
          if (minRisk > 0.5 || turns >= 10) return { t: 'show' };
        } else if (myTotal <= 3 && (minRisk >= myTotal || turns >= 10)) {
          return { t: 'show' };
        } else if (myTotal < minEst - margin - nearElimPenalty) {
          return { t: 'show' };
        } else if (hand.length === 1 && myTotal <= avg - 1.5 && myTotal <= minEst + urgency) {
          return { t: 'show' };
        }
      }
    }

    const nextSeat = nextActiveSeat(seat, v.eliminated);
    const nextKnownRanks = new Set((v.knownInHand[nextSeat] ?? []).map(rankKey));
    const groups = groupByRank(hand);
    const bestPrevPick = chooseBestPickCard(v.prevDiscard, v.settings, v.cutJoker);

    let bestGroup: Card[] | null = null;
    let bestScore = -1e9;
    for (const [rk, grp] of groups.entries()) {
      const pts = grp.reduce((sum, c) => sum + cardValue(c, v.settings, v.cutJoker), 0);
      if (pts === 0) continue;

      // Dumping a set reduces hand size by multiple cards in one turn.
      let score = pts + (grp.length - 1) * 3.0;

      // If we are about to pick a card of this same rank from prevDiscard? No, we pick from prevDiscard
      // after discarding, so if prevDiscard has a low card matching ANOTHER group, keep that other group?
      // Actually keeping low pairs is only useful if prevDiscard has a low match (< avg); don't penalize high sets.
      if (bestPrevPick && rankKey(bestPrevPick.card) === rk && bestPrevPick.value <= 4) {
        score -= 1.5;
      }

      // Avoid feeding the next player a rank they visibly picked up or a very low card if equal.
      if (nextKnownRanks.has(rk)) score -= 2.5;
      if (pts <= 3 && grp.length === 1) score -= 2.0;

      // If dumping a single big card immediately drops us <= showLimit while keeping 2+ turns away is worse,
      // value exact point drop slightly more when near showLimit.
      if (myTotal - pts <= v.settings.showLimit) score += 2.0;

      if (score > bestScore) {
        bestScore = score;
        bestGroup = grp;
      }
    }

    if (!bestGroup) {
      // Only jokers left (total is already 0, maybe first turn of the round): discard a printed joker if any, else 1 card.
      const printed = hand.find((c) => isJoker(c));
      bestGroup = [printed ?? hand[0]!];
    }
    return { t: 'discard', cards: bestGroup };
  }

  // Pick phase: compare best card in prevDiscard against expected deck draw.
  const best = chooseBestPickCard(v.prevDiscard, v.settings, v.cutJoker);
  const deckAvailable = v.deck > 0 || v.discardCount > 0;

  if (best) {
    if (!deckAvailable) return { t: 'pickDiscard', card: best.card };
    const rk = rankKey(best.card);
    const matchesInHand = hand.filter((c) => rankKey(c) === rk).length;
    const reachesShow = myTotal + best.value <= v.settings.showLimit;

    // Always take 0-3 (and <= 3 is strictly low).
    if (best.value <= 3) return { t: 'pickDiscard', card: best.card };
    // Take 4 if it's notably better than an average deck draw or helps reach show / build a set.
    if (best.value <= avg - 1.5) return { t: 'pickDiscard', card: best.card };
    // If it matches a rank we already hold and isn't terribly high, take it to dump the whole set next turn!
    if (matchesInHand >= 1 && best.value <= Math.min(8, avg + 1.0)) return { t: 'pickDiscard', card: best.card };
    if (reachesShow && best.value <= 4) return { t: 'pickDiscard', card: best.card };
  }

  return { t: 'pickDeck' };
}

export function botMove(s: LCState, seat: Seat, level: BotLevel, rng: Rng): LCAction | null {
  const v = view(s, seat);
  if (v.phase !== 'play' || v.turn !== seat || v.eliminated[seat]) return null;
  const hand = v.hands[seat];
  if (!Array.isArray(hand) || hand.length === 0 && v.subPhase === 'discard') return null;

  switch (level) {
    case 'easy':
      return easyMove(v, seat, rng);
    case 'normal':
      return normalMove(v, seat, rng);
    case 'hard':
      // Two hard bots can trade the same cards back and forth forever; after a long round fall back to the simpler
      // strategy, which keeps drawing fresh cards and always converges.
      return (v.turnsPlayed[seat] ?? 0) > 20 ? normalMove(v, seat, rng) : hardMove(v, seat);
  }
}
