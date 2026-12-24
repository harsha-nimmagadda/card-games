import { rankHigh, suitOf, type Card } from '../../cards/deck';
import type { BotLevel, Rng, Seat } from '../types';
import type { THAction, THView } from './engine';
import { cardToInt, evaluateHand, HandCategory, score7Fast } from './handEval';

function totalPot(v: THView): number {
  let sum = 0;
  for (const p of v.pots) sum += p.amount;
  for (const b of v.bets) sum += b;
  return sum;
}

/** 0 = earliest / OOP, 1 = latest / dealer button. */
function positionScore(v: THView, seat: Seat): number {
  const n = v.names.length;
  const order: Seat[] = [];
  for (let step = 1; step <= n; step++) {
    const s = (v.dealer + step) % n;
    if (!v.busted[s]) order.push(s);
  }
  if (order.length <= 1) return 1;
  // Heads-up preflop: dealer/SB acts first (early), BB acts last.
  if (order.length === 2 && v.street === 'preflop') {
    return seat === v.dealer ? 0.35 : 0.85;
  }
  const idx = order.indexOf(seat);
  return idx < 0 ? 0.5 : idx / (order.length - 1);
}

/** Normalized preflop hand strength in [0, 1]. */
function preflopStrength(c0: Card, c1: Card): number {
  const r0 = rankHigh(c0);
  const r1 = rankHigh(c1);
  const hi = Math.max(r0, r1);
  const lo = Math.min(r0, r1);
  const suited = suitOf(c0) === suitOf(c1);

  if (hi === lo) {
    // 22 -> 0.48 .. AA -> 1.00
    return Math.min(1, 0.44 + ((hi - 1) / 13) * 0.56);
  }
  const gap = hi - lo - 1;
  let score = (hi * 1.4 + lo * 0.85) / 31; // max (14*1.4 + 13*0.85)/31 = 0.989
  if (suited) score += 0.085;
  if (gap === 0) score += 0.05;
  else if (gap === 1) score += 0.02;
  else if (gap >= 3) score -= 0.04;
  if (hi === 14 && lo >= 10) score += 0.03;
  return Math.max(0.08, Math.min(0.94, score));
}

function detectDraws(hole: readonly Card[], community: readonly Card[]): { flushDraw: boolean; oesd: boolean } {
  if (community.length < 3 || community.length >= 5) return { flushDraw: false, oesd: false };
  const all = [...hole, ...community];
  const suitCnt = new Map<string, number>();
  const ranks = new Set<number>();
  for (const c of all) {
    const s = suitOf(c)!;
    suitCnt.set(s, (suitCnt.get(s) ?? 0) + 1);
    const r = rankHigh(c);
    ranks.add(r);
    if (r === 14) ranks.add(1);
  }
  let flushDraw = false;
  for (const [s, cnt] of suitCnt) {
    // Require at least one hole card of that suit so we aren't fooled by 4 on board alone.
    if (cnt === 4 && hole.some((c) => suitOf(c) === s)) flushDraw = true;
  }
  // Open-ended straight draw: 4 consecutive ranks inside a 5-wide window (with both ends open or gutshot+combo).
  let oesd = false;
  for (let start = 2; start <= 10; start++) {
    let hit = 0;
    for (let k = 0; k < 4; k++) if (ranks.has(start + k)) hit++;
    if (hit === 4 && !ranks.has(start - 1) && !ranks.has(start + 4)) {
      oesd = true;
      break;
    }
  }
  return { flushDraw, oesd };
}

