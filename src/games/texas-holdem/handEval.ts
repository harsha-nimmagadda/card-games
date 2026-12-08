import { rankHigh, suitOf, type Card } from '../../cards/deck';

export const enum HandCategory {
  HighCard = 0,
  OnePair = 1,
  TwoPair = 2,
  ThreeOfAKind = 3,
  Straight = 4,
  Flush = 5,
  FullHouse = 6,
  FourOfAKind = 7,
  StraightFlush = 8,
}

export interface HandEval {
  /** Comparable integer score: higher = stronger hand, equal = exact tie. */
  score: number;
  category: HandCategory;
  /** Human-readable name, e.g. "Full house, Kings over Sevens". */
  name: string;
  /** The exact 5 cards forming the best hand, ordered primary-first then high-to-low. */
  cards: Card[];
}

const RANK_SINGULAR: Record<number, string> = {
  2: 'Two',
  3: 'Three',
  4: 'Four',
  5: 'Five',
  6: 'Six',
  7: 'Seven',
  8: 'Eight',
  9: 'Nine',
  10: 'Ten',
  11: 'Jack',
  12: 'Queen',
  13: 'King',
  14: 'Ace',
};

const RANK_PLURAL: Record<number, string> = {
  2: 'Twos',
  3: 'Threes',
  4: 'Fours',
  5: 'Fives',
  6: 'Sixes',
  7: 'Sevens',
  8: 'Eights',
  9: 'Nines',
  10: 'Tens',
  11: 'Jacks',
  12: 'Queens',
  13: 'Kings',
  14: 'Aces',
};

const SUIT_INDEX: Record<string, number> = { S: 0, H: 1, D: 2, C: 3 };

/** Encode card to 0..51 integer: (rank - 2) * 4 + suitIndex. */
export function cardToInt(c: Card): number {
  const r = rankHigh(c);
  const s = suitOf(c);
  if (r < 2 || !s) throw new Error(`Invalid standard card: ${c}`);
  return (r - 2) * 4 + SUIT_INDEX[s]!;
}

const encode = (cat: HandCategory, r0: number, r1 = 0, r2 = 0, r3 = 0, r4 = 0): number =>
  (cat << 20) | (r0 << 16) | (r1 << 12) | (r2 << 8) | (r3 << 4) | r4;

