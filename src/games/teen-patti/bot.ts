/**
 * Teen Patti bots: easy, normal, hard.
 * Bots inspect ONLY `view(s, seat)` — never hidden opponent hands or the deck order.
 */
import { makeDeck, rankHigh, type Card } from '../../cards/deck';
import type { BotLevel, Rng, Seat } from '../types';
import { activeSeats, betOptions, view, type TPAction, type TPState, type TPView } from './model';
import { evaluateHand, HandCategory } from './ranking';

const ALL_CARDS = makeDeck();

/** One number per hand, in order of strength. */
const score = (hand: readonly Card[]): number => evaluateHand(hand).key.reduce((a, k) => a * 15 + k, 0) * 15 ** (4 - evaluateHand(hand).key.length);

let sorted: Float64Array | null = null;

/** Share of all 22,100 hands that this one beats (ties count half): 0 is the worst hand, 1 the best. */
export function handStrength(hand: readonly Card[]): number {
  if (!sorted) {
    const all: number[] = [];
    for (let a = 0; a < 52; a++) for (let c = a + 1; c < 52; c++) for (let d = c + 1; d < 52; d++) all.push(score([ALL_CARDS[a]!, ALL_CARDS[c]!, ALL_CARDS[d]!]));
    sorted = Float64Array.from(all).sort();
  }
  const x = score(hand);
  const count = (below: (v: number) => boolean) => {
    let lo = 0;
    let hi = sorted!.length;
    while (lo < hi) {
      const mid = (lo + hi) >> 1;
      if (below(sorted![mid]!)) lo = mid + 1;
      else hi = mid;
    }
    return lo;
  };
  return (count((v) => v < x) + count((v) => v <= x)) / 2 / sorted.length;
}

/** The Hard bot's judgement, tuned over a few thousand matches against the other levels. */
export const HARD = {
  /** A seen player who stays in is taken to hold at least this strong a hand... */
  floor: 0.54,
  /** ...and stronger for every doubling of what they have paid. */
  floorStep: 0.06,
  /** ...except this often, when they are bluffing. */
  bluffs: 0.14,
  /** Chance to win needed to raise, heads-up and with more players. */
  raise: 0.71,
  raiseMany: 0.42,
  /** Expected later payments, as a multiple of this call. */
  later: 0.69,
  /** Blind: chance to raise without looking, and how many boots it pays before it looks. */
  blindRaise: 0.19,
  blindPay: 14.5,
  /** Raising with nothing when one opponent is left. */
  steal: 0.1,
  sideshow: 0.67,
};

/** Share of its chips the Normal bot is ready to put behind each hand, and how often it then really gives up. */
export const NORMAL = { lowPair: 0.4, highPair: 0.7, color: 0.8, fold: 0.25 };

/** Chance that a hand of strength `q` beats this opponent, judged by what they did in public. */
function beats(v: TPView, opp: Seat, q: number): number {
  if (!v.seen[opp]) return q;
  const paid = Math.log2(Math.max(1, v.contrib[opp]! / (2 * v.settings.boot)));
  const floor = Math.min(0.9, HARD.floor + HARD.floorStep * paid);
  return (1 - HARD.bluffs) * Math.max(0, (q - floor) / (1 - floor)) + HARD.bluffs * q;
}

function decideSideshow(v: TPView, seat: Seat, level: BotLevel, rng: Rng): TPAction {
  if (level === 'easy') return { t: 'sideshow', accept: rng.next() < 0.5 };
  const myHand = v.hands[seat];
  if (!Array.isArray(myHand) || myHand.length !== 3) return { t: 'sideshow', accept: false };
  const ev = evaluateHand(myHand);
  if (level === 'normal') {
    const high = ev.category === HandCategory.HighCard ? Math.max(...myHand.map(rankHigh)) : 0;
    const accept = ev.category >= HandCategory.Pair || (high >= 14 && rng.next() < 0.65);
    return { t: 'sideshow', accept };
  }
  // Refusing costs nothing: accept only when it probably knocks the other player out.
  return { t: 'sideshow', accept: beats(v, v.pendingSideshow!.requester, handStrength(myHand)) >= 0.5 };
}

function decideBlind(v: TPView, seat: Seat, level: BotLevel, rng: Rng): TPAction {
  const opts = betOptions(v, seat);
  const boot = v.settings.boot;
  const contrib = v.contrib[seat]!;

  if (level === 'easy') {
    const r = rng.next();
    if (r < 0.14) return { t: 'pack' };
    if (r < 0.38 && opts.canSee) return { t: 'see' };
    if (r < 0.54 && opts.canShow) return { t: 'show' };
    if (r < 0.72 && opts.canRaise) return { t: 'raise' };
    return { t: 'call' };
  }

  if (level === 'normal') {
    // Stay blind for 1-3 rounds while stakes are modest, then look at cards.
    if (contrib <= boot && v.stake <= boot * 2 && rng.next() < 0.85) {
      return opts.canRaise && rng.next() < 0.18 ? { t: 'raise' } : { t: 'call' };
    }
    if (contrib <= boot * 4 && v.stake <= boot * 4 && rng.next() < 0.52) {
      return { t: 'call' };
    }
    return opts.canSee ? { t: 'see' } : { t: 'call' };
  }

  // Hard: blind bets cost half and cannot be called to a Show by a seen player, so it presses while that is cheap.
  if (contrib + opts.rawCallAmt > boot * HARD.blindPay || opts.callAmt > v.chips[seat]! * 0.12) return opts.canSee ? { t: 'see' } : { t: 'call' };
  if (opts.canRaise && contrib + opts.raiseAmt <= boot * HARD.blindPay && rng.next() < HARD.blindRaise) return { t: 'raise' };
  return { t: 'call' };
}