function postflopStrength(hole: readonly Card[], community: readonly Card[]): number {
  const ev = evaluateHand([...hole, ...community]);
  const boardMax = Math.max(...community.map(rankHigh));
  const holeRanks = hole.map(rankHigh);
  const holeHi = Math.max(holeRanks[0]!, holeRanks[1]!);

  switch (ev.category) {
    case HandCategory.StraightFlush:
      return 0.99;
    case HandCategory.FourOfAKind:
      return 0.97;
    case HandCategory.FullHouse:
      return 0.93;
    case HandCategory.Flush:
      return 0.87;
    case HandCategory.Straight:
      return 0.83;
    case HandCategory.ThreeOfAKind:
      return 0.77;
    case HandCategory.TwoPair: {
      const boardEv = community.length >= 5 ? evaluateHand(community) : null;
      if (boardEv && boardEv.category >= HandCategory.TwoPair && !holeRanks.some((r) => ev.cards.some((c) => rankHigh(c) === r))) {
        return 0.35; // Counterfeited two pair on the board
      }
      return 0.69 + (holeHi / 14) * 0.06;
    }
    case HandCategory.OnePair: {
      const pairRank = rankHigh(ev.cards[0]!);
      // Pocket overpair or top pair on board
      const holePaired = holeRanks[0] === holeRanks[1];
      if (holePaired && pairRank > boardMax) return 0.65;
      if (pairRank >= boardMax && holeRanks.includes(pairRank)) return 0.56 + (holeHi / 14) * 0.07;
      if (holeRanks.includes(pairRank)) return 0.42 + (pairRank / 14) * 0.08;
      // Board pair only
      return 0.24 + (holeHi / 14) * 0.08;
    }
    case HandCategory.HighCard:
    default:
      return 0.12 + (holeHi / 14) * 0.1;
  }
}

function clampRaise(v: THView, target: number): number {
  return Math.max(v.minRaiseTo, Math.min(v.maxRaiseTo, Math.round(target)));
}

function raiseOrCall(v: THView, target: number): THAction {
  if (!v.canRaise) return v.toCall === 0 ? { t: 'check' } : { t: 'call' };
  const clamped = clampRaise(v, target);
  if (clamped >= v.maxRaiseTo) return { t: 'raise', to: v.maxRaiseTo };
  return { t: 'raise', to: clamped };
}

function callOrCheck(v: THView): THAction {
  return v.toCall === 0 ? { t: 'check' } : { t: 'call' };
}

/** Fast Monte Carlo equity vs `numOpps` random hands using `score7Fast`. */
export function estimateEquity(hole: readonly Card[], community: readonly Card[], numOpps: number, rng: Rng, trials = 300): number {
  if (numOpps <= 0) return 1;
  const h0 = cardToInt(hole[0]!);
  const h1 = cardToInt(hole[1]!);
  const commInts = community.map(cardToInt);
  const used = new Uint8Array(52);
  used[h0] = 1;
  used[h1] = 1;
  for (const c of commInts) used[c] = 1;

  const rem = new Int32Array(52 - 2 - commInts.length);
  let rLen = 0;
  for (let c = 0; c < 52; c++) {
    if (!used[c]) rem[rLen++] = c;
  }

  const needBoard = 5 - commInts.length;
  const needTotal = needBoard + numOpps * 2;
  const b0 = commInts[0] ?? 0;
  const b1 = commInts[1] ?? 0;
  const b2 = commInts[2] ?? 0;
  const b3 = commInts[3] ?? 0;
  const b4 = commInts[4] ?? 0;

  let equitySum = 0;
  for (let t = 0; t < trials; t++) {
    // Partial Fisher-Yates for just the needed cards.
    for (let i = 0; i < needTotal; i++) {
      const j = i + rng.int(rLen - i);
      const tmp = rem[i]!;
      rem[i] = rem[j]!;
      rem[j] = tmp;
    }

    let idx = 0;
    const c2 = commInts.length > 0 ? b0 : rem[idx++]!;
    const c3 = commInts.length > 1 ? b1 : rem[idx++]!;
    const c4 = commInts.length > 2 ? b2 : rem[idx++]!;
    const c5 = commInts.length > 3 ? b3 : rem[idx++]!;
    const c6 = commInts.length > 4 ? b4 : rem[idx++]!;

    const myScore = score7Fast(h0, h1, c2, c3, c4, c5, c6);

    let bestOpp = -1;
    let tiesWithMe = 0;
    let lost = false;

    for (let k = 0; k < numOpps; k++) {
      const o0 = rem[idx++]!;
      const o1 = rem[idx++]!;
      const oppScore = score7Fast(o0, o1, c2, c3, c4, c5, c6);
      if (oppScore > myScore) {
        lost = true;
        break;
      }
      if (oppScore === myScore) tiesWithMe++;
      if (oppScore > bestOpp) bestOpp = oppScore;
    }

    if (!lost) {
      equitySum += tiesWithMe === 0 ? 1 : 1 / (tiesWithMe + 1);
    }
  }

  return equitySum / trials;
}

