import { isJoker, makeCard, rankHigh, rankOf, SUITS, type Card, type Suit } from '../../cards/deck';
import type { BotLevel, Rng, Seat } from '../types';
import { takenOpen, type IRAction, type IRView } from './engine';
import { bestGrouping, cardPoints, isWildJoker, validateDeclaration, visualGrouping } from './melds';

function removeOne(hand: readonly Card[], card: Card): Card[] {
  const i = hand.indexOf(card);
  if (i < 0) return hand.slice();
  const out = hand.slice();
  out.splice(i, 1);
  return out;
}

/** Check if a 14-card hand can discard 1 card (not `locked`) and make a valid 13-card declaration. */
export function findDeclaration(hand: readonly Card[], wildRank: string, locked: Card | null = null): { discard: Card; groups: Card[][] } | null {
  if (hand.length !== 14) return null;
  const g14 = bestGrouping(hand, wildRank);
  const [only] = g14.deadwood;
  if (g14.deadwood.length === 1 && only !== locked && validateDeclaration(g14.groups, wildRank)) {
    return { discard: only!, groups: g14.groups };
  }
  // All 14 cards fit in melds, or the one spare card may not be thrown: try every other card, dearest first.
  if (g14.deadwood.length === 0 || (g14.deadwood.length === 1 && only === locked)) {
    const seen = new Set<Card>();
    const cands = hand.slice().sort((a, b) => cardPoints(b, wildRank) - cardPoints(a, wildRank));
    for (const d of cands) {
      if (d === locked || seen.has(d)) continue;
      seen.add(d);
      const rem = removeOne(hand, d);
      const g13 = bestGrouping(rem, wildRank);
      if (g13.deadwood.length === 0 && validateDeclaration(g13.groups, wildRank)) {
        return { discard: d, groups: g13.groups };
      }
    }
  }
  return null;
}

/** Count how many copies of each card are publicly visible (own hand + open pile + wild card). */
function buildGoneCounts(hand: readonly Card[], publicOpenPile: readonly Card[], wildCard: Card): Map<Card, number> {
  const gone = new Map<Card, number>();
  const add = (c: Card) => gone.set(c, (gone.get(c) ?? 0) + 1);
  for (const c of hand) add(c);
  for (const c of publicOpenPile) add(c);
  add(wildCard);
  return gone;
}

/** Score live 2-card draws in `deadwood` (sequence connectors & pair sets whose outs are not all dead). */
function liveDrawValue(deadwood: readonly Card[], gone: Map<Card, number>, totalCopies: number, wildRank: string): { pureDraws: number; bonus: number } {
  const naturals = deadwood.filter((c) => !isWildJoker(c, wildRank));
  let pureDraws = 0;
  let bonus = 0;

  const isLive = (c: Card) => (gone.get(c) ?? 0) < totalCopies;

  // Same-suit sequence draws (gap 1 or 2).
  const bySuit = new Map<Suit, Card[]>();
  for (const c of naturals) {
    const s = c[1] as Suit;
    const arr = bySuit.get(s);
    if (arr) arr.push(c);
    else bySuit.set(s, [c]);
  }
  for (const [suit, list] of bySuit) {
    for (let i = 0; i < list.length; i++) {
      for (let j = i + 1; j < list.length; j++) {
        const a = list[i]!;
        const b = list[j]!;
        const r1 = rankOf(a);
        const r2 = rankOf(b);
        if (r1 === r2) continue;

        const checkGap = (lo: number, hi: number) => {
          const diff = hi - lo;
          if (diff === 1) {
            const outs: Card[] = [];
            if (lo > 1) outs.push(makeCard(lo - 1, suit));
            if (hi < 13) outs.push(makeCard(hi + 1, suit));
            else if (hi === 13) outs.push(makeCard(1, suit)); // Q-K waiting for A
            if (outs.some(isLive)) {
              pureDraws++;
              bonus += 10;
            }
          } else if (diff === 2) {
            const mid = makeCard(lo + 1, suit);
            if (isLive(mid)) {
              pureDraws++;
              bonus += 7;
            }
          }
        };

        checkGap(Math.min(r1, r2), Math.max(r1, r2));
        if (r1 === 1 || r2 === 1) {
          const h1 = rankHigh(a);
          const h2 = rankHigh(b);
          checkGap(Math.min(h1, h2), Math.max(h1, h2));
        }
      }
    }
  }

  // Pair set draws (same rank, different suits).
  const byRank = new Map<string, Suit[]>();
  for (const c of naturals) {
    const arr = byRank.get(c[0]!);
    if (arr) {
      if (!arr.includes(c[1] as Suit)) arr.push(c[1] as Suit);
    } else {
      byRank.set(c[0]!, [c[1] as Suit]);
    }
  }
  for (const [r, suits] of byRank) {
    if (suits.length >= 2) {
      const missingSuits = SUITS.filter((s) => !suits.includes(s));
      const rankNum = rankOf(r + 'S');
      if (missingSuits.some((s) => isLive(makeCard(rankNum, s)))) {
        bonus += 5;
      }
    }
  }

  return { pureDraws, bonus };
}

function nextActiveSeat(v: IRView, from: Seat): Seat {
  const n = v.names.length;
  for (let off = 1; off <= n; off++) {
    const s = (from + off) % n;
    if (!v.dropped[s] && !v.eliminated[s]) return s;
  }
  return from;
}

