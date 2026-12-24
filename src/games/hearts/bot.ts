/**
 * Hearts bots (easy / normal / hard).
 * Bots only ever see `HeartsView` (never other hands or the deck order).
 */
import { makeDeck, rankHigh, SUITS, suitOf, type Card } from '../../cards/deck';
import type { BotLevel, Rng, Seat } from '../types';
import { legalPlays, passTarget, type HeartsAction, type HeartsView, type TrickPlay } from './engine';

const ALL_CARDS = makeDeck();

function cardPoints(c: Card): number {
  if (c === 'QS') return 13;
  return suitOf(c) === 'H' ? 1 : 0;
}

function trickPoints(trick: readonly TrickPlay[]): number {
  return trick.reduce((sum, p) => sum + cardPoints(p.card), 0);
}

function currentWinner(trick: readonly TrickPlay[]): TrickPlay | null {
  if (trick.length === 0) return null;
  const leadSuit = suitOf(trick[0]!.card);
  let best = trick[0]!;
  for (let i = 1; i < trick.length; i++) {
    const p = trick[i]!;
    if (suitOf(p.card) === leadSuit && rankHigh(p.card) > rankHigh(best.card)) {
      best = p;
    }
  }
  return best;
}

function sortAsc(cards: readonly Card[]): Card[] {
  return cards.slice().sort((a, b) => rankHigh(a) - rankHigh(b));
}

function sortDesc(cards: readonly Card[]): Card[] {
  return cards.slice().sort((a, b) => rankHigh(b) - rankHigh(a));
}

// ---------------------------------------------------------------- passing

function choosePassEasy(hand: readonly Card[], rng: Rng): Card[] {
  const pool = hand.slice();
  const out: Card[] = [];
  for (let i = 0; i < 3; i++) {
    const idx = rng.int(pool.length);
    out.push(pool.splice(idx, 1)[0]!);
  }
  return out;
}

function choosePassNormal(hand: readonly Card[]): Card[] {
  const score = (c: Card): number => {
    if (c === 'QS') return 100;
    if (c === 'AS') return 95;
    if (c === 'KS') return 90;
    const s = suitOf(c);
    const r = rankHigh(c);
    if (s === 'H') return 60 + r * 2;
    return r * 2;
  };
  return hand
    .slice()
    .sort((a, b) => score(b) - score(a))
    .slice(0, 3);
}

// ---------------------------------------------------------------- normal play

function playNormal(v: HeartsView, legal: readonly Card[]): Card {
  if (v.trick.length === 0) {
    // Lead lowest non-QS card, avoiding high spades when possible.
    const nonQS = legal.filter((c) => c !== 'QS');
    const pool = nonQS.length > 0 ? nonQS : legal;
    const safeSpades = pool.filter((c) => !(suitOf(c) === 'S' && rankHigh(c) >= 12));
    return sortAsc(safeSpades.length > 0 ? safeSpades : pool)[0]!;
  }

  const leadSuit = suitOf(v.trick[0]!.card)!;
  const following = suitOf(legal[0]!) === leadSuit;

  if (following) {
    const win = currentWinner(v.trick)!;
    const under = legal.filter((c) => rankHigh(c) < rankHigh(win.card));
    if (under.length > 0) {
      // Duck with the highest card under the current winner.
      return sortDesc(under)[0]!;
    }
    const nonQS = legal.filter((c) => c !== 'QS');
    const pool = nonQS.length > 0 ? nonQS : legal;
    // Last to play on a clean trick: dump our highest card safely.
    if (v.trick.length === 3 && trickPoints(v.trick) === 0) {
      return sortDesc(pool)[0]!;
    }
    return sortAsc(pool)[0]!;
  }

  // Void in lead suit: dump QS, then high hearts, then highest card.
  if (legal.includes('QS')) return 'QS';
  const spadesHi = legal.filter((c) => c === 'AS' || c === 'KS');
  if (spadesHi.length > 0) return sortDesc(spadesHi)[0]!;
  const hearts = legal.filter((c) => suitOf(c) === 'H');
  if (hearts.length > 0) return sortDesc(hearts)[0]!;
  return sortDesc(legal)[0]!;
}

