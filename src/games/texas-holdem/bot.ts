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

function liveOpponents(v: THView, seat: Seat): number {
  let count = 0;
  for (let i = 0; i < v.names.length; i++) {
    if (i !== seat && !v.folded[i] && !v.busted[i]) count++;
  }
  return count;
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

function isScaryBoard(community: readonly Card[]): boolean {
  if (community.length < 3) return false;
  const suitCnt = new Map<string, number>();
  const rankCnt = new Map<number, number>();
  let maxRank = 0;
  for (const c of community) {
    const s = suitOf(c)!;
    suitCnt.set(s, (suitCnt.get(s) ?? 0) + 1);
    const r = rankHigh(c);
    rankCnt.set(r, (rankCnt.get(r) ?? 0) + 1);
    if (r > maxRank) maxRank = r;
  }
  for (const cnt of suitCnt.values()) if (cnt >= 3) return true;
  for (const cnt of rankCnt.values()) if (cnt >= 2 && maxRank >= 12) return true;
  const uniq = [...rankCnt.keys()].sort((a, b) => a - b);
  if (uniq.length >= 3 && uniq[uniq.length - 1]! - uniq[0]! <= 4) return true;
  return false;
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

function hardBot(v: THView, seat: Seat, rng: Rng): THAction {
  const hole = v.holeCards[seat];
  if (!Array.isArray(hole) || hole.length < 2) return callOrCheck(v);

  const numOpps = liveOpponents(v, seat);
  const pot = Math.max(v.bb, totalPot(v));
  const toCall = v.toCall;
  const highBet = Math.max(...v.bets);
  const pos = positionScore(v, seat);
  const myStack = v.stacks[seat]!;
  const potOdds = toCall > 0 ? toCall / (pot + toCall) : 0;

  // Monte Carlo equity (~280 samples, < 2ms).
  const eq = estimateEquity(hole, v.community, numOpps, rng, 280);
  const fairShare = 1 / (numOpps + 1);

  if (v.street === 'preflop') {
    const preStr = preflopStrength(hole[0]!, hole[1]!);
    const facingRaise = highBet > v.bb * 1.1;
    // Count limpers to scale open-raise size.
    const limpers = v.bets.filter((b, i) => i !== v.sbSeat && i !== v.bbSeat && b >= v.bb).length;

    if (toCall === 0) {
      // BB option when everyone limped.
      if (v.canRaise && (eq >= fairShare * 1.25 || preStr >= 0.72)) {
        return raiseOrCall(v, v.bb * (3 + limpers));
      }
      return { t: 'check' };
    }

    if (!facingRaise) {
      // Open-raise or fold/call vs blinds.
      const raiseThreshold = Math.max(fairShare * 1.15, 0.54 - pos * 0.14);
      if (v.canRaise && (preStr >= raiseThreshold || eq >= fairShare * 1.32)) {
        return raiseOrCall(v, v.bb * (2.5 + limpers));
      }
      // Small blind / button call with speculative suited/connected equity and good pot odds.
      if (eq >= potOdds + 0.04 && preStr >= 0.44 - pos * 0.08) return { t: 'call' };
      return { t: 'fold' };
    }

    // Facing a preflop raise: tighten range proportional to raise size.
    const raiseMult = highBet / v.bb;
    const rangePenalty = Math.min(0.14, (raiseMult - 2) * 0.025 + (1 - pos) * 0.03);
    const adjEq = eq - rangePenalty;

    if (v.canRaise && preStr >= 0.85 && raiseMult <= 5) {
      return raiseOrCall(v, highBet * 2.8);
    }
    // Commit with monster hands even vs big raises.
    if (preStr >= 0.88) return { t: 'call' };
    if (adjEq >= potOdds + 0.03 && (preStr >= 0.58 || toCall <= myStack * 0.15)) {
      return { t: 'call' };
    }
    return { t: 'fold' };
  }

  // Postflop: Monte Carlo equity + pot odds + position + sizing + semi-bluffs/bluffs.
  const { flushDraw, oesd } = detectDraws(hole, v.community);
  const hasStrongDraw = flushDraw || oesd;
  const scary = isScaryBoard(v.community);

  if (toCall === 0) {
    // Value bet 1/2 - 3/4 pot with strong equity vs live opponents.
    const valueThresh = Math.max(0.54, fairShare * 1.35 - pos * 0.04);
    if (v.canRaise && eq >= valueThresh) {
      const frac = 0.5 + rng.next() * 0.25; // 50%..75% pot
      const target = Math.max(v.minRaiseTo, pot * frac);
      // If SPR is low with top equity, commit all-in.
      if (myStack <= pot * 1.1 && eq >= 0.7) return raiseOrCall(v, v.maxRaiseTo);
      return raiseOrCall(v, target);
    }
    // Semi-bluff with strong draws against 1-2 opponents.
    if (v.canRaise && hasStrongDraw && numOpps <= 2 && rng.next() < 0.35 + pos * 0.1) {
      return raiseOrCall(v, Math.max(v.minRaiseTo, pot * 0.55));
    }
    // Occasional bluff on scary boards in position against 1-2 opponents.
    if (v.canRaise && scary && numOpps <= 2 && pos >= 0.5 && eq < 0.28 && rng.next() < 0.16) {
      return raiseOrCall(v, Math.max(v.minRaiseTo, pot * 0.6));
    }
    return { t: 'check' };
  }

  // Facing a bet or raise postflop.
  const betToPot = toCall / Math.max(1, pot);
  const rangePenalty = Math.min(0.18, betToPot * 0.12 + (1 - pos) * 0.025);
  const adjEq = eq > 0.8 ? eq : Math.max(0.01, eq - rangePenalty);

  // Value raise 1/2 - 3/4 pot with very strong hands (avoid raising wars unless near nuts).
  const raiseValueThresh = Math.max(0.68, fairShare * 1.75);
  if (v.canRaise && adjEq >= raiseValueThresh && (highBet <= pot * 0.9 || eq >= 0.82)) {
    const raiseTo = highBet + pot * (0.55 + rng.next() * 0.2);
    return raiseOrCall(v, raiseTo);
  }

  // Occasional semi-bluff raise on flop with a strong draw vs manageable bet.
  if (v.canRaise && v.community.length === 3 && hasStrongDraw && numOpps <= 2 && betToPot <= 0.65 && rng.next() < 0.18) {
    return raiseOrCall(v, highBet + pot * 0.6);
  }

  // Fold weak hands to big bets; call when equity beats pot odds.
  const callMargin = betToPot > 0.8 ? 0.05 : 0.02;
  if (adjEq >= potOdds + callMargin) {
    return { t: 'call' };
  }
  return { t: 'fold' };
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
