import { isJoker, rankHigh, rankOf, sortHand, SUITS, type Card } from '../../cards/deck';

export type GroupKind = 'pure' | 'sequence' | 'set' | 'invalid';

export interface GroupingResult {
  groups: Card[][];
  deadwood: Card[];
  points: number;
  /** Uncapped deadwood points (useful for bot heuristics above 80). */
  rawPoints: number;
}

/** True if `c` is a printed joker or matches the wild joker rank. */
export function isWildJoker(c: Card, wildRank: string): boolean {
  return isJoker(c) || c[0] === wildRank;
}

/** Card penalty value: jokers (printed or wild rank) = 0; A, K, Q, J, 10 = 10; 2..9 = face value. */
export function cardPoints(c: Card, wildRank: string): number {
  if (isWildJoker(c, wildRank)) return 0;
  const r = rankOf(c);
  return r === 1 || r >= 10 ? 10 : r;
}

/** Sum of card points (uncapped). */
export function sumPoints(cards: readonly Card[], wildRank: string): number {
  let s = 0;
  for (const c of cards) s += cardPoints(c, wildRank);
  return s;
}

/**
 * Pure sequence: 3+ consecutive cards of the same suit, no printed jokers.
 * A wild-joker-rank card used as its natural self in the run is valid.
 * Ace can be low (A-2-3) or high (Q-K-A), never wrapping (K-A-2 invalid).
 */
export function isPureSequence(cards: readonly Card[]): boolean {
  if (cards.length < 3 || cards.length > 13) return false;
  if (cards.some(isJoker)) return false;
  const suit = cards[0]![1];
  if (!cards.every((c) => c[1] === suit)) return false;

  const low = cards.map(rankOf).sort((a, b) => a - b);
  if (isConsecutiveDistinct(low)) return true;
  if (low[0] === 1) {
    const high = cards.map(rankHigh).sort((a, b) => a - b);
    if (isConsecutiveDistinct(high)) return true;
  }
  return false;
}

function isConsecutiveDistinct(sorted: readonly number[]): boolean {
  for (let i = 1; i < sorted.length; i++) {
    if (sorted[i]! !== sorted[i - 1]! + 1) return false;
  }
  return true;
}

/**
 * Sequence (pure or impure): 3..13 cards of one suit with consecutive ranks,
 * where wild jokers (printed or wildRank) may substitute for missing cards.
 */
export function isSequence(cards: readonly Card[], wildRank: string): boolean {
  if (cards.length < 3 || cards.length > 13) return false;
  const naturals = cards.filter((c) => !isWildJoker(c, wildRank));
  if (naturals.length === 0) return true;
  const suit = naturals[0]![1];
  if (!naturals.every((c) => c[1] === suit)) return false;

  const ranksLow = naturals.map(rankOf);
  if (new Set(ranksLow).size !== ranksLow.length) return false;
  const minLow = Math.min(...ranksLow);
  const maxLow = Math.max(...ranksLow);
  if (maxLow - minLow + 1 <= cards.length) return true;

  if (ranksLow.includes(1)) {
    const ranksHigh = naturals.map(rankHigh);
    const minHigh = Math.min(...ranksHigh);
    const maxHigh = Math.max(...ranksHigh);
    if (maxHigh - minHigh + 1 <= cards.length) return true;
  }
  return false;
}

/**
 * Set: 3 or 4 cards of the same rank and different suits; jokers can fill in.
 * Duplicate suits among non-joker cards are invalid.
 */
export function isSet(cards: readonly Card[], wildRank: string): boolean {
  if (cards.length < 3 || cards.length > 4) return false;
  const naturals = cards.filter((c) => !isWildJoker(c, wildRank));
  if (naturals.length === 0) return true;
  const rank = naturals[0]![0];
  if (!naturals.every((c) => c[0] === rank)) return false;
  return new Set(naturals.map((c) => c[1])).size === naturals.length;
}

/** Classify a group for UI display and declaration checking. */
export function classifyGroup(cards: readonly Card[], wildRank: string): GroupKind {
  if (isPureSequence(cards)) return 'pure';
  if (isSequence(cards, wildRank)) return 'sequence';
  if (isSet(cards, wildRank)) return 'set';
  return 'invalid';
}

/**
 * Valid declaration: all 13 cards in valid melds, at least 2 sequences,
 * and at least 1 of those sequences pure.
 */
