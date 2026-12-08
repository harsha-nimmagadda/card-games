/**
 * Teen Patti 3-card hand ranking and comparison. Pure, no DOM.
 *
 * Categories (high to low):
 *   6: Trail (three of a kind; AAA highest, 222 lowest)
 *   5: Pure sequence (straight flush)
 *   4: Sequence (straight)
 *   3: Color (flush)
 *   2: Pair
 *   1: High card
 *
 * Sequences (high to low): A-K-Q (14) > A-2-3 (13) > K-Q-J (12) > ... > 4-3-2 (3).
 */
import { rankHigh, suitOf, type Card } from '../../cards/deck';

export const enum HandCategory {
  HighCard = 1,
  Pair = 2,
  Color = 3,
  Sequence = 4,
  PureSequence = 5,
  Trail = 6,
}

export interface HandEval {
  category: HandCategory;
  /** Lexicographic comparison tuple: [category, ...tiebreakers] (higher is better). */
  key: number[];
  /** Short category name, e.g. 'Pure Sequence'. */
  categoryName: string;
  /** Descriptive hand name, e.g. 'Pure Sequence (A-K-Q)', 'Trail of Aces'. */
  name: string;
}

const RANK_SHORT: Record<number, string> = {
  14: 'A',
  13: 'K',
  12: 'Q',
  11: 'J',
  10: '10',
  9: '9',
  8: '8',
  7: '7',
  6: '6',
  5: '5',
  4: '4',
  3: '3',
  2: '2',
};

const RANK_PLURAL: Record<number, string> = {
  14: 'Aces',
  13: 'Kings',
  12: 'Queens',
  11: 'Jacks',
  10: '10s',
  9: '9s',
  8: '8s',
  7: '7s',
  6: '6s',
  5: '5s',
  4: '4s',
  3: '3s',
  2: '2s',
};

function seqScore(r0: number, r1: number, r2: number): number {
  if (r0 === 14 && r1 === 13 && r2 === 12) return 14; // A-K-Q
  if (r0 === 14 && r1 === 3 && r2 === 2) return 13; // A-2-3
  if (r0 === r1 + 1 && r1 === r2 + 1) return r0 - 1; // K-Q-J (12) down to 4-3-2 (3)
  return 0;
}

function seqLabel(r0: number, r1: number, r2: number): string {
  if (r0 === 14 && r1 === 3 && r2 === 2) return 'A-2-3';
  return `${RANK_SHORT[r0]}-${RANK_SHORT[r1]}-${RANK_SHORT[r2]}`;
}

/** Evaluate a 3-card Teen Patti hand. */
export function evaluateHand(cards: readonly Card[]): HandEval {
  if (cards.length !== 3) throw new Error(`Expected 3 cards, got ${cards.length}`);
  const c0 = cards[0]!;
  const c1 = cards[1]!;
  const c2 = cards[2]!;
  const ranks = [rankHigh(c0), rankHigh(c1), rankHigh(c2)].sort((a, b) => b - a);
  const r0 = ranks[0]!;
  const r1 = ranks[1]!;
  const r2 = ranks[2]!;
  const s0 = suitOf(c0);
  const s1 = suitOf(c1);
  const s2 = suitOf(c2);
  const isFlush = s0 !== null && s0 === s1 && s1 === s2;
  const seq = seqScore(r0, r1, r2);

  if (r0 === r1 && r1 === r2) {
    return {
      category: HandCategory.Trail,
      key: [HandCategory.Trail, r0],
      categoryName: 'Trail',
      name: `Trail of ${RANK_PLURAL[r0]}`,
    };
  }
  if (isFlush && seq > 0) {
    return {
      category: HandCategory.PureSequence,
      key: [HandCategory.PureSequence, seq],
      categoryName: 'Pure Sequence',
      name: `Pure Sequence (${seqLabel(r0, r1, r2)})`,
    };
  }
  if (seq > 0) {
    return {
      category: HandCategory.Sequence,
      key: [HandCategory.Sequence, seq],
      categoryName: 'Sequence',
      name: `Sequence (${seqLabel(r0, r1, r2)})`,
    };
  }
  if (isFlush) {
    return {
      category: HandCategory.Color,
      key: [HandCategory.Color, r0, r1, r2],
      categoryName: 'Color',
      name: `Color (${RANK_SHORT[r0]} high)`,
    };
  }
  if (r0 === r1 || r1 === r2) {
    const pairRank = r1;
    const kicker = r0 === r1 ? r2 : r0;
    return {
      category: HandCategory.Pair,
      key: [HandCategory.Pair, pairRank, kicker],
      categoryName: 'Pair',
      name: `Pair of ${RANK_PLURAL[pairRank]}`,
    };
  }
  return {
    category: HandCategory.HighCard,
    key: [HandCategory.HighCard, r0, r1, r2],
    categoryName: 'High Card',
    name: `High Card (${RANK_SHORT[r0]})`,
  };
}

/** Compare two evaluated keys: >0 if a > b, <0 if a < b, 0 if tied. */
export function compareKeys(a: readonly number[], b: readonly number[]): number {
  const len = Math.min(a.length, b.length);
  for (let i = 0; i < len; i++) {
    const diff = a[i]! - b[i]!;
    if (diff !== 0) return diff;
  }
  return a.length - b.length;
}

/** Compare two 3-card Teen Patti hands: >0 if a beats b, <0 if b beats a, 0 if identical ranks across suits. */
export function compareHands(a: readonly Card[], b: readonly Card[]): number {
  return compareKeys(evaluateHand(a).key, evaluateHand(b).key);
}
