/**
 * Spades bots (easy / normal / hard).
 * Bots operate strictly on SpadesView (their own hand + public table info), never seeing hidden hands.
 */
import { rankHigh, suitOf, SUITS, type Card, type Suit } from '../../cards/deck';
import type { BotLevel, Rng, Seat } from '../types';
import { beats, legalCards, partnerOf, suitIndex, teamOf, type SpadesAction, type SpadesView, type TrickCard } from './engine';

const RANKS_HIGH = [2, 3, 4, 5, 6, 7, 8, 9, 10, 11, 12, 13, 14] as const;

function groupBySuit(cards: readonly Card[]): Record<Suit, Card[]> {
  const out: Record<Suit, Card[]> = { S: [], H: [], D: [], C: [] };
  for (const c of cards) out[suitOf(c)!].push(c);
  for (const s of SUITS) out[s].sort((a, b) => rankHigh(a) - rankHigh(b));
  return out;
}

function currentWinning(trick: readonly TrickCard[]): TrickCard {
  const lead = suitOf(trick[0]!.card)!;
  let best = trick[0]!;
  for (let i = 1; i < trick.length; i++) {
    if (beats(trick[i]!.card, best.card, lead)) best = trick[i]!;
  }
  return best;
}

function lowestCard(cards: readonly Card[]): Card {
  return cards.slice().sort((a, b) => {
    const sa = suitOf(a) === 'S' ? 1 : 0;
    const sb = suitOf(b) === 'S' ? 1 : 0;
    return sa - sb || rankHigh(a) - rankHigh(b);
  })[0]!;
}

function lowestRank(cards: readonly Card[]): Card {
  return cards.slice().sort((a, b) => rankHigh(a) - rankHigh(b))[0]!;
}

function highestRank(cards: readonly Card[]): Card {
  return cards.slice().sort((a, b) => rankHigh(b) - rankHigh(a))[0]!;
}

// ---------------------------------------------------------------- bidding

function estimateTricks(hand: readonly Card[], v: SpadesView, seat: Seat): number {
  const bySuit = groupBySuit(hand);
  let tricks = 0;

  // Spades
  const sp = bySuit.S;
  const spRanks = new Set(sp.map(rankHigh));
  if (spRanks.has(14)) tricks += 1;
  if (spRanks.has(13)) tricks += sp.length >= 2 ? 0.95 : 0.45;
  if (spRanks.has(12)) tricks += sp.length >= 3 ? 0.8 : sp.length === 2 ? 0.35 : 0.1;
  if (sp.length >= 4) tricks += (sp.length - 3) * 0.75;

  // Side suits
  let shortValue = 0;
  for (const s of ['H', 'D', 'C'] as const) {
    const cards = bySuit[s];
    const ranks = new Set(cards.map(rankHigh));
    if (ranks.has(14)) tricks += cards.length <= 5 ? 1 : 0.85;
    if (ranks.has(13)) tricks += cards.length >= 2 && cards.length <= 4 ? 0.85 : cards.length >= 5 ? 0.6 : 0.2;
    if (ranks.has(12) && cards.length >= 3) tricks += 0.4;
    if (cards.length === 0) shortValue += 0.75;
    else if (cards.length === 1) shortValue += 0.4;
  }
  const spareSpades = Math.max(0, sp.length - (spRanks.has(14) ? 1 : 0) - (spRanks.has(13) ? 1 : 0));
  tricks += Math.min(shortValue, spareSpades * 0.85);

  const bid = Math.round(tricks);
  const partnerBid = v.bids[partnerOf(seat)];
  const maxReasonable = partnerBid !== null && partnerBid > 0 ? Math.max(1, 13 - partnerBid + 1) : 13;
  return Math.max(1, Math.min(maxReasonable, Math.min(13, bid)));
}

function chooseBid(hand: readonly Card[], v: SpadesView, seat: Seat, level: BotLevel, rng: Rng): number {
  if (level === 'easy') {
    // Roughly right, and one off now and then.
    return Math.max(1, Math.min(13, estimateTricks(hand, v, seat) + (rng.next() < 0.5 ? rng.int(3) - 1 : 0)));
  }
  if (level === 'normal') {
    return estimateTricks(hand, v, seat);
  }
  return hardBid(hand, v, seat, rng);
}