export function validateDeclaration(groups: readonly (readonly Card[])[], wildRank: string): boolean {
  let total = 0;
  let pure = 0;
  let seq = 0;
  for (const g of groups) {
    total += g.length;
    const kind = classifyGroup(g, wildRank);
    if (kind === 'invalid') return false;
    if (kind === 'pure') {
      pure++;
      seq++;
    } else if (kind === 'sequence') {
      seq++;
    }
  }
  return total === 13 && pure >= 1 && seq >= 2;
}

// ---------------------------------------------------------------- optimal grouping search

interface PureCand {
  mask: number;
  lsb: number;
}

interface Stage2Cand {
  natMask: number;
  jokers: number;
  isSeq: boolean;
  size: number;
}

interface Stage2Sol {
  rawPoints: number;
  melds: { natMask: number; jokers: number; isSeq: boolean }[];
}

const INF = 1e9;

function lowestBit(mask: number): number {
  return 31 - Math.clz32(mask & -mask);
}

function buildPureCandidates(cards: readonly Card[]): PureCand[] {
  const seen = new Set<number>();
  const out: PureCand[] = [];
  for (const suit of SUITS) {
    const suitIdx: number[] = [];
    for (let i = 0; i < cards.length; i++) {
      const c = cards[i]!;
      if (!isJoker(c) && c[1] === suit) suitIdx.push(i);
    }
    if (suitIdx.length < 3) continue;

    for (const aceHigh of [false, true]) {
      const byRank = new Map<number, number[]>();
      for (const idx of suitIdx) {
        const r = aceHigh ? rankHigh(cards[idx]!) : rankOf(cards[idx]!);
        const arr = byRank.get(r);
        if (arr) arr.push(idx);
        else byRank.set(r, [idx]);
      }
      if (aceHigh && !byRank.has(14)) continue;

      const minR = aceHigh ? 2 : 1;
      const maxR = aceHigh ? 14 : 13;
      for (let start = minR; start <= maxR - 2; start++) {
        if (!byRank.has(start)) continue;
        // Generate runs of length 3..5 (any run >= 6 splits into runs of length 3..5).
        let masks = byRank.get(start)!.map((i) => 1 << i);
        for (let len = 2; len <= 5; len++) {
          const r = start + len - 1;
          const next = byRank.get(r);
          if (!next) break;
          const nextMasks: number[] = [];
          for (const m of masks) {
            for (const i of next) nextMasks.push(m | (1 << i));
          }
          masks = nextMasks;
          if (len >= 3) {
            for (const m of masks) {
              if (!seen.has(m)) {
                seen.add(m);
                out.push({ mask: m, lsb: lowestBit(m) });
              }
            }
          }
        }
      }
    }
  }
  return out;
}

