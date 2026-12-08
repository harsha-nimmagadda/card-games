/**
 * Teen Patti bots: easy, normal, hard.
 * Bots inspect ONLY `view(s, seat)` — never hidden opponent hands or the deck order.
 */
import { makeDeck, rankHigh, type Card } from '../../cards/deck';
import type { BotLevel, Rng, Seat } from '../types';
import { activeSeats, betOptions, view, type TPAction, type TPState, type TPView } from './model';
import { compareKeys, evaluateHand, HandCategory } from './ranking';

const ALL_CARDS = makeDeck();

/**
 * Fast Monte Carlo win-rate estimate against `oppCount` random unseen 3-card hands.
 * Uses partial Fisher-Yates on a single reusable pool (zero allocations inside the loop).
 */
export function estimateWinProb(
  myHand: readonly Card[],
  known: readonly Card[],
  oppCount: number,
  trials: number,
  rng: Rng,
): number {
  if (oppCount <= 0) return 1;
  const knownSet = new Set(known);
  const pool = ALL_CARDS.filter((c) => !knownSet.has(c));
  const need = oppCount * 3;
  if (pool.length < need) return 0.5;
  const myKey = evaluateHand(myHand).key;
  const tmp: Card[] = ['', '', ''];
  let score = 0;

  for (let t = 0; t < trials; t++) {
    for (let i = 0; i < need; i++) {
      const j = i + rng.int(pool.length - i);
      const a = pool[i]!;
      pool[i] = pool[j]!;
      pool[j] = a;
    }
    let beaten = false;
    let tied = false;
    for (let o = 0; o < oppCount; o++) {
      const base = o * 3;
      tmp[0] = pool[base]!;
      tmp[1] = pool[base + 1]!;
      tmp[2] = pool[base + 2]!;
      const cmp = compareKeys(myKey, evaluateHand(tmp).key);
      if (cmp < 0) {
        beaten = true;
        break;
      }
      if (cmp === 0) tied = true;
    }
    if (!beaten) score += tied ? 0.5 : 1;
  }
  return score / trials;
}

function knownCardsInView(v: TPView): Card[] {
  const out: Card[] = [];
  for (const h of v.hands) if (Array.isArray(h)) out.push(...h);
  return out;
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
  const p1 = estimateWinProb(myHand, knownCardsInView(v), 1, 80, rng);
  return { t: 'sideshow', accept: p1 >= 0.48 };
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

  // Hard: leverage the 50% blind discount for 1-2 cheap rounds with occasional blind bluffs, then see cards.
  const activeCount = activeSeats(v).length;
  if (contrib <= boot && v.stake <= boot * 2 && rng.next() < 0.65) {
    if (opts.canRaise && activeCount <= 3 && rng.next() < 0.08) return { t: 'raise' };
    return { t: 'call' };
  }
  if (contrib <= boot * 2 && v.stake <= boot && rng.next() < 0.35) {
    return { t: 'call' };
  }
  return opts.canSee ? { t: 'see' } : { t: 'call' };
}

function decideSeen(v: TPView, seat: Seat, level: BotLevel, rng: Rng): TPAction {
  const opts = betOptions(v, seat);
  const myHand = v.hands[seat];
  if (!Array.isArray(myHand) || myHand.length !== 3) return { t: 'call' };
  const ev = evaluateHand(myHand);
  const boot = v.settings.boot;
  const activeCount = activeSeats(v).length;
  const myChips = v.chips[seat]!;

  if (level === 'easy') {
    if (ev.category >= HandCategory.Pair) {
      const r = rng.next();
      if (r < 0.25 && opts.canRaise) return { t: 'raise' };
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
      return opts.canRaise && rng.next() < 0.68 ? { t: 'raise' } : { t: 'call' };
    }
    if (ev.category === HandCategory.Color) {
      if (opts.canShow && v.stake >= boot * 8 && rng.next() < 0.4) return { t: 'show' };
      return opts.canRaise && rng.next() < 0.42 ? { t: 'raise' } : { t: 'call' };
    }
    if (ev.category === HandCategory.Pair) {
      if (high >= 11 && opts.canRaise && rng.next() < 0.35) return { t: 'raise' };
      if (opts.canShow && v.stake >= boot * 4 && rng.next() < 0.45) return { t: 'show' };
      if (v.stake >= boot * 8 && high <= 6 && opts.callAmt > myChips * 0.3) return { t: 'pack' };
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

  // Hard: estimate win probability vs number of active opponents.
  const oppCount = Math.max(1, activeCount - 1);
  const known = knownCardsInView(v);
  const winProb = estimateWinProb(myHand, known, oppCount, 90, rng);
  const win1v1 = oppCount === 1 ? winProb : estimateWinProb(myHand, known, 1, 70, rng);
  const potOdds = opts.callAmt / Math.max(1, v.pot + opts.callAmt);
  const playThreshold = v.stake <= boot ? 0.34 : Math.min(0.64, Math.max(0.42, potOdds * 0.9));

  if (winProb >= 0.72 || ev.category >= HandCategory.Sequence) {
    if (opts.sideshowTarget !== null && oppCount >= 2 && win1v1 >= 0.75 && rng.next() < 0.45) {
      return { t: 'sideshow' };
    }
    if (opts.canShow && v.stake >= boot * 8 && winProb >= 0.65 && rng.next() < 0.4) return { t: 'show' };
    if (opts.canRaise && rng.next() < 0.78) return { t: 'raise' };
    return { t: 'call' };
  }

  if (winProb >= playThreshold) {
    if (opts.sideshowTarget !== null && oppCount >= 2 && win1v1 >= 0.64 && rng.next() < 0.4) {
      return { t: 'sideshow' };
    }
    if (opts.canShow && win1v1 >= 0.56 && (v.stake >= boot * 2 || opts.callAmt >= myChips * 0.25) && rng.next() < 0.45) {
      return { t: 'show' };
    }
    if (opts.canRaise && winProb >= 0.62 && rng.next() < 0.45) return { t: 'raise' };
    return { t: 'call' };
  }

  // Weak hand: cheap show near coinflip, occasional cheap bluff, otherwise pack.
  if (opts.canShow && win1v1 >= 0.48 && opts.callAmt <= myChips * 0.15) return { t: 'show' };
  if (v.stake <= boot && rng.next() < 0.06) return { t: 'call' };
  return { t: 'pack' };
}

export function botMove(s: TPState, seat: Seat, level: BotLevel, rng: Rng, _now: number): TPAction | null {
  const v = view(s, seat);
  if (v.phase === 'handOver' || v.phase === 'over') return null;
  if (v.phase === 'sideshow') {
    if (v.pendingSideshow?.target !== seat) return null;
    return decideSideshow(v, seat, level, rng);
  }
  if (v.phase !== 'play' || v.turn !== seat || v.packed[seat]) return null;
  return v.seen[seat] ? decideSeen(v, seat, level, rng) : decideBlind(v, seat, level, rng);
}
