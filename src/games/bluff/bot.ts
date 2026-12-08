/**
 * Bluff bots (easy / normal / hard).
 * Strictly uses only information `seat` can legitimately observe: its own hand, public pile count,
 * public lastPlay, public finished list, public cards `seat` played into the pile, and revealed cards.
 */
import type { Card } from '../../cards/deck';
import type { BotLevel, Rng, Seat } from '../types';
import type { BluffAction, BluffState } from './engine';

function groupByRank(hand: readonly Card[]): Map<string, Card[]> {
  const map = new Map<string, Card[]>();
  for (const c of hand) {
    const r = c[0]!;
    let arr = map.get(r);
    if (!arr) {
      arr = [];
      map.set(r, arr);
    }
    arr.push(c);
  }
  return map;
}

/** Minimum copies of `rank` guaranteed to be held by players other than `accused` (for hard bot). */
function guaranteedAccountedFor(s: BluffState, seat: Seat, rank: string, accused: Seat): number {
  let count = 0;
  // My own hand (unless I am accused, which never happens for a caller).
  for (const c of s.hands[seat]!) if (c[0] === rank) count++;
  // Cards I personally played into the current pile (disjoint from lastPlay).
  for (const c of s.ownPileCards[seat]!) if (c[0] === rank) count++;
  // Cards publicly revealed and picked up by other seats (not `seat` and not `accused`).
  for (let p = 0; p < s.names.length; p++) {
    if (p === seat || p === accused) continue;
    const mem = s.publicKnown[p]!;
    if (mem.cards.length === 0) continue;
    const rankHits = mem.cards.filter((c) => c[0] === rank).length;
    // If `p` played `playedSince` cards face-down since picking them up, at most `playedSince` of those could have left.
    count += Math.max(0, rankHits - mem.playedSince);
  }
  return count;
}

/** Any human other than `lastPlay.seat` still active in the game? Give them time to call Bluff. */
function humanCouldCall(s: BluffState): boolean {
  if (!s.windowOpen || !s.lastPlay) return false;
  for (let i = 0; i < s.names.length; i++) {
    if (s.hasHuman[i] && i !== s.lastPlay.seat && !s.finished.includes(i)) return true;
  }
  return false;
}

function decideCall(s: BluffState, seat: Seat, level: BotLevel, rng: Rng): boolean {
  const lp = s.lastPlay;
  if (!lp || !s.windowOpen || lp.seat === seat || s.finished.includes(seat)) return false;

  if (level === 'easy') {
    return rng.next() < 0.15;
  }

  const hand = s.hands[seat]!;
  const totalOfRank = 4 * s.decks;
  const myOfRank = hand.filter((c) => c[0] === lp.rank).length;
  const accusedRemaining = s.hands[lp.seat]!.length;
  const claimCount = lp.cards.length;

  if (level === 'normal') {
    // Provably impossible from own hand alone.
    if (claimCount > totalOfRank - myOfRank) return true;
    // Accused emptied their hand — stop them from winning immediately!
    if (accusedRemaining === 0) return rng.next() < 0.9;
    // Very unlikely given own hand (e.g. holds 3 of that rank and accused claims 2).
    const maxRem = totalOfRank - myOfRank;
    if (claimCount === maxRem && claimCount >= 2) return rng.next() < 0.65;
    if (myOfRank >= 3 * s.decks && claimCount >= 2) return rng.next() < 0.75;
    if (accusedRemaining <= 2) return rng.next() < (s.pile.length <= 6 ? 0.55 : 0.4);
    if (claimCount >= 3 && s.pile.length <= 8) return rng.next() < 0.25;
    return false;
  }

  // Hard bot: track known cards (own hand, own pile cards, revealed pickups).
  const accounted = guaranteedAccountedFor(s, seat, lp.rank, lp.seat);
  const maxPossible = Math.max(0, totalOfRank - accounted);
  if (claimCount > maxPossible) return true; // Provably impossible!
  if (accusedRemaining === 0) return true; // Would win immediately if unchallenged!

  // Players about to go out (1–2 cards left): call aggressively unless claim is easy to make.
  if (accusedRemaining <= 2) {
    if (claimCount >= maxPossible) return true;
    return rng.next() < 0.6;
  }

  // Compute rough combinatoric likelihood across unknown cards.
  const totalDeck = 52 * s.decks;
  const knownCardsCount = hand.length + s.ownPileCards[seat]!.length + s.discarded;
  const unknownPool = Math.max(claimCount, totalDeck - knownCardsCount);
  let pAllTrue = 1;
  for (let i = 0; i < claimCount; i++) {
    pAllTrue *= Math.max(0, maxPossible - i) / Math.max(1, unknownPool - i);
  }
  if (claimCount >= 3 && maxPossible === claimCount && pAllTrue < 0.005) return rng.next() < 0.75;
  if (pAllTrue < 0.002 && s.pile.length <= 10) return rng.next() < 0.5;
  return false;
}