function buildStage2Candidates(cards: readonly Card[], wildRank: string, totalJokers: number): Stage2Cand[] {
  const out: Stage2Cand[] = [];
  const seenKey = new Set<string>();
  const pushCand = (natMask: number, jokers: number, isSeq: boolean, size: number) => {
    if (jokers > totalJokers) return;
    const key = `${natMask}|${jokers}|${isSeq ? 1 : 0}`;
    if (seenKey.has(key)) return;
    seenKey.add(key);
    out.push({ natMask, jokers, isSeq, size });
  };

  // Impure sequences from non-wild naturals.
  for (const suit of SUITS) {
    const suitIdx: number[] = [];
    for (let i = 0; i < cards.length; i++) {
      const c = cards[i]!;
      if (!isWildJoker(c, wildRank) && c[1] === suit) suitIdx.push(i);
    }
    if (suitIdx.length === 0) continue;

    for (const aceHigh of [false, true]) {
      const byRank = new Map<number, number[]>();
      for (const idx of suitIdx) {
        const r = aceHigh ? rankHigh(cards[idx]!) : rankOf(cards[idx]!);
        const arr = byRank.get(r);
        if (arr) arr.push(idx);
        else byRank.set(r, [idx]);
      }
      if (aceHigh && !byRank.has(14)) continue;

      const minR = aceHigh ? 2 : 1;
      const maxR = aceHigh ? 14 : 13;

      // Windows of length 3..5 where missing ranks <= totalJokers.
      // Enumerate subsets of ranks present in [start..end] so we can skip a rank if needed for a set.
      for (let start = minR; start <= maxR - 2; start++) {
        for (let len = 3; len <= 5; len++) {
          const end = start + len - 1;
          if (end > maxR) break;
          const presentRanks: number[] = [];
          for (let r = start; r <= end; r++) {
            if (byRank.has(r)) presentRanks.push(r);
          }
          if (presentRanks.length === 0) continue;
          // At least len - totalJokers ranks must be picked from presentRanks.
          const minPick = Math.max(1, len - totalJokers);
          if (presentRanks.length < minPick) continue;

          const enumPick = (pos: number, count: number, mask: number) => {
            if (pos === presentRanks.length) {
              if (count >= minPick) {
                const jokers = len - count;
                pushCand(mask, jokers, true, len);
              }
              return;
            }
            if (count + (presentRanks.length - pos) < minPick) return;
            // Skip this rank (only useful if we have enough jokers to cover the gap).
            if (count + (presentRanks.length - pos - 1) >= minPick) {
              enumPick(pos + 1, count, mask);
            }
            for (const idx of byRank.get(presentRanks[pos]!)!) {
              enumPick(pos + 1, count + 1, mask | (1 << idx));
            }
          };
          enumPick(0, 0, 0);
        }
      }
    }
  }

  // Sets from non-wild naturals (size 3 or 4).
  const byRankSuit = new Map<string, Map<string, number[]>>();
  for (let i = 0; i < cards.length; i++) {
    const c = cards[i]!;
    if (isWildJoker(c, wildRank)) continue;
    let suitMap = byRankSuit.get(c[0]!);
    if (!suitMap) {
      suitMap = new Map();
      byRankSuit.set(c[0]!, suitMap);
    }
    const arr = suitMap.get(c[1]!);
    if (arr) arr.push(i);
    else suitMap.set(c[1]!, [i]);
  }
  for (const suitMap of byRankSuit.values()) {
    const suitLists = [...suitMap.values()];
    // Any non-empty subset of distinct suits (1..4) padded with jokers to 3 or 4.
    const enumSuits = (pos: number, count: number, mask: number) => {
      if (pos === suitLists.length) {
        if (count === 0) return;
        for (const targetSize of [3, 4]) {
          if (count <= targetSize) {
            pushCand(mask, targetSize - count, false, targetSize);
          }
        }
        return;
      }
      enumSuits(pos + 1, count, mask);
      if (count < 4) {
        for (const idx of suitLists[pos]!) {
          enumSuits(pos + 1, count + 1, mask | (1 << idx));
        }
      }
    };
    enumSuits(0, 0, 0);
  }

  return out;
}