/** Everyone's chance to win an all-in, from the hands on show (folded seats: null). Nothing hidden is used. */
export function showdownOdds(v: THView): (number | null)[] {
  const live: { seat: Seat; a: number; b: number }[] = [];
  v.holeCards.forEach((h, seat) => {
    if (Array.isArray(h) && h.length === 2 && !v.folded[seat]) live.push({ seat, a: cardToInt(h[0]!), b: cardToInt(h[1]!) });
  });
  const out: (number | null)[] = v.names.map(() => null);
  if (live.length < 2) return out;
  const board = v.community.map(cardToInt);
  const known = new Set([...board, ...live.flatMap((l) => [l.a, l.b])]);
  const rest = Array.from({ length: 52 }, (_, i) => i).filter((c) => !known.has(c));
  const need = 5 - board.length;
  const wins = live.map(() => 0);
  let runs = 0;
  const count = (b: number[]) => {
    runs++;
    const sc = live.map((l) => score7Fast(l.a, l.b, b[0]!, b[1]!, b[2]!, b[3]!, b[4]!));
    const top = Math.max(...sc);
    const n = sc.filter((x) => x === top).length;
    sc.forEach((x, i) => x === top && (wins[i]! += 1 / n));
  };
  if (need === 0) count(board);
  else if (need === 1) for (const c of rest) count([...board, c]);
  else if (need === 2) for (let i = 0; i < rest.length; i++) for (let j = i + 1; j < rest.length; j++) count([...board, rest[i]!, rest[j]!]);
  else
    for (let t = 0; t < 2500; t++) {
      for (let i = 0; i < need; i++) {
        const j = i + Math.floor(Math.random() * (rest.length - i));
        [rest[i], rest[j]] = [rest[j]!, rest[i]!];
      }
      count([...board, ...rest.slice(0, need)]);
    }
  live.forEach((l, i) => (out[l.seat] = wins[i]! / runs));
  return out;
}

function easyBot(v: THView, seat: Seat, rng: Rng): THAction {
  const hole = v.holeCards[seat];
  if (!Array.isArray(hole) || hole.length < 2) return callOrCheck(v);
  const myStack = v.stacks[seat]!;
  const toCall = v.toCall;

  // Loose-passive with random mistakes.
  if (toCall === 0) {
    if (v.canRaise && rng.next() < 0.16) {
      return raiseOrCall(v, v.minRaiseTo);
    }
    return { t: 'check' };
  }

  // Random mistake: sometimes fold even small bets, or call big bets with junk.
  if (rng.next() < 0.12) return { t: 'fold' };
  if (toCall > myStack * 0.5 && rng.next() < 0.55) {
    const str = v.community.length >= 3 ? postflopStrength(hole, v.community) : preflopStrength(hole[0]!, hole[1]!);
    if (str < 0.55) return { t: 'fold' };
  }
  if (v.canRaise && rng.next() < 0.06) {
    return raiseOrCall(v, v.minRaiseTo);
  }
  return { t: 'call' };
}

