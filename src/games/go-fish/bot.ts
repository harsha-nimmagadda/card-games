/** Go Fish bots. easy: random asks. normal: asks for its biggest group. hard: uses what others have asked for. */
import type { BotLevel, Rng, Seat } from '../types';
import type { GFAction, GFState } from './engine';

export function botMove(s: GFState, seat: Seat, level: BotLevel, rng: Rng): GFAction | null {
  const hand = s.hands[seat]!;
  const n = s.hands.length;
  const targets = Array.from({ length: n }, (_, i) => i).filter((i) => i !== seat && s.hands[i]!.length > 0);
  if (hand.length === 0 || targets.length === 0) return null;
  const count = new Map<string, number>();
  for (const c of hand) count.set(c[0]!, (count.get(c[0]!) ?? 0) + 1);
  const ranks = [...count.keys()];
  const any = <T>(xs: T[]): T => xs[rng.int(xs.length)]!;

  if (level === 'easy') return { t: 'ask', target: any(targets), rank: any(ranks) };

  if (level === 'hard') {
    // A rank someone publicly holds and we hold too: ask them for it (biggest payoff first).
    const sure: { t: Seat; r: string; k: number }[] = [];
    for (const t of targets) for (const r of s.known[t]!) if (count.has(r)) sure.push({ t, r, k: count.get(r)! });
    if (sure.length) {
      sure.sort((a, b) => b.k - a.k);
      return { t: 'ask', target: sure[0]!.t, rank: sure[0]!.r };
    }
  }
  // Biggest group; ties broken randomly. Hard avoids ranks it already asked for (others know it has them, and the
  // asked player had none), normal does not remember.
  let best = ranks.slice().sort((a, b) => count.get(b)! - count.get(a)! || rng.next() - 0.5);
  if (level === 'hard') {
    const fresh = best.filter((r) => !s.known[seat]!.includes(r));
    if (fresh.length) best = fresh;
  }
  const rank = best[0]!;
  // Hard asks the player holding the most cards; normal picks at random.
  const target = level === 'hard' ? targets.slice().sort((a, b) => s.hands[b]!.length - s.hands[a]!.length)[0]! : any(targets);
  return { t: 'ask', target, rank };
}