function searchOptimal(cards: readonly Card[], wildRank: string, requirePureAndSeq: boolean): GroupingResult {
  const n = cards.length;
  if (n === 0) return { groups: [], deadwood: [], points: 0, rawPoints: 0 };

  const pts = cards.map((c) => cardPoints(c, wildRank));
  let totalRaw = 0;
  for (const p of pts) totalRaw += p;

  let nonWildMask = 0;
  let totalJokers = 0;
  for (let i = 0; i < n; i++) {
    if (isWildJoker(cards[i]!, wildRank)) totalJokers++;
    else nonWildMask |= 1 << i;
  }

  const pureCands = buildPureCandidates(cards);
  const pureByLsb: PureCand[][] = Array.from({ length: n }, () => []);
  for (const c of pureCands) pureByLsb[c.lsb]!.push(c);

  const s2Cands = buildStage2Candidates(cards, wildRank, totalJokers);
  const s2ByLsb: Stage2Cand[][] = Array.from({ length: n }, () => []);
  for (const c of s2Cands) {
    if (c.natMask !== 0) s2ByLsb[lowestBit(c.natMask)]!.push(c);
  }

  // Memoize Stage 2 over (remNatMask, jAvail, hasSecondSeq).
  const memo = new Map<number, Stage2Sol>();

  const solveS2 = (remMask: number, jAvail: number, hasSecondSeq: boolean): Stage2Sol => {
    if (remMask === 0) {
      if (hasSecondSeq) return { rawPoints: 0, melds: [] };
      if (jAvail >= 3) return { rawPoints: 0, melds: [{ natMask: 0, jokers: 3, isSeq: true }] };
      return { rawPoints: INF, melds: [] };
    }
    const key = ((remMask << 5) | jAvail) * 2 + (hasSecondSeq ? 1 : 0);
    const hit = memo.get(key);
    if (hit) return hit;

    const first = lowestBit(remMask);
    const restMask = remMask ^ (1 << first);

    // Option 1: leave `first` as deadwood.
    const skipSub = solveS2(restMask, jAvail, hasSecondSeq);
    let bestPts = skipSub.rawPoints < INF ? skipSub.rawPoints + pts[first]! : INF;
    let bestMelds = skipSub.melds;

    // Option 2: include `first` in a Stage 2 meld.
    for (const c of s2ByLsb[first]!) {
      if (c.jokers > jAvail) continue;
      if ((c.natMask & remMask) !== c.natMask) continue;
      const sub = solveS2(remMask ^ c.natMask, jAvail - c.jokers, hasSecondSeq || c.isSeq);
      if (sub.rawPoints < bestPts || (sub.rawPoints === bestPts && sub.melds.length + 1 > bestMelds.length)) {
        bestPts = sub.rawPoints;
        bestMelds = [{ natMask: c.natMask, jokers: c.jokers, isSeq: c.isSeq }, ...sub.melds];
      }
    }

    const res: Stage2Sol = { rawPoints: bestPts, melds: bestMelds };
    memo.set(key, res);
    return res;
  };

  let bestRaw = totalRaw;
  let bestPureMasks: number[] = [];
  let bestS2Melds: { natMask: number; jokers: number; isSeq: boolean }[] = [];

  const chosenPure: number[] = [];

  const evaluatePureSubset = (usedPureMask: number) => {
    const pureCount = chosenPure.length;
    if (requirePureAndSeq && pureCount === 0) return;

    const remNatMask = nonWildMask & ~usedPureMask;
    let jAvail = 0;
    for (let i = 0; i < n; i++) {
      if ((usedPureMask & (1 << i)) === 0 && isWildJoker(cards[i]!, wildRank)) jAvail++;
    }

    if (requirePureAndSeq) {
      if (pureCount === 1) {
        // First check if we can form a 2nd sequence in Stage 2.
        const s2 = solveS2(remNatMask, jAvail, false);
        if (s2.rawPoints < bestRaw || (s2.rawPoints === bestRaw && pureCount + s2.melds.length > bestPureMasks.length + bestS2Melds.length)) {
          bestRaw = s2.rawPoints;
          bestPureMasks = chosenPure.slice();
          bestS2Melds = s2.melds;
        }
        // Fallback: no 2nd sequence, so only the pure sequence doesn't count.
        let nonPurePts = 0;
        for (let i = 0; i < n; i++) {
          if (remNatMask & (1 << i)) nonPurePts += pts[i]!;
        }
        if (nonPurePts < bestRaw || (nonPurePts === bestRaw && bestPureMasks.length === 0)) {
          bestRaw = nonPurePts;
          bestPureMasks = chosenPure.slice();
          bestS2Melds = [];
        }
      } else {
        // pureCount >= 2: already have >= 2 sequences.
        const s2 = solveS2(remNatMask, jAvail, true);
        if (s2.rawPoints < bestRaw || (s2.rawPoints === bestRaw && pureCount + s2.melds.length > bestPureMasks.length + bestS2Melds.length)) {
          bestRaw = s2.rawPoints;
          bestPureMasks = chosenPure.slice();
          bestS2Melds = s2.melds;
        }
      }
    } else {
      // Visual grouping: allow any melds even without 2 sequences.
      const s2 = solveS2(remNatMask, jAvail, true);
      if (s2.rawPoints < bestRaw || (s2.rawPoints === bestRaw && pureCount + s2.melds.length > bestPureMasks.length + bestS2Melds.length)) {
        bestRaw = s2.rawPoints;
        bestPureMasks = chosenPure.slice();
        bestS2Melds = s2.melds;
      }
    }
  };

  const dfsPure = (bit: number, usedMask: number) => {
    // Advance to next unused bit that has pure candidates.
    while (bit < n && ((usedMask & (1 << bit)) !== 0 || pureByLsb[bit]!.length === 0)) bit++;
    if (bit >= n) {
      evaluatePureSubset(usedMask);
      return;
    }
    // Try each pure sequence starting at `bit`.
    for (const c of pureByLsb[bit]!) {
      if ((c.mask & usedMask) !== 0) continue;
      chosenPure.push(c.mask);
      dfsPure(bit + 1, usedMask | c.mask);
      chosenPure.pop();
    }
    // Or skip `bit`.
    dfsPure(bit + 1, usedMask);
  };

  dfsPure(0, 0);

  // Reconstruct Card[][] groups and deadwood.
  let usedMask = 0;
  const pureGroups: Card[][] = [];
  for (const pm of bestPureMasks) {
    usedMask |= pm;
    const grp: Card[] = [];
    for (let i = 0; i < n; i++) if (pm & (1 << i)) grp.push(cards[i]!);
    pureGroups.push(sortSequenceForDisplay(grp));
  }

  // Collect available joker indices (not used in pure sequences).
  const availJokerIndices: number[] = [];
  for (let i = 0; i < n; i++) {
    if ((usedMask & (1 << i)) === 0 && isWildJoker(cards[i]!, wildRank)) {
      availJokerIndices.push(i);
    }
  }
  let jPtr = 0;
  const otherGroups: { cards: Card[]; isSeq: boolean }[] = [];
  for (const m of bestS2Melds) {
    usedMask |= m.natMask;
    const grp: Card[] = [];
    for (let i = 0; i < n; i++) if (m.natMask & (1 << i)) grp.push(cards[i]!);
    const ordered = m.isSeq ? sortSequenceForDisplay(grp) : sortHand(grp);
    for (let k = 0; k < m.jokers; k++) {
      const ji = availJokerIndices[jPtr++]!;
      usedMask |= 1 << ji;
      ordered.push(cards[ji]!);
    }
    otherGroups.push({ cards: ordered, isSeq: m.isSeq });
  }

  // Fold any leftover jokers into existing melds if possible (important for 13-card declarations
  // where a spare 0-pt joker must live inside a meld), or form a 3+ joker sequence.
  const leftoverJokers: { card: Card; idx: number }[] = [];
  while (jPtr < availJokerIndices.length) {
    const ji = availJokerIndices[jPtr++]!;
    usedMask |= 1 << ji;
    leftoverJokers.push({ card: cards[ji]!, idx: ji });
  }
  if (leftoverJokers.length > 0) {
    const remaining = leftoverJokers.slice();
    if (!requirePureAndSeq || pureGroups.length >= 2 || otherGroups.some((og) => og.isSeq)) {
      // Prefer attaching to existing impure sequences or sets of size < 4.
      for (const og of otherGroups) {
        while (remaining.length > 0) {
          const cap = og.isSeq ? 13 : 4;
          if (og.cards.length >= cap) break;
          og.cards.push(remaining.shift()!.card);
        }
      }
      // If we have >= 2 pure sequences, we can sacrifice purity of one (if < 13) to absorb leftover jokers.
      if (remaining.length > 0 && pureGroups.length >= 2) {
        const target = pureGroups[pureGroups.length - 1]!;
        while (remaining.length > 0 && target.length < 13) {
          target.push(remaining.shift()!.card);
        }
      }
      if (remaining.length >= 3) {
        otherGroups.push({ cards: remaining.splice(0, remaining.length).map((x) => x.card), isSeq: true });
      }
    }
    // Any still remaining jokers go to deadwood (0 points).
    for (const j of remaining) {
      usedMask &= ~(1 << j.idx);
    }
  }

  const groups: Card[][] = [...pureGroups, ...otherGroups.map((g) => g.cards)];
  const deadwood: Card[] = [];
  for (let i = 0; i < n; i++) {
    if ((usedMask & (1 << i)) === 0) deadwood.push(cards[i]!);
  }

  // Verify consistency: if requirePureAndSeq and no 2nd sequence, groups has only pureGroups (or empty).
  return {
    groups,
    deadwood: sortHand(deadwood),
    points: Math.min(80, bestRaw),
    rawPoints: bestRaw,
  };
}

/** Sort cards of a sequence cleanly (handling Ace-low vs Ace-high). */
function sortSequenceForDisplay(cards: readonly Card[]): Card[] {
  const hasAce = cards.some((c) => rankOf(c) === 1);
  const hasHigh = cards.some((c) => rankOf(c) >= 12);
  const aceHigh = hasAce && hasHigh && !cards.some((c) => rankOf(c) === 2);
  return sortHand(cards, { aceHigh, bySuit: true });
}

/**
 * Optimal Indian Rummy grouping search for scoring (official rules):
 * - No pure sequence: all cards count (groups=[], points = min(80, sum)).
 * - Pure sequence but no 2nd sequence: all non-pure-sequence cards count.
 * - Pure sequence + 2nd sequence: only ungrouped cards count, capped at 80.
 */
export function bestGrouping(cards: readonly Card[], wildRank: string): GroupingResult {
  return searchOptimal(cards, wildRank, true);
}

/**
 * Visual meld grouping (for UI Sort button & bot partial-meld evaluation):
 * groups pure sequences, impure sequences, and sets even before 2 sequences exist.
 */
export function visualGrouping(cards: readonly Card[], wildRank: string): GroupingResult {
  return searchOptimal(cards, wildRank, false);
}
