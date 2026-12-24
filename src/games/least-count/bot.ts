/**
 * Least Count bots (easy / normal / hard).
 * Bots inspect ONLY `view(s, seat)` — never other players' hidden hands or deck order.
 */
import { makeCard, SUITS, type Card } from '../../cards/deck';
import type { BotLevel, Rng, Seat } from '../types';
import {
  canShow,
  cardValue,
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
    if (canShow(v, seat) && (total <= 5 || rng.next() < 0.5)) return { t: 'show' };
    const nonJokers = hand.filter((c) => !isActiveJoker(c, v.cutJoker));
    const pool = nonJokers.length > 0 ? nonJokers : hand;
    const maxVal = Math.max(...pool.map((c) => cardValue(c, v.settings, v.cutJoker)));
    const high = pool.filter((c) => cardValue(c, v.settings, v.cutJoker) >= Math.max(1, maxVal - 3));
    const pickFrom = high.length > 0 ? high : pool;
    const one = pickFrom[rng.int(pickFrom.length)]!;
    // Sometimes notices it can throw the whole set of that rank.
    const set = pool.filter((c) => c[0] === one[0]);
    return { t: 'discard', cards: set.length > 1 && rng.next() < 0.85 ? set : [one] };
  }

  const low = v.prevDiscard.find((c) => cardValue(c, v.settings, v.cutJoker) <= 3 || hand.some((k) => k[0] === c[0] && cardValue(c, v.settings, v.cutJoker) <= 7));
  if (low && rng.next() < 0.8) return { t: 'pickDiscard', card: low };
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

/** Hard bot's judgement, tuned by search over seeded matches. */
export const HARD = {
  /** How much a group costs for every extra turn it stays. */
  next: 4,
  card: 1.2,
  /** Care about what the next player can take. */
  feed: 0.5,
  /** Extra cards a rival is imagined to have chosen from, per turn. */
  keep: 1.2,
  /** Call Show from this chance of being lowest, a little less every turn after the fifth. */
  sure: 0.7,
  wait: 0.03,
  samples: 160,
};

/** Every rank not visible to this seat, with how many are left: [value, rank, count]. */
function unseenRanks(v: LCView, hand: readonly Card[]): { rank: string; value: number; n: number }[] {
  const decks = v.names.length >= 5 ? 2 : 1;
  const left = new Map<string, number>();
  for (let r = 1; r <= 13; r++) left.set(makeCard(r, SUITS[0]!)[0]!, 4 * decks);
  if (v.settings.printedJokers) left.set('X', 2 * decks);
  const seen = [...hand, ...v.prevDiscard, ...v.currentDiscard, ...v.knownInHand.flatMap((k, i) => (Array.isArray(v.hands[i]) ? [] : k))];
  if (v.cutJoker) seen.push(v.cutJoker);
  for (const c of seen) left.set(rankKey(c), Math.max(0, (left.get(rankKey(c)) ?? 0) - 1));
  return [...left].filter(([, n]) => n > 0).map(([rank, n]) => ({ rank, n, value: cardValue((rank === 'X' ? 'X1' : `${rank}S`) as Card, v.settings, v.cutJoker) }));
}

/**
 * How heavy a hand is, counted in throws: one rank leaves per turn, heaviest first, so the second group stays one turn longer
 * than the first, the third two turns, and so on. Pairs come out light without a special rule.
 */
function weight(ranks: Map<string, { value: number; n: number }>): number {
  const groups: number[] = [];
  let cards = 0;
  for (const { value, n } of ranks.values()) {
    groups.push(value * n);
    cards += n;
  }
  groups.sort((a, b) => b - a);
  let sum = HARD.card * cards;
  groups.forEach((g, i) => (sum += g * (1 + HARD.next * i)));
  return sum;
}

