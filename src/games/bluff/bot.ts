/**
 * Bluff bots. They only use what `seat` may know: its own hand, the cards it put on the pile itself, hand sizes, the
 * claims, and cards everybody saw when a claim was called.
 *
 * Each bot makes up its mind about a claim once (the decision comes from the claim's number, not from fresh dice), however
 * often the runner asks. Normal goes by its own hand; Hard weighs how likely a lie is against what the pile would cost.
 */
import type { Card } from '../../cards/deck';
import { makeRng } from '../rng';
import type { BotLevel, Rng, Seat } from '../types';
import type { BluffAction, BluffState } from './engine';

function groupByRank(hand: readonly Card[]): Map<string, Card[]> {
  const map = new Map<string, Card[]>();
  for (const c of hand) {
    const arr = map.get(c[0]!);
    if (arr) arr.push(c);
    else map.set(c[0]!, [c]);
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
    if (s.hasHuman[i] && i !== s.lastPlay.seat && !s.finished.includes(i) && !s.accepted.includes(i)) return true;
  }
  return false;
}

/** Hard's settings, measured against tables of Normals. */
const B = {
  /** How often openers lie, and others with claims of 1, 2, 3 and more cards. */
  openLie: 0.12,
  lie: [0.45, 0.3, 0.25, 0.2],
  /** How often one opponent doubts such a claim. */
  doubt: [0.06, 0.09, 0.17, 0.22],
  /** The race to an empty hand: worth of the lead in cards, softness and steepness. */
  tempo: 1.5,
  soft: 2,
  power: 1.6,
  /** A card from the pile hurts a little less than one in hand: it often makes pairs. */
  weight: 0.75,
  /** Each different rank in hand costs this much on top. */
  kinds: 0.35,
  shy: 0.004,
  noise: 0.006,
};

/** What a bot can tell about the open claim. */
interface Claim {
  seat: Seat;
  count: number;
  rank: string;
  /** Cards the claimant has left. */
  left: number;
  opened: boolean;
}

/** Chance that a hand of `size` out of `pool` unseen cards holds exactly k of the `copies` that are out there. */
function chance(k: number, size: number, pool: number, copies: number): number {
  if (k > copies || k > size || size - k > pool - copies) return 0;
  let p = 1;
  // C(copies,k) * C(pool-copies,size-k) / C(pool,size), multiplied out in a safe order
  for (let i = 0; i < k; i++) p *= ((copies - i) * (size - i)) / ((i + 1) * (pool - i));
  for (let i = 0; i < copies - k; i++) p *= Math.max(0, pool - size - i) / (pool - k - i);
  return Math.min(1, p);
}

/** Chance that the claim is a lie. `free`: copies of the rank not accounted for elsewhere. */
function lieChance(c: Claim, free: number, pool: number): number {
  if (c.count > free) return 1;
  const size = Math.min(pool, c.left + c.count);
  let has = 0;
  for (let k = c.count; k <= Math.min(free, size); k++) has += chance(k, size, pool, free);
  // Openers pick their own rank, so they seldom need to lie. Others lie when they have nothing, or slip one in.
  const lie = c.opened ? B.openLie * (c.count > 2 ? 1.6 : 1) : B.lie[Math.min(c.count, 4) - 1]! * (1 - 0.6 * has);
  return lie / (lie + (c.opened ? Math.max(has, 0.45) : has));
}

/** How good the table looks for `me`: my share of the race to an empty hand. */
function race(sizes: readonly number[], active: readonly Seat[], me: Seat, starter: Seat): number {
  let mine = 0;
  let sum = 0;
  for (const s of active) {
    const h = Math.max(0, sizes[s]! - (s === starter ? B.tempo : 0));
    const w = 1 / Math.pow(h + B.soft, B.power);
    sum += w;
    if (s === me) mine = w;
  }
  return sum > 0 ? mine / sum : 0;
}

const active = (s: BluffState): Seat[] => s.names.map((_, i) => i).filter((i) => !s.finished.includes(i));