/** Evaluate an exact 5-card hand, returning score, category, name, and ordered cards. */
function eval5(cards: readonly Card[]): HandEval {
  const entries = cards.map((card) => ({ card, rank: rankHigh(card), suit: suitOf(card)! }));
  entries.sort((a, b) => b.rank - a.rank);

  const isFlush = entries.every((e) => e.suit === entries[0]!.suit);

  // Check straight (including wheel A-2-3-4-5).
  const ranks = entries.map((e) => e.rank);
  const uniqueRanks = new Set(ranks);
  let straightHigh = 0;
  let orderedEntries = entries;
  if (uniqueRanks.size === 5) {
    if (ranks[0]! - ranks[4]! === 4) {
      straightHigh = ranks[0]!;
    } else if (ranks[0] === 14 && ranks[1] === 5 && ranks[2] === 4 && ranks[3] === 3 && ranks[4] === 2) {
      straightHigh = 5;
      // Order wheel 5-4-3-2-A
      orderedEntries = [entries[1]!, entries[2]!, entries[3]!, entries[4]!, entries[0]!];
    }
  }

  if (isFlush && straightHigh > 0) {
    const score = encode(HandCategory.StraightFlush, straightHigh);
    const name = straightHigh === 14 ? 'Royal flush' : `Straight flush, ${RANK_SINGULAR[straightHigh]} high`;
    return { score, category: HandCategory.StraightFlush, name, cards: orderedEntries.map((e) => e.card) };
  }

  // Group by rank count (ordered by count desc, then rank desc).
  const groups = new Map<number, typeof entries>();
  for (const e of entries) {
    const list = groups.get(e.rank);
    if (list) list.push(e);
    else groups.set(e.rank, [e]);
  }
  const sortedGroups = [...groups.entries()].sort((a, b) => b[1].length - a[1].length || b[0] - a[0]);

  const g0 = sortedGroups[0]!;
  const g1 = sortedGroups[1];

  if (g0[1].length === 4) {
    const q = g0[0];
    const k = g1![0];
    return {
      score: encode(HandCategory.FourOfAKind, q, k),
      category: HandCategory.FourOfAKind,
      name: `Four of a kind, ${RANK_PLURAL[q]}`,
      cards: [...g0[1], ...g1![1]].map((e) => e.card),
    };
  }

  if (g0[1].length === 3 && g1 && g1[1].length === 2) {
    const over = g0[0];
    const under = g1[0];
    return {
      score: encode(HandCategory.FullHouse, over, under),
      category: HandCategory.FullHouse,
      name: `Full house, ${RANK_PLURAL[over]} over ${RANK_PLURAL[under]}`,
      cards: [...g0[1], ...g1[1]].map((e) => e.card),
    };
  }

  if (isFlush) {
    return {
      score: encode(HandCategory.Flush, ranks[0]!, ranks[1]!, ranks[2]!, ranks[3]!, ranks[4]!),
      category: HandCategory.Flush,
      name: `Flush, ${RANK_SINGULAR[ranks[0]!]} high`,
      cards: entries.map((e) => e.card),
    };
  }

  if (straightHigh > 0) {
    return {
      score: encode(HandCategory.Straight, straightHigh),
      category: HandCategory.Straight,
      name: `Straight, ${RANK_SINGULAR[straightHigh]} high`,
      cards: orderedEntries.map((e) => e.card),
    };
  }

  if (g0[1].length === 3) {
    const trips = g0[0];
    const k0 = sortedGroups[1]![0];
    const k1 = sortedGroups[2]![0];
    return {
      score: encode(HandCategory.ThreeOfAKind, trips, k0, k1),
      category: HandCategory.ThreeOfAKind,
      name: `Three of a kind, ${RANK_PLURAL[trips]}`,
      cards: sortedGroups.flatMap((g) => g[1]).map((e) => e.card),
    };
  }

  if (g0[1].length === 2 && g1 && g1[1].length === 2) {
    const hi = g0[0];
    const lo = g1[0];
    const k = sortedGroups[2]![0];
    return {
      score: encode(HandCategory.TwoPair, hi, lo, k),
      category: HandCategory.TwoPair,
      name: `Two pair, ${RANK_PLURAL[hi]} and ${RANK_PLURAL[lo]}`,
      cards: sortedGroups.flatMap((g) => g[1]).map((e) => e.card),
    };
  }

  if (g0[1].length === 2) {
    const pair = g0[0];
    const k0 = sortedGroups[1]![0];
    const k1 = sortedGroups[2]![0];
    const k2 = sortedGroups[3]![0];
    return {
      score: encode(HandCategory.OnePair, pair, k0, k1, k2),
      category: HandCategory.OnePair,
      name: `Pair of ${RANK_PLURAL[pair]}`,
      cards: sortedGroups.flatMap((g) => g[1]).map((e) => e.card),
    };
  }

  return {
    score: encode(HandCategory.HighCard, ranks[0]!, ranks[1]!, ranks[2]!, ranks[3]!, ranks[4]!),
    category: HandCategory.HighCard,
    name: `High card, ${RANK_SINGULAR[ranks[0]!]}`,
    cards: entries.map((e) => e.card),
  };
}

/**
 * Evaluate the best 5-card poker hand from 5–7 cards.
 */
export function evaluateHand(cards: readonly Card[]): HandEval {
  const n = cards.length;
  if (n < 5) throw new Error(`evaluateHand requires at least 5 cards (got ${n})`);
  if (n === 5) return eval5(cards);

  let best: HandEval | null = null;
  const pick5: Card[] = ['', '', '', '', ''];
  for (let a = 0; a <= n - 5; a++) {
    pick5[0] = cards[a]!;
    for (let b = a + 1; b <= n - 4; b++) {
      pick5[1] = cards[b]!;
      for (let c = b + 1; c <= n - 3; c++) {
        pick5[2] = cards[c]!;
        for (let d = c + 1; d <= n - 2; d++) {
          pick5[3] = cards[d]!;
          for (let e = d + 1; e <= n - 1; e++) {
            pick5[4] = cards[e]!;
            const ev = eval5(pick5);
            if (!best || ev.score > best.score) best = ev;
          }
        }
      }
    }
  }
  return best!;
}

// Reusable scratch buffers for zero-allocation 7-card fast evaluation (Monte Carlo).
const _suitCount = new Int32Array(4);
const _suitMask = new Int32Array(4);
const _rankCount = new Int32Array(15);

function straightFromMask(mask: number): number {
  for (let r = 14; r >= 5; r--) {
    if (((mask >> (r - 4)) & 0x1f) === 0x1f) return r;
  }
  return 0;
}