function hardMove(v: LCView, seat: Seat, rng: Rng): LCAction {
  const hand = v.hands[seat] as Card[];
  const unseen = unseenRanks(v, hand);
  const pool = unseen.reduce((a, r) => a + r.n, 0);
  const tally = (cards: readonly Card[]) => {
    const m = new Map<string, { value: number; n: number }>();
    for (const c of cards) {
      const e = m.get(rankKey(c));
      if (e) e.n++;
      else m.set(rankKey(c), { value: cardValue(c, v.settings, v.cutJoker), n: 1 });
    }
    return m;
  };
  const withCard = (m: Map<string, { value: number; n: number }>, rank: string, value: number): number => {
    const e = m.get(rank);
    if (e) e.n++;
    else m.set(rank, { value, n: 1 });
    const out = weight(m);
    if (e) e.n--;
    else m.delete(rank);
    return out;
  };
  const deckWeight = (m: Map<string, { value: number; n: number }>): number => unseen.reduce((a, r) => a + r.n * withCard(m, r.rank, r.value), 0) / Math.max(1, pool);
  const deckLeft = v.deck > 0 || v.discardCount > 0;

  if (v.subPhase === 'pick') {
    const m = tally(hand);
    let best: Card | null = null;
    let bestW = deckLeft ? deckWeight(m) : Infinity;
    for (const c of v.prevDiscard) {
      const w = withCard(m, rankKey(c), cardValue(c, v.settings, v.cutJoker));
      if (w < bestW) {
        bestW = w;
        best = c;
      }
    }
    return best ? { t: 'pickDiscard', card: best } : { t: 'pickDeck' };
  }

  if (canShow(v, seat)) {
    const p = chanceLowest(v, seat, handValue(hand, v.settings, v.cutJoker), unseen, rng);
    const turns = v.turnsPlayed[seat] ?? 0;
    if (p >= HARD.sure - Math.max(0, turns - 5) * HARD.wait) return { t: 'show' };
  }

  const next = nextActiveSeat(seat, v.eliminated);
  const nextKnown = new Set((v.knownInHand[next] ?? []).map(rankKey));
  const groups = groupByRank(hand);
  const avg = unseen.reduce((a, r) => a + r.n * r.value, 0) / Math.max(1, pool);
  let bestCards: Card[] = [hand[0]!];
  let bestScore = Infinity;
  for (const [rank, grp] of groups) {
    const m = tally(hand.filter((c) => rankKey(c) !== rank));
    let w = deckLeft ? deckWeight(m) : Infinity;
    for (const c of v.prevDiscard) w = Math.min(w, withCard(m, rankKey(c), cardValue(c, v.settings, v.cutJoker)));
    // What the next player may take.
    const value = cardValue(grp[0]!, v.settings, v.cutJoker);
    w += HARD.feed * (Math.max(0, avg - value) + (nextKnown.has(rank) ? 3 : 0));
    if (w < bestScore) {
      bestScore = w;
      bestCards = grp;
    }
  }
  return { t: 'discard', cards: bestCards };
}

/**
 * Chance that my total is strictly the lowest. Hidden hands are imagined from the cards nobody has shown: each player has had
 * some turns to throw high cards, so they get extra cards and keep the low ones.
 */
function chanceLowest(v: LCView, seat: Seat, total: number, unseen: { value: number; n: number }[], rng: Rng): number {
  const rivals = v.names.map((_, i) => i).filter((i) => i !== seat && !v.eliminated[i]);
  const pool = unseen.flatMap((r) => Array.from({ length: r.n }, () => r.value));
  const info = rivals.map((i) => {
    const h = v.hands[i]!;
    const count = typeof h === 'number' ? h : h.length;
    const known = (v.knownInHand[i] ?? []).slice(0, count);
    return { sure: known.reduce((a, c) => a + cardValue(c, v.settings, v.cutJoker), 0), hidden: count - known.length, extra: Math.min(12, (v.turnsPlayed[i] ?? 0) * HARD.keep) };
  });
  let good = 0;
  for (let k = 0; k < HARD.samples; k++) {
    let ok = true;
    for (const r of info) {
      const more = Math.floor(r.extra) + (rng.next() < r.extra % 1 ? 1 : 0);
      const got: number[] = [];
      for (let i = 0; i < r.hidden + more; i++) got.push(pool.length ? pool[rng.int(pool.length)]! : 5);
      got.sort((a, b) => a - b);
      let sum = r.sure;
      for (let i = 0; i < r.hidden; i++) sum += got[i]!;
      if (sum <= total) {
        ok = false;
        break;
      }
    }
    if (ok) good++;
  }
  return good / HARD.samples;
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
      // Two careful bots could wait for each other forever; after a long round fall back to the simpler strategy.
      return (v.turnsPlayed[seat] ?? 0) > 20 ? normalMove(v, seat, rng) : hardMove(v, seat, rng);
  }
}