function neighbourDanger(discard: Card, picked: Card | null, wildRank: string): number {
  if (!picked || isWildJoker(picked, wildRank) || isWildJoker(discard, wildRank)) return 0;
  if (discard[0] === picked[0]) return 12;
  if (discard[1] === picked[1]) {
    const r1 = rankOf(discard);
    const r2 = rankOf(picked);
    if (Math.abs(r1 - r2) <= 2) return 14;
    if ((r1 === 1 && r2 >= 12) || (r2 === 1 && r1 >= 12)) return 14;
  }
  return 0;
}

function shouldTakeOpen(hand: readonly Card[], openCard: Card, wildRank: string, level: BotLevel): boolean {
  if (isWildJoker(openCard, wildRank)) return true;

  const baseG = bestGrouping(hand, wildRank);
  const baseVis = visualGrouping(hand, wildRank);

  const seen = new Set<Card>();
  for (const d of hand) {
    if (seen.has(d)) continue;
    seen.add(d);
    // Don't take an open card just to discard an identical card.
    if (d === openCard) continue;

    const cand = [...removeOne(hand, d), openCard];
    const g = bestGrouping(cand, wildRank);
    if (g.deadwood.length === 0 && validateDeclaration(g.groups, wildRank)) return true;
    if (g.points < baseG.points) return true;
    if (g.points === baseG.points && g.rawPoints < baseG.rawPoints) return true;

    if (level === 'hard') {
      const vg = visualGrouping(cand, wildRank);
      if (vg.rawPoints <= baseVis.rawPoints - 4) return true;
    }
  }
  return false;
}

export function botMove(
  v: IRView,
  publicOpenPile: readonly Card[],
  lastOpenPick: readonly (Card | null)[],
  seat: Seat,
  level: BotLevel,
  rng: Rng,
): IRAction | null {
  if (v.phase === 'dealOver' || v.phase === 'over') return null;
  if (v.phase !== 'play' || v.turn !== seat) return null;

  const rawHand = v.hands[seat];
  if (!Array.isArray(rawHand)) return null;
  const hand = rawHand;
  const wildRank = v.wildRank;

  // Before drawing.
  if (!v.drawn) {
    if (level === 'hard' && !v.hasDrawn[seat]) {
      const jokers = hand.filter((c) => isWildJoker(c, wildRank)).length;
      const g = bestGrouping(hand, wildRank);
      const hasPure = g.groups.length > 0;
      if (jokers === 0 && !hasPure) {
        const totalCopies = v.eliminated.filter((e) => !e).length <= 2 ? 1 : 2;
        const gone = buildGoneCounts(hand, publicOpenPile, v.wildCard);
        const { pureDraws } = liveDrawValue(hand, gone, totalCopies, wildRank);
        if (g.rawPoints >= 66 && pureDraws <= 1) {
          return { t: 'drop' };
        }
      }
    }

    const canDrawDeck = v.deck > 0 || v.openCount > 1;
    const canTakeOpen = v.open !== null && !v.openLocked;
    if (level !== 'easy' && canTakeOpen && shouldTakeOpen(hand, v.open!, wildRank, level)) {
      return { t: 'drawOpen' };
    }
    return canDrawDeck ? { t: 'drawDeck' } : { t: 'drawOpen' };
  }

  // After drawing (14 cards): check for declaration first.
  const locked = takenOpen(v);
  const decl = findDeclaration(hand, wildRank, locked);
  if (decl) {
    return { t: 'declare', discard: decl.discard, groups: decl.groups };
  }

  // Choose discard.
  const throwable = hand.filter((c) => c !== locked);
  const nonJokers = throwable.filter((c) => !isWildJoker(c, wildRank));
  const pool = nonJokers.length > 0 ? nonJokers : throwable;

  if (level === 'easy') {
    const g = bestGrouping(hand, wildRank);
    const dwNonJokers = g.deadwood.filter((c) => c !== locked && !isWildJoker(c, wildRank));
    const easyPool = dwNonJokers.length > 0 ? dwNonJokers : pool;
    const high = easyPool.filter((c) => cardPoints(c, wildRank) >= 7);
    const pickFrom = high.length > 0 ? high : easyPool;
    return { t: 'discard', card: pickFrom[rng.int(pickFrom.length)]! };
  }

  const totalCopies = v.eliminated.filter((e) => !e).length <= 2 ? 1 : 2;
  const gone = level === 'hard' ? buildGoneCounts(hand, publicOpenPile, v.wildCard) : null;
  const nextSeat = level === 'hard' ? nextActiveSeat(v, seat) : seat;
  const nextPicked = level === 'hard' && nextSeat !== seat ? (lastOpenPick[nextSeat] ?? null) : null;

  let bestDiscard = pool[0]!;
  let bestScore = Infinity;
  const seen = new Set<Card>();

  for (const d of pool) {
    if (seen.has(d)) continue;
    seen.add(d);
    const rem = removeOne(hand, d);
    const g = bestGrouping(rem, wildRank);
    const vg = visualGrouping(rem, wildRank);
    const dPts = cardPoints(d, wildRank);

    let score = g.points * 1000 + g.rawPoints * 20 + vg.rawPoints * 6 - dPts * 0.6 + rng.next() * 0.05;

    if (level === 'hard' && gone) {
      const { bonus } = liveDrawValue(vg.deadwood, gone, totalCopies, wildRank);
      score -= bonus;
      score += neighbourDanger(d, nextPicked, wildRank);
      if (isJoker(d)) score += 1000;
    }

    if (score < bestScore) {
      bestScore = score;
      bestDiscard = d;
    }
  }

  return { t: 'discard', card: bestDiscard };
}