// ---------------------------------------------------------------- hard: imagine the hidden hands and play them out

/** Tuned over seeded matches. */
export const HARD = { deals: 90, passDeals: 60, passPool: 7 };

/** Cards as numbers: suit * 13 + (rank - 2), suits in SUITS order. A hand is four 13-bit masks. */
const S_ = 0;
const H_ = 1;
const QUEEN = 10;
const num = (c: Card): number => SUITS.indexOf(suitOf(c)!) * 13 + rankHigh(c) - 2;
const top = (m: number): number => 31 - Math.clz32(m);
const low = (m: number): number => 31 - Math.clz32(m & -m);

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
  points: Int32Array;
  queenOut: boolean;
  broken: boolean;
  first: boolean;
  noPointsFirst: boolean;
  /** Trick so far. */
  leadSuit: number;
  bestRank: number;
  bestSeat: number;
  count: number;
  worth: number;
  turn: number;
}

function legalMask(t: Table, seat: number, suit: number): number {
  const h = t.hands;
  const b = seat * 4;
  const own = h[b + suit]!;
  if (!own) return 0;
  if (t.count > 0) {
    const follow = h[b + t.leadSuit]!;
    if (follow) return suit === t.leadSuit ? own : 0;
    if (t.first && t.noPointsFirst) {
      const clean = h[b]! & ~(1 << QUEEN) || h[b + 2]! || h[b + 3]!;
      if (clean) return suit === H_ ? 0 : suit === S_ ? own & ~(1 << QUEEN) : own;
    }
    return own;
  }
  if (suit === H_ && !t.broken && (h[b]! || h[b + 2]! || h[b + 3]!)) return 0;
  return own;
}

/** How everybody is imagined to play. `shoot`: this seat tries to win every trick. */
function policy(t: Table, seat: number, shoot: boolean, rnd: () => number): number {
  const b = seat * 4;
  if (t.count === 0) {
    let best = -1;
    let bestV = 1e9;
    for (let s = 0; s < 4; s++) {
      const m = legalMask(t, seat, s);
      if (!m) continue;
      let r = shoot ? top(m) : low(m);
      if (!shoot && s === S_ && r === QUEEN && m & (m - 1)) r = low(m & (m - 1));
      let v = shoot ? -r : r;
      if (!shoot) {
        if (s === S_ && !t.queenOut) v += r >= QUEEN ? 20 : -2;
        if (s === H_) v += 1;
      }
      v += rnd() * 2;
      if (v < bestV) {
        bestV = v;
        best = s * 13 + r;
      }
    }
    return best;
  }
  const own = t.hands[b + t.leadSuit]!;
  if (own) {
    const over = own & ~((2 << t.bestRank) - 1);
    const under = own & ((1 << t.bestRank) - 1);
    if (shoot) return t.leadSuit * 13 + (over ? top(over) : low(own));
    if (under) {
      if (t.leadSuit === S_ && under & (1 << QUEEN)) return QUEEN;
      return t.leadSuit * 13 + top(under);
    }
    const spare = t.leadSuit === S_ && own !== 1 << QUEEN ? own & ~(1 << QUEEN) : own;
    if (t.count === 3) return t.leadSuit * 13 + top(spare);
    return t.leadSuit * 13 + low(spare);
  }
  const spades = legalMask(t, seat, S_);
  const hearts = legalMask(t, seat, H_);
  const others = [legalMask(t, seat, 2), legalMask(t, seat, 3)];
  if (shoot) {
    let best = -1;
    let r0 = 99;
    for (let s = 0; s < 4; s++) {
      const m = legalMask(t, seat, s);
      if (m && low(m) + (s === H_ || (s === S_ && low(m) === QUEEN) ? 20 : 0) < r0) {
        r0 = low(m) + (s === H_ || (s === S_ && low(m) === QUEEN) ? 20 : 0);
        best = s * 13 + low(m);
      }
    }
    return best;
  }
  // Somebody has every point so far: do not complete the set for them.
  const rich = t.points[t.bestSeat]!;
  const danger = rich >= 14 && rich === t.points[0]! + t.points[1]! + t.points[2]! + t.points[3]!;
  if (!danger || (!others[0] && !others[1] && !(spades & ~(1 << QUEEN)))) {
    if (spades & (1 << QUEEN)) return QUEEN;
    if (!t.queenOut && spades >> (QUEEN + 1)) return top(spades);
    if (hearts) return H_ * 13 + top(hearts);
  }
  let best = -1;
  let r0 = -1;
  for (let s = 0; s < 4; s++) {
    const m = s === S_ ? spades & ~(1 << QUEEN) : s === H_ ? 0 : others[s - 2]!;
    if (m && top(m) > r0) {
      r0 = top(m);
      best = s * 13 + r0;
    }
  }
  if (best >= 0) return best;
  return spades ? top(spades) : H_ * 13 + top(hearts);
}