// ---------------------------------------------------------------- play

function normalPlay(legal: readonly Card[], v: SpadesView, seat: Seat): Card {
  const partner = partnerOf(seat);
  const bySuit = groupBySuit(legal);

  if (v.trick.length === 0) {
    // Cash a side-suit Ace if legal
    for (const s of ['H', 'D', 'C'] as const) {
      const top = bySuit[s][bySuit[s].length - 1];
      if (top && rankHigh(top) === 14) return top;
    }
    // Lead low from shortest non-spade suit
    const nonSpadeSuits = (['H', 'D', 'C'] as const).filter((s) => bySuit[s].length > 0);
    if (nonSpadeSuits.length > 0) {
      nonSpadeSuits.sort((a, b) => bySuit[a].length - bySuit[b].length);
      return bySuit[nonSpadeSuits[0]!][0]!;
    }
    return lowestRank(legal);
  }

  const leadSuit = suitOf(v.trick[0]!.card)!;
  const best = currentWinning(v.trick);
  const winning = legal.filter((c) => beats(c, best.card, leadSuit));

  // Bid made: every further trick is only a bag, so get rid of high cards under somebody else's.
  const pair = [seat, partner].filter((i) => v.bids[i]! > 0);
  if (pair.reduce((a, i) => a + v.tricksWon[i]! - v.bids[i]!, 0) >= 0) {
    const losing = legal.filter((c) => !winning.includes(c));
    if (losing.length > 0) return highestRank(losing);
  }

  // Duck when partner is winning (if 4th seat, or partner has a strong winner)
  if (best.seat === partner && (v.trick.length === 3 || rankHigh(best.card) >= 12 || suitOf(best.card) === 'S')) {
    return lowestCard(legal);
  }

  if (winning.length > 0) {
    // Win cheaply (following suit with lowest winner, or cutting with lowest winning spade)
    return lowestRank(winning);
  }

  // Cannot win: shed lowest non-spade
  return lowestCard(legal);
}

// ---------------------------------------------------------------- hard: imagine the hidden hands and play them out

/** Tuned over seeded matches. */
const HARD = { deals: 80, bidDeals: 160, bag: 9 };

/** Cards as numbers: suit * 13 + (rank - 2), suits in SUITS order (spades first). A hand is four 13-bit masks. */
const num = (c: Card): number => suitIndex(suitOf(c)!) * 13 + rankHigh(c) - 2;
const top = (m: number): number => 31 - Math.clz32(m);
const low = (m: number): number => 31 - Math.clz32(m & -m);
const above = (rank: number): number => 0x1fff & ~((2 << rank) - 1);

/** Small fast generator for the many imagined deals, seeded from the match's own one. */
function quick(seed: number): () => number {
  let a = seed | 1;
  return () => {
    a ^= a << 13;
    a ^= a >>> 17;
    a ^= a << 5;
    return (a >>> 0) / 4294967296;
  };
}

interface Table {
  /** hands[seat * 4 + suit] */
  hands: Int32Array;
  won: number[];
  bids: number[];
  /** Tricks each team still wants; 99 while bidding: everybody tries to win. */
  goal: [number, number];
  broken: boolean;
  leadSuit: number;
  bestSuit: number;
  bestRank: number;
  bestSeat: number;
  count: number;
  turn: number;
  left: number;
}

const teamTricks = (t: Table, team: number): number => (t.bids[team] ? t.won[team]! : 0) + (t.bids[team + 2] ? t.won[team + 2]! : 0);