function normalBot(v: THView, seat: Seat, rng: Rng): THAction {
  const hole = v.holeCards[seat];
  if (!Array.isArray(hole) || hole.length < 2) return callOrCheck(v);

  const pot = Math.max(v.bb, totalPot(v));
  const toCall = v.toCall;
  const pos = positionScore(v, seat);
  const highBet = Math.max(...v.bets);
  const potOdds = toCall > 0 ? toCall / (pot + toCall) : 0;

  if (v.street === 'preflop') {
    const str = preflopStrength(hole[0]!, hole[1]!);
    const raiseLevel = highBet / v.bb;
    const openThresh = 0.52 - pos * 0.14;
    const raiseThresh = 0.72 - pos * 0.1;

    if (toCall === 0) {
      if (v.canRaise && str >= raiseThresh) {
        return raiseOrCall(v, v.bb * 2.5);
      }
      return { t: 'check' };
    }

    if (raiseLevel <= 1.2) {
      // Unraised pot (facing BB or limp).
      if (v.canRaise && str >= raiseThresh) {
        return raiseOrCall(v, v.bb * 3);
      }
      if (str >= openThresh || (potOdds < 0.2 && str >= 0.36)) return { t: 'call' };
      return { t: 'fold' };
    }

    // Facing a raise preflop.
    const callThresh = Math.min(0.84, 0.58 + (raiseLevel - 2) * 0.05 - pos * 0.05);
    if (v.canRaise && str >= 0.87) {
      return raiseOrCall(v, highBet * 2.5);
    }
    if (str >= callThresh || (toCall <= v.bb && str >= 0.48)) return { t: 'call' };
    return { t: 'fold' };
  }

  // Postflop: made-hand strength + draw bonus + pot odds.
  let str = postflopStrength(hole, v.community);
  const { flushDraw, oesd } = detectDraws(hole, v.community);
  const drawBonus = v.community.length === 3 ? (flushDraw ? 0.17 : 0) + (oesd ? 0.14 : 0) : v.community.length === 4 ? (flushDraw ? 0.09 : 0) + (oesd ? 0.07 : 0) : 0;
  str = Math.min(0.98, str + drawBonus * 0.8);

  if (toCall === 0) {
    if (v.canRaise && (str >= 0.6 || (drawBonus >= 0.14 && rng.next() < 0.25))) {
      const betSize = pot * (0.5 + rng.next() * 0.2);
      return raiseOrCall(v, betSize);
    }
    return { t: 'check' };
  }

  if (v.canRaise && str >= 0.82 && highBet <= pot * 1.2) {
    return raiseOrCall(v, highBet + pot * 0.6);
  }
  if (str >= potOdds + 0.08 || (toCall <= v.bb * 0.5 && str >= 0.35)) {
    return { t: 'call' };
  }
  return { t: 'fold' };
}

// ------------------------------------------------------------------ hard: play against likely hands

// Tuned by playing thousands of matches: about 67% of 30-hand matches against Normal and 88% against Easy.
/** Weakest hand expected behind a preflop raise, a bet, and a raise after the flop. */
const PRE_RAISE_FLOOR = 0.74;
const BET_FLOOR = 0.5;
const RAISE_FLOOR = 0.64;
/** What a caller needs against a small preflop raise. */
const PRE_CALL_NEED = 0.62;
/** Share of a raise counted as a cost, growing with the part of the stack at stake: re-raises are not in the count of endings. */
const RISK = 0.04;
const STACK_RISK = 0.4;
/** How often a player calls with far too little. Keeps the bot from bluffing people who never fold. */
const STICKY = 0.4;

interface Combo {
  a: number;
  b: number;
  /** Strength as the opponent would see it, 0..1. */
  str: number;
}

const DECK52: Card[] = (() => {
  const out: Card[] = [];
  for (const s of 'SHDC') for (const r of 'A23456789TJQK') out[cardToInt(`${r}${s}` as Card)] = `${r}${s}` as Card;
  return out;
})();

/** Preflop strength of every two cards, worked out once. Index: low card * 52 + high card. */
let preTable: Float32Array | null = null;
function preflopTable(): Float32Array {
  if (preTable) return preTable;
  preTable = new Float32Array(52 * 52);
  for (let a = 0; a < 52; a++) for (let b = a + 1; b < 52; b++) preTable[a * 52 + b] = preflopStrength(DECK52[a]!, DECK52[b]!);
  return preTable;
}

const runIn = (mask: number, len: number): boolean => {
  let m = mask;
  for (let i = 1; i < len; i++) m &= m >> 1;
  return m !== 0;
};

