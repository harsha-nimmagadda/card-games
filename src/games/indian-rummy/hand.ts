/** Reading a hand for the player: what each group is, what is missing in plain words, and how to sort it. Pure, no DOM. */
import { cardLabel, isJoker, makeCard, rankHigh, rankOf, sortHand, type Card, type Suit } from '../../cards/deck';
import { bestGrouping, cardPoints, classifyGroup, isSequence, isSet, isWildJoker, sumPoints, validateDeclaration, visualGrouping, type GroupKind } from './melds';

export interface GroupNote {
  kind: GroupKind;
  /** What it is, longest wording first (the table shows the longest one that fits). */
  title: string[];
  /** Why it does not count yet, or what it is worth; longest first. */
  detail: string[];
}

/** Why a group is neither a run nor a set. Longest wording first. */
export function groupProblem(cards: readonly Card[], wildRank: string): string[] {
  const naturals = cards.filter((c) => !isWildJoker(c, wildRank));
  const jokers = cards.length - naturals.length;
  if (naturals.length === 0) return jokers === 1 ? ['Fits any group', 'Fits any'] : ['Fit any group', 'Fit any'];
  if (cards.length === 1) return ['Needs 2 more', '+2 cards'];

  const first = naturals[0]!;
  const sameSuit = naturals.every((c) => c[1] === first[1]);
  const sameRank = naturals.every((c) => c[0] === first[0]);
  if (cards.length === 2) {
    const probe = [...cards, 'X1'];
    return isSequence(probe, wildRank) || isSet(probe, wildRank) ? ['Needs 1 more', '+1 card'] : ['No match'];
  }

  const twin = naturals.find((c, i) => naturals.indexOf(c) !== i);
  if (twin && (sameSuit || sameRank)) return [`Two ${cardLabel(twin)} in one group`, `Two ${cardLabel(twin)}`, 'Twins'];
  if (sameRank) return ['A set is 4 cards at most', '4 at most', 'Too many'];
  if (!sameSuit) {
    const ranks = new Set(naturals.map((c) => c[0])).size;
    const suits = new Set(naturals.map((c) => c[1])).size;
    const inOrder = Math.max(...naturals.map(rankOf)) - Math.min(...naturals.map(rankOf)) === ranks - 1 && ranks === naturals.length;
    return suits < ranks || inOrder ? ['Mixed suits'] : ['No match'];
  }

  // One suit, no twins: there are holes the jokers cannot fill.
  const holes = (rank: (c: Card) => number): number[] => {
    const have = naturals.map(rank);
    const out: number[] = [];
    for (let r = Math.min(...have) + 1; r < Math.max(...have); r++) if (!have.includes(r)) out.push(r);
    return out;
  };
  const low = holes(rankOf);
  const high = holes(rankHigh);
  const ranks = naturals.map(rankOf);
  if (ranks.includes(13) && ranks.includes(1) && ranks.includes(2)) return ['No run over K, A, 2', 'No K-A-2'];
  const gap = high.length < low.length ? high : low;
  const missing = gap.length - jokers;
  if (missing === 1 && gap.length === 1) {
    const need = cardLabel(makeCard(gap[0]!, first[1] as Suit));
    return [`Missing ${need}`, `No ${need}`];
  }
  return [`${missing} cards missing`, `${missing} missing`, 'Gaps'];
}

export function describeGroup(cards: readonly Card[], wildRank: string): GroupNote {
  const kind = classifyGroup(cards, wildRank);
  const pts = sumPoints(cards, wildRank);
  switch (kind) {
    case 'pure':
      return { kind, title: ['Pure run'], detail: ['No joker used', 'No joker'] };
    case 'sequence':
      return { kind, title: ['Run'], detail: cards.every((c) => isWildJoker(c, wildRank)) ? ['All jokers', 'Jokers'] : ['With a joker', 'Joker'] };
    case 'set':
      return { kind, title: ['Set'], detail: ['Same rank'] };
    case 'invalid': {
      const loose = cards.every((c) => isWildJoker(c, wildRank));
      const title = loose ? [cards.length === 1 ? 'Joker' : 'Jokers'] : [`Not yet · ${pts} pts`, `Not yet · ${pts}`, `${pts} pts`];
      return { kind, title, detail: groupProblem(cards, wildRank) };
    }
  }
}

export interface HandNeeds {
  pure: boolean;
  second: boolean;
  /** Cards that sit in a finished run or set. */
  grouped: number;
}