/** How everybody is imagined to play. */
function policy(t: Table, seat: number, rnd: () => number): number {
  const h = t.hands;
  const b = seat * 4;
  const partner = (seat + 2) % 4;
  const nil = t.bids[seat] === 0 && t.won[seat] === 0;
  const partnerNil = t.bids[partner] === 0 && t.won[partner] === 0;
  const team = seat % 2;
  const need = t.goal[team]! - teamTricks(t, team);
  const theirs = t.goal[1 - team]! - teamTricks(t, 1 - team);
  // Win tricks for our own bid, or to keep the others from theirs while that is close.
  const wants = need > 0 || (theirs > 0 && theirs >= t.left - 1);
  const spades = h[b]!;
  if (t.count === 0) {
    const side = h[b + 1]! || h[b + 2]! || h[b + 3]!;
    let best = -1;
    let bestV = -1e9;
    for (let s = 0; s < 4; s++) {
      const own = h[b + s]!;
      if (!own || (s === 0 && side && !t.broken)) continue;
      const all = h[s]! | h[4 + s]! | h[8 + s]! | h[12 + s]!;
      const boss = top(own) === top(all);
      const l = (seat + 1) % 4;
      const r = (seat + 3) % 4;
      const ruffed = s !== 0 && ((!h[l * 4 + s] && h[l * 4]) || (!h[r * 4 + s] && h[r * 4]));
      let card = low(own);
      let v = 6 - card - (s === 0 ? 5 : 0);
      if (!nil && (wants || partnerNil) && boss && !ruffed) {
        card = top(own);
        v = 30 + card - (s === 0 ? 12 : 0);
      }
      v += rnd() * 3;
      if (v > bestV) {
        bestV = v;
        best = s * 13 + card;
      }
    }
    return best;
  }
  const foe = t.bestSeat % 2 !== team;
  /** A nil bidder of theirs is about to take this trick: let them. */
  const gift = foe && t.bids[t.bestSeat] === 0 && t.won[t.bestSeat] === 0;
  const own = h[b + t.leadSuit]!;
  if (own) {
    const s = t.leadSuit * 13;
    const over = t.bestSuit === t.leadSuit ? own & above(t.bestRank) : 0;
    const under = own & ~over;
    if (nil) return s + (under ? top(under) : t.count === 3 ? top(own) : low(own));
    if (!foe && partnerNil) return s + (over ? low(over) : low(own));
    if (gift) return s + (under ? top(under) : low(own));
    const all = h[t.leadSuit]! | h[4 + t.leadSuit]! | h[8 + t.leadSuit]! | h[12 + t.leadSuit]!;
    if (!wants) return s + (under ? top(under) : t.count === 3 ? top(own) : low(own));
    if (!foe && (t.count === 3 || t.bestSuit !== t.leadSuit || t.bestRank >= 10 || t.bestRank > top(all))) return s + low(own);
    if (!over) return s + low(own);
    if (t.count === 3) return s + low(over);
    if (top(over) === top(all)) return s + top(over);
    return s + (t.count === 2 ? top(over) : low(own));
  }
  const ruff = t.bestSuit === 0 ? spades & above(t.bestRank) : spades;
  if (nil) {
    const safe = t.bestSuit === 0 ? spades & ~above(t.bestRank) : 0;
    if (safe) return top(safe);
  } else if (ruff && !gift && ((foe && wants) || (!foe && partnerNil))) return low(ruff);
  let best = -1;
  let bestV = -1e9;
  for (let s = 1; s < 4; s++) {
    const m = h[b + s]!;
    if (!m) continue;
    const r = nil || !wants ? top(m) : low(m);
    const v = (nil || !wants ? r : -r) + rnd();
    if (v > bestV) {
      bestV = v;
      best = s * 13 + r;
    }
  }
  return best >= 0 ? best : low(spades);
}

function put(t: Table, seat: number, card: number): void {
  const suit = (card / 13) | 0;
  const rank = card % 13;
  t.hands[seat * 4 + suit]! &= ~(1 << rank);
  if (suit === 0) t.broken = true;
  if (t.count === 0) t.leadSuit = suit;
  if (t.count === 0 || (suit === t.bestSuit ? rank > t.bestRank : suit === 0)) {
    t.bestSuit = suit;
    t.bestRank = rank;
    t.bestSeat = seat;
  }
  t.count++;
  if (t.count === 4) {
    t.won[t.bestSeat]!++;
    t.left--;
    t.count = 0;
    t.turn = t.bestSeat;
  } else t.turn = (seat + 1) % 4;
}