function put(t: Table, seat: number, card: number): void {
  const suit = (card / 13) | 0;
  const rank = card % 13;
  t.hands[seat * 4 + suit]! &= ~(1 << rank);
  if (t.count === 0) {
    t.leadSuit = suit;
    t.bestRank = rank;
    t.bestSeat = seat;
    t.worth = 0;
  } else if (suit === t.leadSuit && rank > t.bestRank) {
    t.bestRank = rank;
    t.bestSeat = seat;
  }
  if (suit === H_) {
    t.worth++;
    t.broken = true;
  } else if (card === QUEEN) {
    t.worth += 13;
    t.queenOut = true;
    t.broken = true;
  }
  t.count++;
  if (t.count === 4) {
    t.points[t.bestSeat]! += t.worth;
    t.count = 0;
    t.first = false;
    t.turn = t.bestSeat;
  } else t.turn = (seat + 1) % 4;
}

/** Plays the hand out. Result for `me`: my points minus the average of the others (lower is better). */
function finish(t: Table, me: number, shoot: boolean, rnd: () => number): number {
  const h = t.hands;
  for (;;) {
    const b = t.turn * 4;
    if (!(h[b]! | h[b + 1]! | h[b + 2]! | h[b + 3]!)) break;
    const left = 26 - t.points[0]! - t.points[1]! - t.points[2]! - t.points[3]!;
    if (left === 0 && t.count === 0) break;
    put(t, t.turn, policy(t, t.turn, shoot && t.turn === me, rnd));
  }
  const p = t.points;
  for (let i = 0; i < 4; i++) if (p[i] === 26) return i === me ? -26 : 26 - 52 / 3;
  return p[me]! - (p[0]! + p[1]! + p[2]! + p[3]! - p[me]!) / 3;
}

