import { isJoker, rankOf, SUITS, type Card, type Suit } from '../../cards/deck';
import { isWildJoker } from './melds';

/** One run or set the hand could still become: which cards of the hand it uses and how many it still lacks. */
interface Part {
  mask: number;
  size: number;
  miss: number;
  run: boolean;
  /** Card types that fill a gap, and those that make it longer (see `cardType`). */
  gaps: readonly number[];
  ends: readonly number[];
}

/** 0 to 51 = suit * 13 + rank - 1, 52 = printed joker. */
export const CARD_TYPES = 53;
export const cardType = (c: Card): number => (isJoker(c) ? 52 : SUITS.indexOf(c[1] as Suit) * 13 + rankOf(c) - 1);

const bits = (m: number): number => {
  let n = 0;
  for (let x = m; x; x &= x - 1) n++;
  return n;
};

/** Runs of 3 to 5 with at least two cards there. `use` says which cards count. */
function runs(cards: readonly Card[], use: (c: Card) => boolean): Part[] {
  const out: Part[] = [];
  for (const [si, suit] of SUITS.entries()) {
    const type = (r: number) => si * 13 + ((r - 1) % 13);
    const at: number[][] = Array.from({ length: 15 }, () => []);
    let any = 0;
    cards.forEach((c, i) => {
      if (isJoker(c) || (c[1] as Suit) !== suit || !use(c)) return;
      const r = rankOf(c);
      at[r]!.push(i);
      if (r === 1) at[14]!.push(i);
      any++;
    });
    if (any < 2) continue;
    for (let start = 1; start <= 12; start++) {
      for (let size = 3; size <= 5 && start + size <= 15; size++) {
        let masks = [0];
        let held = 0;
        for (let r = start; r < start + size; r++) {
          const here = at[r]!;
          if (here.length === 0) continue;
          held++;
          masks = here.length === 1 ? masks.map((m) => m | (1 << here[0]!)) : masks.flatMap((m) => here.map((i) => m | (1 << i)));
        }
        // A longer run that lacks an end card is the shorter one made longer: the search counts that by itself.
        if (held < 2 || (size > 3 && (at[start]!.length === 0 || at[start + size - 1]!.length === 0))) continue;
        const gaps: number[] = [];
        for (let r = start; r < start + size; r++) if (at[r]!.length === 0) gaps.push(type(r));
        const ends: number[] = [];
        if (start > 1) ends.push(type(start - 1));
        if (start + size <= 14) ends.push(type(start + size));
        for (const mask of masks) out.push({ mask, size, miss: size - held, run: true, gaps, ends });
      }
    }
  }
  return out;
}

function sets(cards: readonly Card[], wildRank: string): Part[] {
  const out: Part[] = [];
  const byRank = new Map<string, number[]>();
  cards.forEach((c, i) => {
    if (isWildJoker(c, wildRank)) return;
    const l = byRank.get(c[0]!);
    if (l) l.push(i);
    else byRank.set(c[0]!, [i]);
  });
  for (const l of byRank.values()) {
    const rank = rankOf(cards[l[0]!]!) - 1;
    const add = (from: number, mask: number, suits: string) => {
      const held = suits.length;
      if (held >= 2) {
        const other = SUITS.flatMap((s, si) => (suits.includes(s) ? [] : [si * 13 + rank]));
        out.push({ mask, size: Math.max(3, held), miss: Math.max(0, 3 - held), run: false, gaps: held === 2 ? other : [], ends: other });
      }
      for (let k = from; k < l.length; k++) {
        const s = cards[l[k]!]![1]!;
        if (!suits.includes(s)) add(k + 1, mask | (1 << l[k]!), suits + s);
      }
    };
    add(0, 0, '');
  }
  return out;
}

export interface Missing {
  /** Cards a hand still lacks for a legal declaration. 0 = it can be declared. */
  count: number;
  /** For each card type: 1 if drawing it brings the hand one card closer. Only filled when asked for. */
  helps: Uint8Array | null;
}