/**
 * Rates two cards on this board, 0..1, on the same scale as postflopStrength() with draws added, but without creating
 * any objects: the Hard bot rates about a thousand hands per decision. Hands made by the board alone count for little.
 */
function boardRater(board: readonly number[]): (a: number, b: number) => number {
  const rc = new Int32Array(15);
  const sc = new Int32Array(4);
  const sm = new Int32Array(4);
  let mask0 = 0;
  let top = 0;
  const bit = (r: number) => (1 << r) | (r === 14 ? 2 : 0);
  for (const c of board) {
    const r = (c >> 2) + 2;
    rc[r]!++;
    sc[c & 3]!++;
    sm[c & 3]! |= bit(r);
    mask0 |= bit(r);
    if (r > top) top = r;
  }
  let boardPairs = 0;
  let boardTrips = 0;
  for (let r = 2; r <= 14; r++) {
    if (rc[r] === 2) boardPairs++;
    if (rc[r]! >= 3) boardTrips = r;
  }
  const boardStraight = runIn(mask0, 5);
  const drawK = board.length === 3 ? 1 : board.length === 4 ? 0.5 : 0;
  return (a, b) => {
    const ra = (a >> 2) + 2;
    const rb = (b >> 2) + 2;
    const sa = a & 3;
    const sb = b & 3;
    const hi = ra > rb ? ra : rb;
    const na = rc[ra]! + (ra === rb ? 2 : 1);
    const nb = rc[rb]! + (ra === rb ? 2 : 1);
    const most = na > nb ? na : nb;
    const flushA = sc[sa]! + (sa === sb ? 2 : 1);
    const flushB = sc[sb]! + (sa === sb ? 2 : 1);
    const mask = mask0 | bit(ra) | bit(rb);
    if (flushA >= 5 || flushB >= 5) {
      const s = flushA >= 5 ? sa : sb;
      return runIn(sm[s]! | (sa === s ? bit(ra) : 0) | (sb === s ? bit(rb) : 0), 5) ? 0.99 : 0.85 + hi / 700;
    }
    if (most === 4) return 0.97;
    if (most === 3 && (boardPairs > (ra === rb ? 0 : 1) || boardTrips || (ra !== rb && na >= 2 && nb >= 2))) return 0.93;
    if (boardTrips && (ra === rb || na === 2 || nb === 2)) return 0.9;
    if (!boardStraight && runIn(mask, 5)) return 0.83;
    if (most === 3) return 0.77;
    let str: number;
    if (ra !== rb && na === 2 && nb === 2) str = 0.72;
    else if (most === 2) {
      const pr = na === 2 && nb === 2 ? hi : na === 2 ? ra : rb;
      if (ra === rb && pr > top) str = 0.65;
      else if (pr >= top) str = 0.56 + (hi / 14) * 0.07;
      else str = 0.4 + (pr / 14) * 0.09;
      if (boardPairs) str += 0.03;
    } else str = 0.12 + (hi / 14) * 0.1 + (boardPairs ? 0.06 : 0);
    if (drawK) {
      if (flushA === 4 || flushB === 4) str += 0.14 * drawK;
      if (runIn(mask, 4) && !runIn(mask0, 4)) str += 0.11 * drawK;
    }
    return str > 0.8 ? 0.8 : str;
  };
}

/** Every two cards an opponent could hold, rated the way they would rate them. */
function allCombos(hole: readonly Card[], community: readonly Card[]): Combo[] {
  const board = community.map(cardToInt);
  const used = new Uint8Array(52);
  for (const c of [...hole.map(cardToInt), ...board]) used[c] = 1;
  const pre = board.length < 3 ? preflopTable() : null;
  const rate = pre ? (a: number, b: number) => pre[a * 52 + b]! : boardRater(board);
  const out: Combo[] = [];
  for (let a = 0; a < 52; a++) {
    if (used[a]) continue;
    for (let b = a + 1; b < 52; b++) if (!used[b]) out.push({ a, b, str: rate(a, b) });
  }
  return out;
}

/**
 * How likely each combo is, from what the seat has done in the open: chips put in before this street, and its bet now.
 * Never looks at hidden cards. Returns running totals for sampling.
 */