function hardCall(s: BluffState, seat: Seat, rng: Rng): boolean {
  const lp = s.lastPlay!;
  const sizes = s.hands.map((h) => h.length);
  const c: Claim = { seat: lp.seat, count: lp.cards.length, rank: lp.rank, left: sizes[lp.seat]!, opened: s.pile.length === lp.cards.length };
  const free = 4 * s.decks - guaranteedAccountedFor(s, seat, c.rank, c.seat);
  const pool = 52 * s.decks - sizes[seat]! - s.ownPileCards[seat]!.length;
  const lie = lieChance(c, free, pool);
  if (lie >= 1) return true;
  const seats = active(s);
  const P = s.pile.length;
  const take = (who: Seat) => sizes.map((n, i) => (i === who ? n + P * B.weight : n));
  const good = race(take(c.seat), seats, seat, seat);
  const bad = c.left === 0 ? 0 : race(take(seat), seats, seat, c.seat);
  // Unless somebody else calls, a player without cards has won.
  const stay = c.left === 0 ? (seats.length > 2 ? 0.05 : 0) : race(sizes, seats, seat, -1);
  return lie * good + (1 - lie) * bad > stay + (rng.next() - 0.5) * 0.02 + B.shy;
}

function decideCall(s: BluffState, seat: Seat, level: BotLevel, rng: Rng): boolean {
  const lp = s.lastPlay;
  if (!lp || !s.windowOpen || lp.seat === seat || s.finished.includes(seat)) return false;
  if (level === 'easy') return rng.next() < 0.12;
  if (level === 'hard') return hardCall(s, seat, rng);
  const mine = s.hands[seat]!.filter((c) => c[0] === lp.rank).length;
  const others = 4 * s.decks - mine;
  const count = lp.cards.length;
  if (count > others) return true;
  if (s.hands[lp.seat]!.length === 0) return rng.next() < 0.8;
  if (count >= 2 && count === others) return rng.next() < 0.65;
  if (count >= 2 && mine >= 3 * s.decks) return rng.next() < 0.6;
  return rng.next() < (count >= 3 ? 0.14 : 0.03);
}

/** How likely somebody calls a claim of `count` cards of `rank` by `seat`, who would keep `left`. */
function callChance(s: BluffState, seat: Seat, rank: string, count: number, left: number): number {
  const total = 4 * s.decks;
  const mine = s.hands[seat]!.filter((c) => c[0] === rank).length;
  const sizes = s.hands.map((h) => h.length);
  const free = Math.max(0, total - mine - s.ownPileCards[seat]!.filter((c) => c[0] === rank).length);
  const pool = 52 * s.decks - sizes[seat]! - s.ownPileCards[seat]!.length;
  const pile = s.pile.length + count;
  let quiet = 1;
  for (const o of active(s)) {
    if (o === seat) continue;
    // They know better if they hold too many of that rank themselves.
    let sure = 0;
    for (let k = Math.max(0, total - count + 1); k <= free; k++) sure += chance(k, Math.min(pool, sizes[o]!), pool, free);
    let doubt = left === 0 ? 0.75 : (B.doubt[Math.min(count, 4) - 1]! + (left <= 2 ? 0.15 : 0)) * Math.min(1.5, 7 / (pile + 2));
    if (s.declaredRank === null) doubt *= 0.6;
    quiet *= 1 - Math.min(1, sure + (1 - sure) * Math.min(0.9, doubt));
  }
  return 1 - quiet;
}