/**
 * Fast, zero-allocation 7-card score using encoded card integers (0..51 from `cardToInt`).
 * Produces the exact same comparable score as `evaluateHand(cards).score`.
 */
export function score7Fast(c0: number, c1: number, c2: number, c3: number, c4: number, c5: number, c6: number): number {
  _suitCount[0] = 0;
  _suitCount[1] = 0;
  _suitCount[2] = 0;
  _suitCount[3] = 0;
  _suitMask[0] = 0;
  _suitMask[1] = 0;
  _suitMask[2] = 0;
  _suitMask[3] = 0;
  for (let r = 2; r <= 14; r++) _rankCount[r] = 0;

  let allMask = 0;

  // Unrolled accumulation of the 7 cards.
  const add = (c: number) => {
    const r = (c >> 2) + 2;
    const s = c & 3;
    const bit = (1 << r) | (r === 14 ? 2 : 0);
    _suitCount[s]!++;
    _suitMask[s]! |= bit;
    _rankCount[r]!++;
    allMask |= bit;
  };
  add(c0);
  add(c1);
  add(c2);
  add(c3);
  add(c4);
  add(c5);
  add(c6);

  // 1. Check flush / straight flush.
  let flushSuit = -1;
  if (_suitCount[0]! >= 5) flushSuit = 0;
  else if (_suitCount[1]! >= 5) flushSuit = 1;
  else if (_suitCount[2]! >= 5) flushSuit = 2;
  else if (_suitCount[3]! >= 5) flushSuit = 3;

  if (flushSuit >= 0) {
    const sm = _suitMask[flushSuit]!;
    const sf = straightFromMask(sm);
    if (sf > 0) return (8 << 20) | (sf << 16);
    // Top 5 cards in flushSuit (ignore wheel bit 1).
    let score = 5 << 20;
    let shift = 16;
    for (let r = 14; r >= 2 && shift >= 0; r--) {
      if ((sm >> r) & 1) {
        score |= r << shift;
        shift -= 4;
      }
    }
    return score;
  }

  // 2. Scan rank multiplicities.
  let quads = 0;
  let trips1 = 0;
  let trips2 = 0;
  let pair1 = 0;
  let pair2 = 0;

  for (let r = 14; r >= 2; r--) {
    const cnt = _rankCount[r]!;
    if (cnt === 4) {
      quads = r;
    } else if (cnt === 3) {
      if (trips1 === 0) trips1 = r;
      else trips2 = r;
    } else if (cnt === 2) {
      if (pair1 === 0) pair1 = r;
      else if (pair2 === 0) pair2 = r;
    }
  }

  if (quads > 0) {
    for (let r = 14; r >= 2; r--) {
      if (r !== quads && _rankCount[r]! > 0) return (7 << 20) | (quads << 16) | (r << 12);
    }
  }

  if (trips1 > 0 && (trips2 > 0 || pair1 > 0)) {
    const under = trips2 > pair1 ? trips2 : pair1;
    return (6 << 20) | (trips1 << 16) | (under << 12);
  }

  const st = straightFromMask(allMask);
  if (st > 0) return (4 << 20) | (st << 16);

  if (trips1 > 0) {
    let score = (3 << 20) | (trips1 << 16);
    let shift = 12;
    for (let r = 14; r >= 2 && shift >= 8; r--) {
      if (r !== trips1 && _rankCount[r]! > 0) {
        score |= r << shift;
        shift -= 4;
      }
    }
    return score;
  }

  if (pair1 > 0 && pair2 > 0) {
    for (let r = 14; r >= 2; r--) {
      if (r !== pair1 && r !== pair2 && _rankCount[r]! > 0) {
        return (2 << 20) | (pair1 << 16) | (pair2 << 12) | (r << 8);
      }
    }
  }

  if (pair1 > 0) {
    let score = (1 << 20) | (pair1 << 16);
    let shift = 12;
    for (let r = 14; r >= 2 && shift >= 4; r--) {
      if (r !== pair1 && _rankCount[r]! > 0) {
        score |= r << shift;
        shift -= 4;
      }
    }
    return score;
  }

  let score = 0;
  let shift = 16;
  for (let r = 14; r >= 2 && shift >= 0; r--) {
    if (_rankCount[r]! > 0) {
      score |= r << shift;
      shift -= 4;
    }
  }
  return score;
}