function rangeOf(v: THView, opp: Seat, combos: readonly Combo[], pot: number): Float64Array {
  const pre = v.street === 'preflop';
  const act = v.lastAction[opp] ?? '';
  const aggressive = /^(Bet|Raise|All-in)/.test(act);
  const before = (v.totalBets[opp]! - v.bets[opp]!) / v.bb;
  const now = v.bets[opp]!;
  let floor = 0;
  if (pre) {
    const lvl = now / v.bb;
    if (aggressive) floor = Math.min(0.84, PRE_RAISE_FLOOR + Math.max(0, lvl - 2.5) * 0.03);
    else if (act.startsWith('Call') || act.startsWith('Check')) floor = lvl > 1.2 ? 0.5 : 0.36;
  } else if (aggressive) {
    floor = (act.startsWith('Bet') ? BET_FLOOR : RAISE_FLOOR) + Math.min(0.1, (now / Math.max(1, pot - now)) * 0.08);
  } else if (before > 4) floor = 0.26;
  const cum = new Float64Array(combos.length);
  let sum = 0;
  for (let i = 0; i < combos.length; i++) {
    const over = combos[i]!.str - floor;
    // Soft edge: hands just under the line are possible, far below only as a bluff.
    sum += over >= 0 ? 1 : over > -0.08 ? 0.35 : 0.07;
    cum[i] = sum;
  }
  return cum;
}

function sampleIndex(cum: Float64Array, u: number): number {
  const x = u * cum[cum.length - 1]!;
  let lo = 0;
  let hi = cum.length - 1;
  while (lo < hi) {
    const m = (lo + hi) >> 1;
    if (cum[m]! > x) hi = m;
    else lo = m + 1;
  }
  return lo;
}

/**
 * Deals a few hundred likely endings and scores every option in chips: fold, check or call, and several raise sizes
 * (counting who would pay each size). Picks the best one, sometimes a close second so it cannot be read.
 */