function playOut(t: Table, rnd: () => number): void {
  while (t.left > 0) put(t, t.turn, policy(t, t.turn, rnd));
}

/** Points of a team for the finished hand; a bag costs what it will on average cost later. */
function worth(t: Table, team: number, bags: number, penalty: boolean): number {
  let v = 0;
  let extra = 0;
  for (const s of [team, team + 2])
    if (t.bids[s] === 0) {
      v += t.won[s] ? -100 : 100;
      extra += t.won[s]!;
    }
  const goal = t.goal[team]!;
  const got = teamTricks(t, team);
  if (goal > 0) v += got >= goal ? goal * 10 + got - goal : -goal * 10;
  if (goal > 0 && got > goal) extra += got - goal;
  if (penalty) v -= extra * HARD.bag + (bags + extra >= 10 ? 30 : 0);
  return v;
}

/** Deals the unseen cards to the others: right counts, no suit somebody has shown to be out of, few high spades for a nil. */
function imagine(unseen: readonly number[], counts: readonly number[], v: SpadesView, mine: Int32Array, me: number, rnd: () => number): Int32Array {
  for (let attempt = 0; ; attempt++) {
    const strict = attempt < 12;
    const hands = new Int32Array(16);
    hands.set(mine, me * 4);
    const room = counts.slice();
    const can = (i: number, s: number): boolean => i !== me && !(strict && v.voids[i]![s]);
    const deck = unseen.map((c) => {
      const s = (c / 13) | 0;
      let k = rnd() * 0.99;
      for (let i = 0; i < 4; i++) if (can(i, s)) k++;
      return { c, k: s === 0 && c >= 9 ? k - 0.6 : k };
    });
    deck.sort((a, b) => a.k - b.k);
    let ok = true;
    for (const { c } of deck) {
      const s = (c / 13) | 0;
      const weigh = (i: number): number => (!can(i, s) || room[i]! <= 0 ? 0 : room[i]! * (v.bids[i] === 0 && ((s === 0 && c >= 9) || c % 13 === 12) ? 0.12 : 1));
      const total = weigh(0) + weigh(1) + weigh(2) + weigh(3);
      if (total <= 0) {
        // After enough tries take what fits: a card without a place is simply out of the game.
        if (!strict) continue;
        ok = false;
        break;
      }
      let pick = rnd() * total;
      let to = -1;
      for (let i = 0; i < 4; i++) {
        const w = weigh(i);
        if (!w) continue;
        to = i;
        pick -= w;
        if (pick < 0) break;
      }
      hands[to * 4 + s]! |= 1 << c % 13;
      room[to]!--;
    }
    if (ok) return hands;
  }
}

const masks = (cards: readonly Card[]): Int32Array => {
  const m = new Int32Array(4);
  for (const c of cards) m[(num(c) / 13) | 0]! |= 1 << num(c) % 13;
  return m;
};
const ALL = SUITS.flatMap((_, s) => RANKS_HIGH.map((r) => s * 13 + r - 2));

function setUp(v: SpadesView, seat: Seat, hand: readonly Card[], rng: Rng) {
  const rnd = quick(1 + rng.int(2147483000));
  const seen = new Set([...v.playedCards, ...hand].map(num));
  const unseen = ALL.filter((c) => !seen.has(c));
  const counts = v.hands.map((h, i) => (i === seat ? 0 : typeof h === 'number' ? h : h.length));
  const mine = masks(hand);
  return { rnd, deal: () => imagine(unseen, counts, v, mine, seat, rnd) };
}

