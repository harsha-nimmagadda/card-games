import { rankOf, type Card } from '../../cards/deck';
import type { BotLevel, Rng, Seat } from '../types';
import { modeConfig, takenOpen, type IRAction, type IRView } from './engine';
import { CARD_TYPES, cardsMissing, cardType } from './distance';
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

function shouldTakeOpen(hand: readonly Card[], openCard: Card, wildRank: string): boolean {
  if (isWildJoker(openCard, wildRank)) return true;

  const baseG = bestGrouping(hand, wildRank);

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
  }
  return false;
}

// Weights of the hard bot, tuned with seeded matches. A card less to find always comes first (PER_CARD outweighs the rest).
const PER_CARD = 100;
const PER_CHANCE = 60;
const PER_POINT = 1;
const THROW_JOKER = 60;
/** Taking the open card shows the others what you collect, so it must clearly help. */
const TAKE_GAIN = 20;
/** With three or more players in the deal, a first hand lacking this many cards loses more on average than the drop costs. */
const DROP_LACKING = 4;

/** Reads a hand for the hard bot: only from its own cards, the open pile and what players took from it. */
class Reader {
  private readonly unseen = new Uint8Array(CARD_TYPES);
  private total = 0;

  constructor(
    hand: readonly Card[],
    openPile: readonly Card[],
    taken: readonly Card[],
    private readonly wildRank: string,
    packs: number,
  ) {
    this.unseen.fill(packs);
    for (const c of [...hand, ...openPile, ...taken]) {
      const k = cardType(c);
      if (this.unseen[k]! > 0) this.unseen[k]!--;
    }
    for (const n of this.unseen) this.total += n;
  }

  /** Lower is better: a kept hand of 13. */
  cost(hand: readonly Card[]): number {
    const { count, helps } = cardsMissing(hand, this.wildRank, true);
    let live = 0;
    for (let k = 0; k < CARD_TYPES; k++) if (helps![k]) live += this.unseen[k]!;
    return count * PER_CARD - (live / Math.max(1, this.total)) * PER_CHANCE + bestGrouping(hand, this.wildRank).points * PER_POINT;
  }
}

function shouldDrop(v: IRView, hand: readonly Card[], seat: Seat): boolean {
  if (v.hasDrawn[seat]) return false; // a later drop costs twice as much
  if (v.names.filter((_, i) => !v.eliminated[i] && !v.dropped[i]).length <= 2) return false;
  const { poolLimit, firstDrop } = modeConfig(v.mode);
  if (poolLimit !== null && v.scores[seat]! + firstDrop >= poolLimit) return false;
  return cardsMissing(hand, v.wildRank).count >= DROP_LACKING;
}

function hardMove(v: IRView, hand: readonly Card[], openPile: readonly Card[], lastOpenPick: readonly (Card | null)[], seat: Seat): IRAction {
  const { wildRank } = v;
  // Cards others took from the open pile are gone too, until they turn up there again.
  const taken = lastOpenPick.filter((c, i): c is Card => c !== null && i !== seat && !openPile.includes(c));
  const packs = v.eliminated.filter((e) => !e).length <= 2 ? 1 : 2;
  const reader = new Reader(hand, openPile, [...taken, v.wildCard], wildRank, packs);
  const next = nextActiveSeat(v, seat);
  const nextPicked = next === seat ? null : lastOpenPick[next]!;

  /** The best card to throw from 14, never `keep`. */
  const bestThrow = (cards: readonly Card[], keep: Card | null): { card: Card; cost: number } => {
    const options = [...new Set(cards)]
      .filter((c) => c !== keep)
      .map((card) => {
        const rest = removeOne(cards, card);
        return { card, rest, count: cardsMissing(rest, wildRank).count };
      });
    const low = Math.min(...options.map((o) => o.count));
    let best = { card: options[0]!.card, cost: Infinity };
    for (const { card, rest, count } of options) {
      if (count > low) continue;
      const cost = reader.cost(rest) + neighbourDanger(card, nextPicked, wildRank) + (isWildJoker(card, wildRank) ? THROW_JOKER : 0);
      if (cost < best.cost) best = { card, cost };
    }
    return best;
  };

  if (v.drawn) return { t: 'discard', card: bestThrow(hand, takenOpen(v)).card };
  if (shouldDrop(v, hand, seat)) return { t: 'drop' };
  if (v.deck === 0 && v.openCount <= 1) return { t: 'drawOpen' };
  if (v.open !== null && !v.openLocked) {
    if (isWildJoker(v.open, wildRank)) return { t: 'drawOpen' };
    if (bestThrow([...hand, v.open], v.open).cost <= reader.cost(hand) - TAKE_GAIN) return { t: 'drawOpen' };
  }
  return { t: 'drawDeck' };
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

  if (level === 'hard') {
    const done = v.drawn ? findDeclaration(hand, wildRank, takenOpen(v)) : null;
    return done ? { t: 'declare', discard: done.discard, groups: done.groups } : hardMove(v, hand, publicOpenPile, lastOpenPick, seat);
  }

  // Before drawing.
  if (!v.drawn) {
    const canDrawDeck = v.deck > 0 || v.openCount > 1;
    const canTakeOpen = v.open !== null && !v.openLocked;
    // Now and then it leaves the pile alone, so bots can never pass the same cards back and forth for ever.
    if (level !== 'easy' && canTakeOpen && rng.next() >= 0.02 && shouldTakeOpen(hand, v.open!, wildRank)) {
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

    const score = g.points * 1000 + g.rawPoints * 20 + vg.rawPoints * 6 - dPts * 0.6 + rng.next() * 0.05;

    if (score < bestScore) {
      bestScore = score;
      bestDiscard = d;
    }
  }

  return { t: 'discard', card: bestDiscard };
}