function hardBot(v: THView, seat: Seat, rng: Rng): THAction {
  const hole = v.holeCards[seat];
  if (!Array.isArray(hole) || hole.length < 2) return callOrCheck(v);

  const pre = v.street === 'preflop';
  const pot = totalPot(v);
  const opps: Seat[] = [];
  for (let i = 0; i < v.names.length; i++) if (i !== seat && !v.folded[i] && !v.busted[i]) opps.push(i);
  const highBet = Math.max(v.bb * (pre ? 1 : 0), ...v.bets);
  const mine = v.bets[seat]!;

  const combos = allCombos(hole, v.community);
  const ranges = opps.map((o) => rangeOf(v, o, combos, pot));

  const sizes: number[] = [];
  if (v.canRaise) {
    const wants = pre
      ? [Math.max(2.5 * highBet, highBet + v.bb * 1.5), 3.5 * highBet]
      : [highBet + (pot + v.toCall) * 0.5, highBet + (pot + v.toCall) * 0.8, highBet + (pot + v.toCall) * 1.25];
    if (v.maxRaiseTo - mine <= (pot + v.toCall) * 2.2) wants.push(v.maxRaiseTo);
    for (const x of wants) {
      // A little noise, then a round number of small blinds.
      const to = clampRaise(v, Math.round((x * (0.94 + rng.next() * 0.12)) / v.sb) * v.sb);
      if (!sizes.includes(to)) sizes.push(to);
    }
  }
  // What an opponent needs to pay each size.
  const need = sizes.map((to) =>
    opps.map((o) => {
      const cost = Math.min(v.stacks[o]!, Math.max(0, to - v.bets[o]!));
      if (cost <= 0) return 0;
      if (pre) return Math.min(0.84, PRE_CALL_NEED + (to / v.bb - 2) * 0.04);
      return cost / (pot + (to - mine) + cost) + 0.1;
    }),
  );

  const h0 = cardToInt(hole[0]!);
  const h1 = cardToInt(hole[1]!);
  const board = v.community.map(cardToInt);
  const raiseEv = new Float64Array(sizes.length);
  const scores = new Int32Array(opps.length);
  const sticky = new Uint8Array(opps.length);
  const picks = new Int32Array(opps.length);
  const TRIALS = 420;
  const known = new Uint8Array(52);
  for (const c of [h0, h1, ...board]) known[c] = 1;
  const taken = new Uint8Array(52);
  let callShare = 0;
  let done = 0;
  for (let t = 0; t < TRIALS; t++) {
    taken.set(known);
    let ok = true;
    for (let k = 0; k < opps.length && ok; k++) {
      ok = false;
      for (let tries = 0; tries < 12; tries++) {
        const i = sampleIndex(ranges[k]!, rng.next());
        const c = combos[i]!;
        if (taken[c.a] || taken[c.b]) continue;
        taken[c.a] = 1;
        taken[c.b] = 1;
        picks[k] = i;
        ok = true;
        break;
      }
    }
    if (!ok) continue;
    const b = board.slice();
    while (b.length < 5) {
      const c = rng.int(52);
      if (taken[c]) continue;
      taken[c] = 1;
      b.push(c);
    }
    const my = score7Fast(h0, h1, b[0]!, b[1]!, b[2]!, b[3]!, b[4]!);
    for (let k = 0; k < opps.length; k++) sticky[k] = rng.next() < STICKY ? 1 : 0;
    let better = false;
    let ties = 0;
    for (let k = 0; k < opps.length; k++) {
      const c = combos[picks[k]!]!;
      const sc = score7Fast(c.a, c.b, b[0]!, b[1]!, b[2]!, b[3]!, b[4]!);
      scores[k] = sc;
      if (sc > my) better = true;
      else if (sc === my) ties++;
    }
    done++;
    if (!better) callShare += 1 / (ties + 1);
    for (let j = 0; j < sizes.length; j++) {
      const cost = sizes[j]! - mine;
      let won = pot;
      let lose = false;
      let tie = 0;
      let callers = 0;
      for (let k = 0; k < opps.length; k++) {
        const o = opps[k]!;
        if (combos[picks[k]!]!.str < need[j]![k]! * (sticky[k] ? 0.4 : 1)) continue;
        callers++;
        won += Math.min(v.stacks[o]!, Math.max(0, sizes[j]! - v.bets[o]!));
        if (scores[k]! > my) lose = true;
        else if (scores[k] === my) tie++;
      }
      if (callers === 0) raiseEv[j]! += pot;
      else if (lose) raiseEv[j]! -= cost;
      else raiseEv[j]! += (won + cost) / (tie + 1) - cost;
    }
  }
  if (done === 0) return callOrCheck(v);
  const equity = callShare / done;

  // Chips expected from each option; out of position and with cards to come, equity is a little harder to turn into chips.
  const realise = v.street === 'river' ? 1 : 0.9 + positionScore(v, seat) * 0.1;
  const options: { a: THAction; ev: number }[] = [
    v.toCall === 0 ? { a: { t: 'check' }, ev: equity * realise * pot } : { a: { t: 'call' }, ev: equity * realise * (pot + v.toCall) - v.toCall },
  ];
  if (v.toCall > 0) options.push({ a: { t: 'fold' }, ev: 0 });
  sizes.forEach((to, j) => {
    const cost = to - mine;
    options.push({ a: { t: 'raise', to }, ev: raiseEv[j]! / done - cost * (RISK + (STACK_RISK * cost) / v.maxRaiseTo) });
  });
  options.sort((x, y) => y.ev - x.ev);
  const [best, second] = options;
  if (second && best!.a.t !== 'fold' && second.a.t !== 'fold' && best!.ev - second.ev < pot * 0.04 && rng.next() < 0.3) return second.a;
  return best!.a;
}


export function botMove(v: THView, seat: Seat, level: BotLevel, rng: Rng): THAction | null {
  if (v.phase !== 'play' || v.turn !== seat) return null;
  switch (level) {
    case 'easy':
      return easyBot(v, seat, rng);
    case 'normal':
      return normalBot(v, seat, rng);
    case 'hard':
      return hardBot(v, seat, rng);
  }
}