function hardPlay(s: BluffState, seat: Seat, rng: Rng): BluffAction {
  const hand = s.hands[seat]!;
  const groups = groupByRank(hand);
  const seats = active(s);
  const sizes = s.hands.map((h) => h.length);
  const P = s.pile.length;
  const others = seats.filter((o) => o !== seat);
  /** Hands with many different ranks are harder to get rid of. */
  const cost = (cards: readonly Card[]) => {
    const g = groupByRank(hand.filter((c) => !cards.includes(c)));
    let n = 0;
    for (const [r, cs] of g) n += cs.length + B.kinds * (r === s.declaredRank ? 0.5 : 1);
    return n;
  };
  const at = (mine: number, plus: Seat, add: number, starter: Seat) => race(sizes.map((n, i) => (i === seat ? mine : n) + (i === plus ? add * B.weight : 0)), seats, seat, starter);
  const value = (cards: Card[], rank: string): number => {
    const left = hand.length - cards.length;
    const lie = cards.some((c) => c[0] !== rank);
    const call = callChance(s, seat, rank, cards.length, left);
    const mine = cost(cards);
    const free = left === 0 ? 1 : at(mine, -1, 0, -1);
    let called = 0;
    for (const o of others) called += (lie ? at(cost([]), seat, P, o) : left === 0 ? 1 : at(mine, o, P + cards.length, seat)) / others.length;
    return call * called + (1 - call) * free;
  };
  const tries: { cards: Card[]; rank: string }[] = [];
  const ranks = s.declaredRank !== null ? [s.declaredRank] : [...groups.keys()];
  for (const rank of ranks) {
    const real = (groups.get(rank) ?? []).slice(0, s.maxPlay);
    // Loose cards go first: the smallest groups of other ranks.
    const junk = [...groups.entries()].filter(([r]) => r !== rank).sort((a, b) => a[1].length - b[1].length).flatMap(([, cs]) => cs);
    for (let j = 0; j <= Math.min(junk.length, s.maxPlay - real.length, 3); j++) if (real.length + j > 0) tries.push({ cards: [...real, ...junk.slice(0, j)], rank });
  }
  let best: BluffAction = { t: 'pass' };
  let bestV = s.declaredRank === null ? -1 : at(cost([]), -1, 0, s.passed.length === others.length - 1 ? s.lastPlay!.seat : -1);
  for (const t of tries) {
    const v = value(t.cards, t.rank) + (rng.next() - 0.5) * B.noise;
    if (v > bestV) {
      bestV = v;
      best = { t: 'play', cards: t.cards, rank: t.rank };
    }
  }
  return best;
}


export function botMove(s: BluffState, seat: Seat, level: BotLevel, rng: Rng, now: number): BluffAction | null {
  if (s.over || s.restUntil > 0 || s.finished.includes(seat)) return null;

  if (s.windowOpen && s.lastPlay && s.lastPlay.seat !== seat) {
    // One decision per claim and seat, with a short think that differs from claim to claim.
    const mind = makeRng((s.rng ^ Math.imul(s.windowSeq, 0x9e3779b1) ^ Math.imul(seat + 1, 0x85ebca6b)) >>> 0);
    const live = s.hasHuman.some(Boolean);
    const age = now - s.windowStart;
    const think = live ? 700 + mind.next() * 800 : 0;
    if (decideCall(s, seat, level, mind)) return age >= think ? { t: 'call' } : null;
    if (seat !== s.turn) return null;
    // The next play closes the claim: first let everybody else speak up, and people longest of all.
    const wait = !live ? 0 : !humanCouldCall(s) ? 1600 : s.hands[s.lastPlay.seat]!.length === 0 ? s.windowMs : Math.max(2600, s.windowMs * 0.5);
    if (age < wait) return null;
  }

  if (seat !== s.turn) return null;
  const hand = s.hands[seat]!;
  if (hand.length === 0) return null;
  if (level === 'hard') return hardPlay(s, seat, rng);

  const groups = groupByRank(hand);
  const some = <T>(xs: readonly T[]): T => xs[rng.int(xs.length)]!;
  if (s.declaredRank === null) {
    const ranks = [...groups.keys()];
    if (level === 'easy') {
      const r = some(ranks);
      return { t: 'play', cards: groups.get(r)!.slice(0, 1 + rng.int(Math.min(s.maxPlay, groups.get(r)!.length))), rank: r };
    }
    const most = Math.max(...ranks.map((r) => groups.get(r)!.length));
    const r = some(ranks.filter((k) => groups.get(k)!.length === most));
    return { t: 'play', cards: groups.get(r)!.slice(0, s.maxPlay), rank: r };
  }
  const rank = s.declaredRank;
  const real = (groups.get(rank) ?? []).slice(0, s.maxPlay);
  if (level === 'easy') {
    if (real.length > 0) return { t: 'play', cards: real.slice(0, 1 + rng.int(real.length)), rank };
    return rng.next() < 0.45 ? { t: 'pass' } : { t: 'play', cards: [some(hand)], rank };
  }
  const loose = hand.filter((c) => c[0] !== rank).sort((a, b) => groups.get(a[0]!)!.length - groups.get(b[0]!)!.length)[0];
  if (real.length > 0) {
    if (loose && real.length < 3 && s.pile.length <= 6 && hand.length > real.length + 1 && rng.next() < 0.3) return { t: 'play', cards: [...real, loose], rank };
    return { t: 'play', cards: real, rank };
  }
  if (loose && s.pile.length <= 7 && rng.next() < 0.5) return { t: 'play', cards: [loose], rank };
  return { t: 'pass' };
}
