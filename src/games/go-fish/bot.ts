/**
 * Go Fish bots. They only use what `seat` may know: its own hand, hand sizes, the pond's size, finished books and the
 * public log of asks. What tells the levels apart is memory:
 *  - easy guesses, often asks for the same rank again, and now and then remembers the last ask;
 *  - normal remembers the last round of asks and otherwise tries something new each time;
 *  - hard remembers everything, also who did NOT have a rank and how many cards they took since. It deals the
 *    cards it cannot see at random many times and plays every possible ask out.
 */
import { shuffle } from '../rng';
import type { BotLevel, Rng, Seat } from '../types';
import type { GFAction, GFState } from './engine';

const RANKS = 'A23456789TJQK';

/** Hard's settings, measured against tables of Normals. */
const B = {
  /** Imagined matches per possible ask: first for all, then again for the best few. */
  first: 24,
  second: 100,
  keep: 4,
  /** Worth of one more book, next to winning. */
  book: 0.04,
  /** A head start per card held of the rank: bigger groups first when nothing speaks against it. */
  group: 0.06,
};

/** Easy: how often it remembers the last ask, and asks for the same rank as last time. */
const EASY = { remembers: 0.3, repeats: 0.6 };

/** What everybody at the table can work out about the other hands. */
export interface Belief {
  /** Cards of each rank a seat holds for certain. */
  min: number[][];
  /** Cards a seat took since it was last known to have none of a rank (99 = never known). */
  since: number[][];
}

export function readLog(s: Pick<GFState, 'log' | 'hands'>): Belief {
  const n = s.hands.length;
  const min = Array.from({ length: n }, () => Array<number>(13).fill(0));
  const since = Array.from({ length: n }, () => Array<number>(13).fill(99));
  for (const e of s.log) {
    const r = RANKS.indexOf(e.rank);
    const am = min[e.asker]!;
    const as = since[e.asker]!;
    am[r] = Math.max(1, am[r]!) + e.got + (e.lucky ? 1 : 0);
    min[e.target]![r] = 0;
    since[e.target]![r] = 0;
    if (e.fished && !e.lucky) for (let x = 0; x < 13; x++) if (x !== r) as[x]!++;
    for (const b of e.books) {
      am[RANKS.indexOf(b)] = 0;
      as[RANKS.indexOf(b)] = 0;
    }
    for (const p of e.refills) {
      min[p]!.fill(0);
      since[p]!.fill(1);
    }
  }
  return { min, since };
}

/** A match in numbers, for playing it out quickly: cards per seat and rank, ranks a seat is known to hold, the pond. */
interface Sketch {
  n: number;
  have: Int8Array;
  open: Int8Array;
  size: Int8Array;
  books: Int8Array;
  pond: number[];
  turn: Seat;
}

/** Deal the cards `seat` cannot see at random, in a way that fits everything said so far. */
function imagine(s: GFState, seat: Seat, bel: Belief, rng: Rng): Sketch {
  const n = s.hands.length;
  const have = new Int8Array(n * 13);
  const open = new Int8Array(n * 13);
  const unseen = Array<number>(13).fill(4);
  for (const l of s.books) for (const b of l) unseen[RANKS.indexOf(b)] = 0;
  for (const c of s.hands[seat]!) {
    const r = RANKS.indexOf(c[0]!);
    have[seat * 13 + r]!++;
    unseen[r]!--;
  }
  const loose = s.hands.map((h) => h.length);
  loose[seat] = 0;
  for (let p = 0; p < n; p++) {
    for (const r of s.known[p]!) open[p * 13 + RANKS.indexOf(r)] = 1;
    if (p === seat) continue;
    for (let r = 0; r < 13; r++) {
      const k = Math.min(bel.min[p]![r]!, unseen[r]!, loose[p]!);
      have[p * 13 + r] = k;
      unseen[r]! -= k;
      loose[p]! -= k;
    }
  }
  const cards = shuffle(unseen.flatMap((k, r) => Array<number>(k).fill(r)), rng);
  const pond: number[] = [];
  let left = s.deck.length;
  /** Places in p's hand that may hold one more card of rank r. */
  const room = (p: Seat, r: number) => Math.max(0, Math.min(loose[p]!, bel.since[p]![r]! + bel.min[p]![r]! - have[p * 13 + r]!));
  for (const r of cards) {
    let sum = left;
    for (let p = 0; p < n; p++) sum += room(p, r);
    // Nothing fits (rare): anywhere.
    let to = left > 0 || sum > 0 ? -1 : loose.findIndex((k) => k > 0);
    let x = rng.next() * sum - left;
    for (let p = 0; p < n && to < 0 && x >= 0; p++) {
      x -= room(p, r);
      if (x < 0) to = p;
    }
    if (to < 0) {
      pond.push(r);
      left--;
    } else {
      have[to * 13 + r]!++;
      loose[to]!--;
    }
  }
  return { n, have, open, size: Int8Array.from(s.hands, (h) => h.length), books: Int8Array.from(s.books, (b) => b.length), pond: shuffle(pond, rng), turn: seat };
}