function decideSeen(v: TPView, seat: Seat, level: BotLevel, rng: Rng): TPAction {
  const opts = betOptions(v, seat);
  const myHand = v.hands[seat];
  if (!Array.isArray(myHand) || myHand.length !== 3) return { t: 'call' };
  const ev = evaluateHand(myHand);
  const boot = v.settings.boot;
  const myChips = v.chips[seat]!;

  // How much of its chips this hand would take after paying: ordinary hands are not worth a whole stack.
  const share = (v.contrib[seat]! + opts.callAmt) / Math.max(1, v.contrib[seat]! + myChips);

  if (level === 'easy') {
    if (share > 0.3 && ev.category < HandCategory.Color && rng.next() < 0.6) return opts.canShow ? { t: 'show' } : { t: 'pack' };
    if (ev.category >= HandCategory.Pair) {
      const r = rng.next();
      if (r < 0.25 && opts.canRaise && share < 0.3) return { t: 'raise' };
      if (r < 0.42 && opts.canShow) return { t: 'show' };
      return { t: 'call' };
    }
    const r = rng.next();
    if (r < 0.42) return { t: 'pack' };
    if (r < 0.55 && opts.canShow) return { t: 'show' };
    return { t: 'call' };
  }

  if (level === 'normal') {
    const high = ev.key[1]!;
    if (ev.category >= HandCategory.Sequence) {
      if (opts.canShow && v.stake >= boot * 16 && rng.next() < 0.4) return { t: 'show' };
      return opts.canRaise && (share < 0.35 || ev.category > HandCategory.Sequence) && rng.next() < 0.68 ? { t: 'raise' } : { t: 'call' };
    }
    if (ev.category === HandCategory.Color) {
      if (opts.canShow && v.stake >= boot * 8 && rng.next() < 0.4) return { t: 'show' };
      if (share > NORMAL.color && high < 13 && rng.next() < NORMAL.fold) return opts.canShow ? { t: 'show' } : { t: 'pack' };
      return opts.canRaise && share < 0.25 && rng.next() < 0.42 ? { t: 'raise' } : { t: 'call' };
    }
    if (ev.category === HandCategory.Pair) {
      if (share > (high >= 12 ? NORMAL.highPair : NORMAL.lowPair) && rng.next() < NORMAL.fold) return opts.canShow ? { t: 'show' } : { t: 'pack' };
      if (high >= 11 && opts.canRaise && share < 0.15 && rng.next() < 0.35) return { t: 'raise' };
      if (opts.canShow && v.stake >= boot * 4 && rng.next() < 0.45) return { t: 'show' };
      return { t: 'call' };
    }
    // High card: pack weak hands facing raises or high stakes.
    if (v.stake > boot) {
      if (opts.canShow && high >= 13 && v.stake <= boot * 2 && rng.next() < 0.35) return { t: 'show' };
      if (high === 14 && v.stake <= boot * 2 && opts.callAmt <= myChips * 0.2 && rng.next() < 0.45) return { t: 'call' };
      return { t: 'pack' };
    }
    if (high >= 12) {
      if (opts.canShow && high >= 13 && rng.next() < 0.25) return { t: 'show' };
      return { t: 'call' };
    }
    return rng.next() < 0.78 ? { t: 'pack' } : { t: 'call' };
  }

  // Hard: value each choice in chips.
  const opps = activeSeats(v).filter((o) => o !== seat);
  const q = handStrength(myHand);
  const win = opps.reduce((p, o) => p * beats(v, o, q), 1);
  const cost = opts.callAmt;
  // Later rounds cost more, but the opponents pay into the same pot.
  const later = opts.canShow ? 0 : HARD.later * cost;
  const callValue = win * (v.pot + cost + later * 1.5) - cost - later;
  const target = opts.sideshowTarget;

  if (opts.canRaise && win >= (opps.length === 1 ? HARD.raise : HARD.raiseMany)) return { t: 'raise' };
  // A decent hand that is not the favourite of the table: try to knock one player out for the price of a call.
  if (target !== null && callValue > -cost && beats(v, target, q) >= HARD.sideshow) return { t: 'sideshow' };
  if (callValue > 0) return opts.canShow ? { t: 'show' } : { t: 'call' };
  if (opts.canRaise && opps.length === 1 && v.seen[opps[0]!] && v.stake <= boot * 2 && rng.next() < HARD.steal) return { t: 'raise' };
  return { t: 'pack' };
}

export function botMove(s: TPState, seat: Seat, level: BotLevel, rng: Rng, _now: number): TPAction | null {
  const v = view(s, seat);
  if (v.phase === 'handOver' || v.phase === 'over') return null;
  if (v.phase === 'compare') return v.looking.includes(seat) ? { t: 'ok' } : null; // someone who left the table
  if (v.phase === 'sideshow') {
    if (v.pendingSideshow?.target !== seat) return null;
    return decideSideshow(v, seat, level, rng);
  }
  if (v.phase !== 'play' || v.turn !== seat || v.packed[seat]) return null;
  return v.seen[seat] ? decideSeen(v, seat, level, rng) : decideBlind(v, seat, level, rng);
}