/** Deals the unseen cards to the other seats: right counts, nobody holds a suit they have shown to be out of. */
function imagine(unseen: number[], counts: number[], banned: boolean[], fixed: { seat: number; card: number }[], mine: Int32Array, me: number, rnd: () => number): Int32Array {
  for (let attempt = 0; ; attempt++) {
    const hands = new Int32Array(16);
    hands.set(mine, me * 4);
    const room = counts.slice();
    for (const f of fixed) {
      hands[f.seat * 4 + ((f.card / 13) | 0)]! |= 1 << f.card % 13;
      room[f.seat]!--;
    }
    // Suits that fewer players can hold go first.
    const deck = unseen.map((c) => {
      const s = (c / 13) | 0;
      let can = 0;
      for (let i = 0; i < 4; i++) if (i !== me && !banned[i * 4 + s]) can++;
      return { c, k: can + rnd() * 0.99 };
    });
    deck.sort((a, b) => a.k - b.k);
    let ok = true;
    for (const { c } of deck) {
      const s = (c / 13) | 0;
      let total = 0;
      for (let i = 0; i < 4; i++) if (i !== me && (!banned[i * 4 + s] || attempt > 15)) total += room[i]!;
      if (total <= 0) {
        // After enough tries take what fits: a card without a place is simply out of the game.
        if (attempt > 16) continue;
        ok = false;
        break;
      }
      let pick = rnd() * total;
      let to = -1;
      for (let i = 0; i < 4; i++) {
        if (i === me || (banned[i * 4 + s] && attempt <= 15) || room[i]! <= 0) continue;
        to = i;
        pick -= room[i]!;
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

function playHard(v: HeartsView, seat: Seat, hand: readonly Card[], legal: readonly Card[], rng: Rng): Card {
  const rnd = quick(1 + rng.int(2147483000));
  const seen = new Set<Card>([...v.played, ...hand]);
  // The cards I passed are still with whoever got them, until they are played.
  const fixed = v.passDir !== 'none' && v.myPassed ? v.myPassed.filter((c) => !seen.has(c)).map((c) => ({ seat: passTarget(seat, v.passDir), card: num(c) })) : [];
  const sure = new Set(fixed.map((f) => f.card));
  const unseen = ALL_CARDS.filter((c) => !seen.has(c)).map(num).filter((c) => !sure.has(c));
  const counts = v.hands.map((h, i) => (i === seat ? 0 : typeof h === 'number' ? h : h.length));
  const banned = Array.from({ length: 16 }, (_, k) => v.voids[k >> 2]!.includes(SUITS[k & 3]!));
  const points = v.heartsTaken.map((h, i) => h + (v.qsTakenBy === i ? 13 : 0));
  const mine = masks(hand);
  const lead = v.trick[0] ? num(v.trick[0].card) : 0;
  const win = currentWinner(v.trick);
  const base = {
    queenOut: v.played.includes('QS'),
    broken: v.heartsBroken,
    first: v.trickNum === 0,
    noPointsFirst: v.settings.noPointsFirstTrick,
    leadSuit: (lead / 13) | 0,
    bestRank: win ? num(win.card) % 13 : 0,
    bestSeat: win ? win.seat : 0,
    count: v.trick.length,
    worth: trickPoints(v.trick),
    turn: seat,
  };
  // Taking everything is only worth a thought while nobody else has a point and the hand is strong.
  const highs = hand.filter((c) => rankHigh(c) >= 12).length;
  const tryMoon = points.every((p, i) => i === seat || p === 0) && (points[seat]! >= 8 || highs * 2 >= hand.length - 1 || highs >= 6);
  const moves = legal.map(num);
  const cost = moves.map(() => 0);
  const moon = moves.map(() => 0);
  for (let d = 0; d < HARD.deals; d++) {
    const hands = imagine(unseen, counts, banned, fixed, mine, seat, rnd);
    for (let i = 0; i < moves.length; i++) {
      for (const shoot of tryMoon ? [false, true] : [false]) {
        const t: Table = { ...base, hands: hands.slice(), points: Int32Array.from(points) };
        put(t, seat, moves[i]!);
        (shoot ? moon : cost)[i]! += finish(t, seat, shoot, rnd);
      }
    }
  }
  let best = 0;
  let bestV = Infinity;
  moves.forEach((_, i) => {
    const value = tryMoon ? Math.min(cost[i]!, moon[i]!) : cost[i]!;
    if (value < bestV) {
      bestV = value;
      best = i;
    }
  });
  return legal[best]!;
}

/** Tries the most promising threes over imagined deals, where everybody else passes their worst cards. */
function passHard(v: HeartsView, seat: Seat, hand: readonly Card[], rng: Rng): Card[] {
  const rnd = quick(1 + rng.int(2147483000));
  const length = (c: Card) => hand.filter((k) => suitOf(k) === suitOf(c)).length;
  const lowSpades = hand.filter((c) => suitOf(c) === 'S' && rankHigh(c) < 12).length;
  const weight = (c: Card): number => {
    const r = rankHigh(c);
    if (suitOf(c) === 'S') return r >= 12 ? 40 - lowSpades * 5 : 0;
    return r * 1.6 + (suitOf(c) === 'H' ? 5 : 0) + (length(c) <= 3 ? 8 - length(c) * 2 : 0);
  };
  const pool = hand.slice().sort((a, b) => weight(b) - weight(a)).slice(0, HARD.passPool);
  const options: Card[][] = [];
  for (let a = 0; a < pool.length; a++) for (let b = a + 1; b < pool.length; b++) for (let c = b + 1; c < pool.length; c++) options.push([pool[a]!, pool[b]!, pool[c]!]);
  const unseen = ALL_CARDS.filter((c) => !hand.includes(c)).map(num);
  const none = new Array<boolean>(16).fill(false);
  const counts = [0, 1, 2, 3].map((i) => (i === seat ? 0 : 13));
  const mine = masks(hand);
  const cost = options.map(() => 0);
  const worst = (h: Int32Array, i: number): number[] => {
    const cards: { c: number; w: number }[] = [];
    for (let s = 0; s < 4; s++) for (let r = 0; r < 13; r++) if (h[i * 4 + s]! & (1 << r)) cards.push({ c: s * 13 + r, w: s === S_ ? (r >= QUEEN ? 60 + r : 0) : r * 2 + (s === H_ ? 6 : 0) });
    return cards.sort((a, b) => b.w - a.w).slice(0, 3).map((k) => k.c);
  };
  for (let d = 0; d < HARD.passDeals; d++) {
    const dealt = imagine(unseen, counts, none, [], mine, seat, rnd);
    const passes = [0, 1, 2, 3].map((i) => (i === seat ? [] : worst(dealt, i)));
    options.forEach((opt, k) => {
      const hands = dealt.slice();
      const all = passes.map((p, i) => (i === seat ? opt.map(num) : p));
      all.forEach((p, i) => p.forEach((c) => (hands[i * 4 + ((c / 13) | 0)]! &= ~(1 << c % 13))));
      all.forEach((p, i) => p.forEach((c) => (hands[passTarget(i, v.passDir) * 4 + ((c / 13) | 0)]! |= 1 << c % 13)));
      const first = [0, 1, 2, 3].find((i) => hands[i * 4 + 3]! & 1)!;
      const t: Table = { hands, points: new Int32Array(4), queenOut: false, broken: false, first: true, noPointsFirst: v.settings.noPointsFirstTrick, leadSuit: 3, bestRank: 0, bestSeat: 0, count: 0, worth: 0, turn: first };
      put(t, first, 39);
      cost[k]! += finish(t, seat, false, rnd);
    });
  }
  return options[cost.indexOf(Math.min(...cost))]!;
}

export function botMove(v: HeartsView, seat: Seat, level: BotLevel, rng: Rng): HeartsAction | null {
  if (v.phase === 'trickDone' || v.phase === 'handOver' || v.phase === 'over') return null;

  const hand = v.hands[seat];
  if (!Array.isArray(hand) || hand.length === 0) return null;

  if (v.phase === 'pass') {
    if (v.passReady[seat]) return null;
    const cards =
      level === 'easy'
        ? choosePassEasy(hand, rng)
        : level === 'normal'
          ? choosePassNormal(hand)
          : passHard(v, seat, hand, rng);
    return { t: 'pass', cards };
  }

  const legal = legalPlays(hand, v.trick, v.trickNum, v.heartsBroken, v.settings);
  if (legal.length === 0) return null;
  if (legal.length === 1) return { t: 'play', card: legal[0]! };

  const card =
    level === 'easy'
      ? rng.next() < 0.5
        ? legal[rng.int(legal.length)]!
        : playNormal(v, legal)
      : level === 'normal'
        ? playNormal(v, legal)
        : playHard(v, seat, hand, legal, rng);

  return { t: 'play', card };
}