export function botMove(s: BluffState, seat: Seat, level: BotLevel, rng: Rng, now: number): BluffAction | null {
  if (s.over || s.finished.includes(seat)) return null;

  // 1. Evaluate calling Bluff first if challenge window is open.
  if (s.windowOpen && s.lastPlay && s.lastPlay.seat !== seat) {
    if (decideCall(s, seat, level, rng)) return { t: 'call' };
    // Not my turn to play/pass: nothing else to do.
    if (seat !== s.turn) return null;
    // My turn, and a human caller could still call Bluff: give the human a fair reaction window!
    if (humanCouldCall(s)) {
      const accusedEmpty = s.hands[s.lastPlay.seat]!.length === 0;
      const graceMs = accusedEmpty ? s.windowMs : Math.min(2600, s.windowMs * 0.45);
      if (now - s.windowStart < graceMs) return null;
    }
  }

  if (seat !== s.turn) return null;
  const hand = s.hands[seat]!;
  if (hand.length === 0) return null;

  const groups = groupByRank(hand);
  const pickRandom = <T>(xs: readonly T[]): T => xs[rng.int(xs.length)]!;

  // 2. Starting a new round (`declaredRank === null`).
  if (s.declaredRank === null) {
    const ranks = [...groups.keys()];
    if (level === 'easy') {
      const r = pickRandom(ranks);
      const cards = groups.get(r)!.slice(0, s.maxPlay);
      const take = 1 + rng.int(cards.length);
      return { t: 'play', cards: cards.slice(0, take), rank: r };
    }

    // Normal & Hard: choose the largest group.
    const sortedRanks = ranks.slice().sort((a, b) => {
      const diff = groups.get(b)!.length - groups.get(a)!.length;
      if (diff !== 0) return diff;
      return rng.next() - 0.5;
    });
    const bestRank = sortedRanks[0]!;
    const real = groups.get(bestRank)!.slice(0, s.maxPlay);

    // Hard: when pile is empty (start of round) and hand is still sizeable (>= 5 cards),
    // occasionally dump 1 singleton unwanted card alongside a pair/triple? Keep start clean or low risk:
    // Actually starting truthfully with largest group avoids losing lead on a challenge; dumping on small piles
    // when following is safer and avoids throwing away round starter control unless we have >= 7 cards.
    if (level === 'hard' && hand.length >= 7 && real.length < s.maxPlay && rng.next() < 0.25) {
      const singleton = ranks.find((r) => r !== bestRank && groups.get(r)!.length === 1);
      if (singleton) {
        return { t: 'play', cards: [...real, groups.get(singleton)![0]!], rank: bestRank };
      }
    }
    return { t: 'play', cards: real, rank: bestRank };
  }

  // 3. Following an existing declared rank.
  const rank = s.declaredRank;
  const real = groups.get(rank) ?? [];

  if (level === 'easy') {
    if (real.length > 0) {
      const maxK = Math.min(s.maxPlay, real.length);
      const k = 1 + rng.int(maxK);
      return { t: 'play', cards: real.slice(0, k), rank };
    }
    // No matching cards: mostly bluffs with 1 random card, occasionally passes.
    if (s.pile.length > 8 && rng.next() < 0.4) return { t: 'pass' };
    return { t: 'play', cards: [pickRandom(hand)], rank };
  }

  if (level === 'normal') {
    if (real.length > 0) {
      const maxReal = real.slice(0, s.maxPlay);
      // Mix 1 fake card with real ones occasionally when pile is small and holding a singleton.
      if (maxReal.length < s.maxPlay && s.pile.length <= 5 && hand.length >= 4 && rng.next() < 0.3) {
        const fake = hand.find((c) => c[0] !== rank);
        if (fake) return { t: 'play', cards: [...maxReal, fake], rank };
      }
      return { t: 'play', cards: maxReal, rank };
    }
    // No matching cards: bluff 1 card if pile is small, else pass.
    if (s.pile.length <= 3 && hand.length >= 2 && rng.next() < 0.4) {
      return { t: 'play', cards: [pickRandom(hand)], rank };
    }
    return { t: 'pass' };
  }

  // Hard bot:
  // If we have matching cards, play all of them (up to maxPlay).
  // Also dump 1 unwanted singleton as a bluff when the pile is small (low risk) and hand >= 5.
  if (real.length > 0) {
    const maxReal = real.slice(0, s.maxPlay);
    if (maxReal.length < s.maxPlay && s.pile.length <= 2 && hand.length >= 5 && rng.next() < 0.35) {
      const singletonRank = [...groups.keys()].find((r) => r !== rank && groups.get(r)!.length === 1);
      if (singletonRank) {
        return { t: 'play', cards: [...maxReal, groups.get(singletonRank)![0]!], rank };
      }
    }
    return { t: 'play', cards: maxReal, rank };
  }

  // No matching cards: dump 1 unwanted singleton when pile is tiny (<= 2 cards, low risk).
  // Avoid bluffing if an opponent has very few cards or if pile is large, unless we'd otherwise let them win?
  // Note: passing when someone else has 0 cards? They'd already finish when we pass; if we bluff with 1 card on a small pile, we might shed a singleton cheaply.
  if (s.pile.length <= 2 && hand.length >= 4 && rng.next() < 0.45) {
    const singletonRank = [...groups.keys()].find((r) => groups.get(r)!.length === 1);
    const dumpCard = singletonRank ? groups.get(singletonRank)![0]! : pickRandom(hand);
    return { t: 'play', cards: [dumpCard], rank };
  }

  return { t: 'pass' };
}