/**
 * How many cards a hand of 13 (or 14, one of them to throw) still lacks: one pure run, a second run, everything else in runs
 * and sets, jokers filling any gap outside the pure run. With `list`, also which cards would help.
 */
export function cardsMissing(cards: readonly Card[], wildRank: string, list = false): Missing {
  let jokers = 0;
  let wildMask = 0;
  cards.forEach((c, i) => {
    if (!isWildJoker(c, wildRank)) return;
    jokers++;
    wildMask |= 1 << i;
  });
  const all = (1 << cards.length) - 1;
  const order = (a: Part, b: Part) => a.miss - b.miss || b.size - a.size;
  // In the pure run a card of the joker rank counts as itself; anywhere else it is worth the same as any joker.
  const pures: Part[] = [...runs(cards, () => true), { mask: 0, size: 3, miss: 2, run: true, gaps: [], ends: [] }].sort(order);
  const parts = [...runs(cards, (c) => !isWildJoker(c, wildRank)), ...sets(cards, wildRank)].sort(order);
  const chosen: Part[] = [];
  let best = 14;
  let found: ((p: Part, used: number, left: number, open: boolean) => void) | null = null;

  const walk = () => {
    // First pass: only strictly better. Second pass: everything as good as the best.
    const slack = found ? 1 : 0;
    for (const p of pures) {
      if (p.miss >= best + slack) break;
      const free = jokers - bits(p.mask & wildMask);
      const search = (from: number, used: number, size: number, miss: number, second: boolean) => {
        const left = 13 - size;
        // The rest is built around single cards (a run or set of three lacks two each), or by making a group longer.
        const singles = Math.floor(left / 3);
        if (second || singles > 0) {
          const rest = Math.max(0, miss + left - singles - free);
          if (p.miss + rest < best) best = p.miss + rest;
          if (found && p.miss + rest === best) found(p, used, left, rest > 0);
        }
        if (left < 3) return;
        for (let i = from; i < parts.length; i++) {
          const q = parts[i]!;
          if (p.miss + Math.max(0, miss + q.miss - free) >= best + slack) break;
          if (q.size > left || (q.mask & used) !== 0) continue;
          chosen.push(q);
          search(i + 1, used | q.mask, size + q.size, miss + q.miss, second || q.run);
          chosen.pop();
        }
      };
      search(0, p.mask, p.size, 0, false);
    }
  };
  walk();
  if (!list) return { count: best, helps: null };

  const helps = new Uint8Array(CARD_TYPES);
  if (best === 0) return { count: 0, helps };
  let around = 0;
  let aroundPure = 0;
  let joker = false;
  const mark = (l: readonly number[]) => {
    for (const x of l) helps[x] = 1;
  };
  found = (p, used, left, lacking) => {
    mark(p.gaps);
    if (p.mask === 0) aroundPure |= all & ~used;
    if (!lacking) return;
    joker = true;
    for (const q of chosen) mark(q.gaps);
    if (left >= 3) around |= all & ~used & ~wildMask;
    if (left % 3 !== 0) {
      if (p.mask !== 0) mark(p.ends);
      for (const q of chosen) mark(q.ends);
    }
  };
  walk();
  // Around a single card: neighbours up to two ranks away, and for a set (never the pure run) the same rank.
  cards.forEach((c, i) => {
    const pure = (aroundPure >> i) & 1;
    const any = (around >> i) & 1;
    if ((!pure && !any) || isJoker(c)) return;
    const si = SUITS.indexOf(c[1] as Suit);
    const r = rankOf(c);
    for (const at of r === 1 ? [1, 14] : [r]) for (let x = Math.max(1, at - 2); x <= Math.min(14, at + 2); x++) if (x !== at) helps[si * 13 + ((x - 1) % 13)] = 1;
    if (any) for (let s = 0; s < 4; s++) if (s !== si) helps[s * 13 + r - 1] = 1;
  });
  if (joker) {
    helps[52] = 1;
    const r = '?A23456789TJQK'.indexOf(wildRank) - 1;
    for (let s = 0; s < 4; s++) helps[s * 13 + r] = 1;
  }
  return { count: best, helps };
}