/** The three things a hand needs before it can be declared, as the player has it laid out. */
export function handNeeds(groups: readonly (readonly Card[])[], wildRank: string): HandNeeds {
  let pure = 0;
  let runs = 0;
  let grouped = 0;
  for (const g of groups) {
    const k = classifyGroup(g, wildRank);
    if (k === 'invalid') continue;
    grouped += g.length;
    if (k !== 'set') runs++;
    if (k === 'pure') pure++;
  }
  return { pure: pure > 0, second: pure > 0 && runs > 1, grouped: Math.min(13, grouped) };
}

/** Points the player would take if somebody declared now (the game always counts the best arrangement). */
export function handPoints(hand: readonly Card[], wildRank: string): number {
  const g = bestGrouping(hand, wildRank);
  if (hand.length <= 13) return g.points;
  const dearest = Math.max(0, ...g.deadwood.map((c) => cardPoints(c, wildRank)));
  return Math.min(80, g.rawPoints - dearest);
}

/**
 * The card to finish with, if the groups on the table are complete apart from one spare card.
 * Returns [group index, card index], or null. `locked` may not be thrown.
 */
export function findFinish(groups: readonly (readonly Card[])[], wildRank: string, locked: Card | null): [number, number] | null {
  let best: [number, number] | null = null;
  let bestPts = -1;
  groups.forEach((g, gi) =>
    g.forEach((c, ci) => {
      if (c === locked) return;
      const rest = groups.map((x, i) => (i === gi ? x.filter((_, j) => j !== ci) : x)).filter((x) => x.length > 0);
      if (!validateDeclaration(rest, wildRank)) return;
      const p = cardPoints(c, wildRank) + (g.length === 1 ? 100 : 0);
      if (p > bestPts) {
        bestPts = p;
        best = [gi, ci];
      }
    }),
  );
  return best;
}

/** One group per suit, jokers apart: how a new hand is laid out. */
export function groupBySuit(hand: readonly Card[], wildRank: string): Card[][] {
  const by = new Map<string, Card[]>();
  for (const c of sortHand(hand)) {
    const k = isWildJoker(c, wildRank) ? 'X' : c[1]!;
    by.set(k, [...(by.get(k) ?? []), c]);
  }
  return ['S', 'H', 'C', 'D', 'X'].flatMap((k) => (by.has(k) ? [by.get(k)!] : []));
}

/** Shows a run with its jokers standing where the missing cards would be. */
function orderRun(cards: readonly Card[], wildRank: string): Card[] {
  if (classifyGroup(cards, wildRank) !== 'sequence') return cards.slice();
  const jokers = cards.filter((c) => isWildJoker(c, wildRank));
  const naturals = cards.filter((c) => !isWildJoker(c, wildRank));
  if (naturals.length === 0) return cards.slice();
  const low = naturals.map(rankOf);
  const rank = Math.max(...low) - Math.min(...low) < cards.length ? rankOf : rankHigh;
  naturals.sort((a, b) => rank(a) - rank(b));
  const out: Card[] = [];
  naturals.forEach((c, i) => {
    const holes = i === 0 ? 0 : rank(c) - rank(naturals[i - 1]!) - 1;
    out.push(...jokers.splice(0, holes), c);
  });
  return [...out, ...jokers];
}

/** Suggested groups: finished runs and sets first, then cards that nearly fit, then the rest. */
export function suggestGroups(hand: readonly Card[], wildRank: string): Card[][] {
  const best = bestGrouping(hand, wildRank);
  const pick = best.groups.length >= 2 ? best : visualGrouping(hand, wildRank);
  const left = pick.deadwood.slice();
  const near: Card[][] = [];
  const take = (a: Card, b: Card) => {
    left.splice(left.indexOf(a), 1);
    left.splice(left.indexOf(b), 1);
    near.push([a, b]);
  };
  const partner = (c: Card, dist: number): Card | undefined =>
    left.find((d, i) => {
      if (i === left.indexOf(c) || isWildJoker(d, wildRank)) return false;
      if (dist === 0) return d[0] === c[0] && d[1] !== c[1];
      return d[1] === c[1] && (rankOf(d) - rankOf(c) === dist || rankHigh(d) - rankHigh(c) === dist);
    });
  for (const dist of [1, 2, 0]) {
    for (const c of left.slice()) {
      if (isJoker(c) || isWildJoker(c, wildRank) || !left.includes(c)) continue;
      const p = partner(c, dist);
      if (p) take(c, p);
    }
  }
  const jokers = left.filter((c) => isWildJoker(c, wildRank));
  const loose = sortHand(left.filter((c) => !isWildJoker(c, wildRank)), { bySuit: false });
  // More than two near-misses make the hand harder to read than one loose pile.
  const shown = near.slice(0, 3);
  loose.push(...near.slice(3).flat());
  return [...pick.groups.map((g) => orderRun(g, wildRank)), ...shown, ...(loose.length ? [loose] : []), ...(jokers.length ? [jokers] : [])];
}