/** The player to move asks: same rules as the engine, in numbers. */
function askIn(k: Sketch, target: Seat, r: number): void {
  const p = k.turn;
  const { n, have, open, size, pond } = k;
  const got = have[target * 13 + r]!;
  open[target * 13 + r] = 0;
  open[p * 13 + r] = 1;
  let next = p;
  let x = r;
  if (got) {
    have[target * 13 + r] = 0;
    size[target]! -= got;
    have[p * 13 + r]! += got;
    size[p]! += got;
  } else {
    const d = pond.pop();
    if (d !== undefined) {
      x = d;
      have[p * 13 + d]!++;
      size[p]!++;
    }
    if (d !== r) next = (p + 1) % n;
  }
  if (have[p * 13 + x] === 4) {
    have[p * 13 + x] = 0;
    size[p]! -= 4;
    k.books[p]!++;
    for (let q = 0; q < n; q++) open[q * 13 + x] = 0;
  }
  for (let i = 0; i < n && pond.length; i++) {
    const q = (next + i) % n;
    if (size[q] === 0) {
      have[q * 13 + pond.pop()!] = 1;
      size[q] = 1;
    }
  }
  for (let i = 0; i < n && size[next] === 0; i++) next = (next + 1) % n;
  k.turn = next;
}

/** Everybody remembers all asks and otherwise goes for the biggest group. */
function playOut(k: Sketch, rng: Rng): void {
  const { n, have, open, size } = k;
  for (let guard = 0; guard < 400 && size[k.turn]! > 0; guard++) {
    const p = k.turn;
    let to = -1;
    let rank = -1;
    let most = 0;
    let big = 0;
    let bigR = 0;
    let ties = 0;
    for (let r = 0; r < 13; r++) {
      const c = have[p * 13 + r]!;
      if (!c) continue;
      if (c > big) {
        big = c;
        bigR = r;
        ties = 1;
      } else if (c === big && rng.int(++ties) === 0) bigR = r;
      if (c > most) for (let q = 0; q < n; q++) if (q !== p && open[q * 13 + r]) [to, rank, most] = [q, r, c];
    }
    if (to < 0) {
      rank = bigR;
      const at = rng.int(n);
      for (let i = 0; i < n; i++) {
        const q = (at + i) % n;
        if (q !== p && size[q]! > 0) to = q;
      }
      if (to < 0) return;
    }
    askIn(k, to, rank);
  }
}

function hardMove(s: GFState, seat: Seat, targets: Seat[], count: Map<string, number>, rng: Rng): GFAction {
  const bel = readLog(s);
  let asks = [...count.keys()].flatMap((rank) => targets.map((target) => ({ target, rank, r: RANKS.indexOf(rank), sum: 0, head: count.get(rank)! * B.group })));
  // A certain catch costs nothing: always first, and the turn goes on.
  const sure = asks.filter((a) => bel.min[a.target]![a.r]! > 0);
  if (sure.length) asks = sure;
  let done = 0;
  const weigh = (times: number) => {
    done += times;
    for (let i = 0; i < times; i++) {
      const world = imagine(s, seat, bel, rng);
      for (const a of asks) {
        const k: Sketch = { ...world, have: world.have.slice(), open: world.open.slice(), size: world.size.slice(), books: world.books.slice(), pond: world.pond.slice() };
        askIn(k, a.target, a.r);
        playOut(k, rng);
        const mine = k.books[seat]!;
        let best = 0;
        let ties = 0;
        for (const b of k.books) {
          if (b > best) [best, ties] = [b, 0];
          if (b === best) ties++;
        }
        a.sum += (mine === best ? 1 / ties : 0) + mine * B.book;
      }
    }
  };
  if (asks.length > 1) {
    const better = (a: (typeof asks)[0], b: (typeof asks)[0]) => b.sum / done + b.head - a.sum / done - a.head;
    weigh(B.first);
    asks = asks.sort(better).slice(0, B.keep);
    weigh(B.second);
    asks.sort(better);
  }
  return { t: 'ask', target: asks[0]!.target, rank: asks[0]!.rank };
}

export function botMove(s: GFState, seat: Seat, level: BotLevel, rng: Rng): GFAction | null {
  if (s.restUntil > 0) return null;
  const hand = s.hands[seat]!;
  const n = s.hands.length;
  const targets = Array.from({ length: n }, (_, i) => i).filter((i) => i !== seat && s.hands[i]!.length > 0);
  if (hand.length === 0 || targets.length === 0) return null;
  const count = new Map<string, number>();
  for (const c of hand) count.set(c[0]!, (count.get(c[0]!) ?? 0) + 1);
  if (level === 'hard') return hardMove(s, seat, targets, count, rng);

  const any = <T>(xs: T[]): T => xs[rng.int(xs.length)]!;
  // Somebody asked for a rank I hold, a moment ago: ask them back.
  const span = level === 'normal' ? n + 2 : rng.next() < EASY.remembers ? 1 : 0;
  const heard = (span ? s.log.slice(-span) : []).filter((e) => e.asker !== seat && s.known[e.asker]!.includes(e.rank) && count.has(e.rank));
  if (heard.length) {
    const e = heard.sort((a, b) => count.get(b.rank)! - count.get(a.rank)!)[0]!;
    return { t: 'ask', target: e.asker, rank: e.rank };
  }
  const mine = s.log.filter((e) => e.asker === seat).map((e) => e.rank);
  let ranks = [...count.keys()];
  if (level === 'easy') {
    // Keeps asking for the same thing.
    const again = mine[mine.length - 1];
    if (again && count.has(again) && rng.next() < EASY.repeats) ranks = [again];
  } else {
    // Something else than the last few times.
    const fresh = ranks.filter((r) => !mine.slice(-3).includes(r));
    if (fresh.length) ranks = fresh;
  }
  return { t: 'ask', target: any(targets), rank: any(ranks) };
}