function hardPlay(hand: readonly Card[], legal: readonly Card[], v: SpadesView, seat: Seat, rng: Rng): Card {
  const { rnd, deal } = setUp(v, seat, hand, rng);
  const bids = v.bids.map((b) => b ?? 3);
  const goal: [number, number] = [bids[0]! + bids[2]!, bids[1]! + bids[3]!];
  const win = v.trick.length ? currentWinning(v.trick) : null;
  const base = {
    bids,
    goal,
    broken: v.spadesBroken,
    leadSuit: v.trick.length ? suitIndex(suitOf(v.trick[0]!.card)!) : 0,
    bestSuit: win ? suitIndex(suitOf(win.card)!) : 0,
    bestRank: win ? rankHigh(win.card) - 2 : 0,
    bestSeat: win ? win.seat : 0,
    count: v.trick.length,
    turn: seat,
    left: hand.length,
  };
  const us = teamOf(seat);
  const value = legal.map(() => 0);
  for (let d = 0; d < HARD.deals; d++) {
    const hands = deal();
    legal.forEach((c, i) => {
      const t: Table = { ...base, hands: hands.slice(), won: v.tricksWon.slice() };
      put(t, seat, num(c));
      playOut(t, rnd);
      value[i]! += worth(t, us, v.teamBags[us], v.settings.bagsPenalty) - worth(t, 1 - us, v.teamBags[1 - us]!, v.settings.bagsPenalty);
    });
  }
  return legal[value.indexOf(Math.max(...value))]!;
}

function hardBid(hand: readonly Card[], v: SpadesView, seat: Seat, rng: Rng): number {
  const { rnd, deal } = setUp(v, seat, hand, rng);
  const mate = v.bids[partnerOf(seat)] ?? null;
  const first = (v.dealer + 1) % 4;
  const table = (hands: Int32Array, own: number): Table => {
    const bids = v.bids.map((b, i) => (i === seat ? own : (b ?? 3)));
    return { hands, bids, won: [0, 0, 0, 0], goal: [99, 99], broken: false, leadSuit: 0, bestSuit: 0, bestRank: 0, bestSeat: 0, count: 0, turn: first, left: 13 };
  };
  const got: number[] = [];
  let clean = 0;
  for (let d = 0; d < HARD.bidDeals; d++) {
    const hands = deal();
    const t = table(hands.slice(), 3);
    playOut(t, rnd);
    // With a partner who has bid, what counts is what the two of us take beyond that bid.
    const own = t.won[seat]!;
    got.push(mate ? (own + (own + t.won[partnerOf(seat)]! - mate)) / 2 : own);
    if (v.settings.nil) {
      const n = table(hands, 0);
      playOut(n, rnd);
      if (n.won[seat] === 0) clean++;
    }
  }
  let best = 1;
  let bestV = -Infinity;
  for (let n = 1; n <= 13; n++) {
    let sum = 0;
    for (const x of got) {
      sum += x >= n ? n * 10 - Math.floor(x - n) * (v.settings.bagsPenalty ? HARD.bag - 1 : -1) : -n * 10 - (mate ? mate * 5 : 15);
    }
    if (sum > bestV) {
      bestV = sum;
      best = n;
    }
  }
  if (v.settings.nil && mate !== 0) {
    const p = clean / HARD.bidDeals;
    if (200 * p - 100 > bestV / HARD.bidDeals) return 0;
  }
  return best;
}

export function botMove(v: SpadesView, seat: Seat, level: BotLevel, rng: Rng): SpadesAction | null {
  if (v.phase === 'handOver' || v.phase === 'trickDone' || v.phase === 'over') return null;
  if (v.turn !== seat) return null;

  const myHand = v.hands[seat];
  if (!Array.isArray(myHand) || myHand.length === 0) return null;

  if (v.phase === 'bid') {
    return { t: 'bid', n: chooseBid(myHand, v, seat, level, rng) };
  }

  if (v.phase === 'play') {
    const legal = legalCards(myHand, v.trick, v.spadesBroken);
    if (legal.length === 0) return null;
    if (level === 'easy') {
      return { t: 'play', card: rng.next() < 0.22 ? legal[rng.int(legal.length)]! : normalPlay(legal, v, seat) };
    }
    if (level === 'normal') {
      return { t: 'play', card: normalPlay(legal, v, seat) };
    }
    return { t: 'play', card: hardPlay(myHand, legal, v, seat, rng) };
  }

  return null;
}
