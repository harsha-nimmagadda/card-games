/**
 * Klondike solver: looks for a way to win with all cards known. Pure and deterministic: the limit is a number of
 * positions, never a time, so the same deal gives the same answer on every device. It only ever proves that a deal CAN
 * be won; running out of positions proves nothing. Cards are small numbers: suit * 13 + rank (0 = ace), odd suits red.
 */
export interface SolverBoard {
  /** Cards at home per suit (0..13). */
  home: number[];
  /** Every column from the bottom card up, and how many of them lie face down. */
  cols: number[][];
  down: number[];
  /** Waste (bottom first), then the stock in the order it will be turned. */
  talon: number[];
  /** How many of `talon` are on the waste. */
  waste: number;
  draw: 1 | 3;
  /** Times the waste may still be turned over (Infinity = no limit). */
  recycles: number;
  /** Any card may start an empty column, not only a king. */
  anyOnEmpty: boolean;
}

/** One move of the solution: first turn the stock `draws` times, then move `count` cards to a column or home (-1). */
export interface SolverStep {
  draws: number;
  /** Column 0..6, or -1 for the waste. */
  from: number;
  to: number;
  count: number;
}

interface Node {
  home: number[];
  cols: number[][];
  down: number[];
  talon: number[];
  waste: number;
  recycles: number;
  parent: Node | null;
  step: SolverStep | null;
  depth: number;
  score: number;
}

const rank = (c: number) => c % 13;
const suit = (c: number) => (c / 13) | 0;
const red = (c: number) => suit(c) & 1;
const fits = (c: number, on: number) => rank(on) === rank(c) + 1 && red(on) !== red(c);

/** What a position is worth: open cards first, then cards at home and room to move. Tuned on random deals. */
export const WEIGHTS = { down: 7.85, home: 1.9, empty: 0.45, talon: 3.9, depth: 0.38, buried: 3.7 };

function value(n: Node): number {
  let v = -n.talon.length * WEIGHTS.talon - n.depth * WEIGHTS.depth;
  // Without another pass the cards under the top of the waste may be out of reach for good.
  if (n.recycles === 0) v -= n.waste * WEIGHTS.buried;
  for (const h of n.home) v += h * WEIGHTS.home;
  for (let i = 0; i < 7; i++) {
    v -= n.down[i]! * WEIGHTS.down;
    if (n.cols[i]!.length === 0) v += WEIGHTS.empty;
  }
  return v;
}

function keyOf(n: Node, posMatters: boolean): string {
  const cols = n.cols.map((c, i) => String.fromCharCode(100 + n.down[i]!, ...c.map((x) => x + 1))).sort();
  return `${cols.join('|')}#${String.fromCharCode(...n.talon.map((x) => x + 1))}#${posMatters ? `${n.waste},${n.recycles}` : ''}`;
}

/** Talon cards that can be on top of the waste without playing another one first. */
export function reachable(b: { talon: number[]; waste: number; recycles: number; draw: 1 | 3 }): { at: number; draws: number; recycles: number }[] {
  const out: { at: number; draws: number; recycles: number }[] = [];
  const n = b.talon.length;
  const seen = new Set<number>();
  const add = (at: number, draws: number, recycles: number) => {
    if (at < 0 || seen.has(at)) return;
    seen.add(at);
    out.push({ at, draws, recycles });
  };
  let q = b.waste;
  let draws = 0;
  add(q - 1, 0, b.recycles);
  while (q < n) {
    q = Math.min(n, q + b.draw);
    add(q - 1, ++draws, b.recycles);
  }
  if (b.recycles > 0 && n > 0) {
    draws++;
    q = 0;
    while (q < n) {
      q = Math.min(n, q + b.draw);
      add(q - 1, ++draws, b.recycles - 1);
    }
  }
  return out;
}

class Heap {
  private a: Node[] = [];
  get size(): number {
    return this.a.length;
  }
  push(n: Node): void {
    const a = this.a;
    let i = a.push(n) - 1;
    while (i > 0) {
      const p = (i - 1) >> 1;
      if (a[p]!.score >= n.score) break;
      a[i] = a[p]!;
      i = p;
    }
    a[i] = n;
  }
  pop(): Node {
    const a = this.a;
    const top = a[0]!;
    const last = a.pop()!;
    if (a.length) {
      let i = 0;
      for (;;) {
        let k = 2 * i + 1;
        if (k >= a.length) break;
        if (k + 1 < a.length && a[k + 1]!.score > a[k]!.score) k++;
        if (a[k]!.score <= last.score) break;
        a[i] = a[k]!;
        i = k;
      }
      a[i] = last;
    }
    return top;
  }
}

/** The moves that win `b`, or null when none were found within `limit` positions. */
export function solveBoard(b: SolverBoard, limit: number): SolverStep[] | null {
  const free = b.recycles === Infinity;
  const posMatters = b.draw === 3 || !free;
  const root: Node = { home: b.home, cols: b.cols, down: b.down, talon: b.talon, waste: b.waste, recycles: b.recycles, parent: null, step: null, depth: 0, score: 0 };
  const seen = new Set<string>([keyOf(root, posMatters)]);
  const open = new Heap();
  open.push(root);
  let made = 0;
  let won: Node | null = null;

  /** Everything is face up and every talon card can be reached at will: the rest plays itself. */
  const plain = (n: Node) => n.down.every((d) => d === 0) && (n.talon.length === 0 || (free && b.draw === 1));

  const child = (n: Node, from: number, to: number, count: number, r?: { at: number; draws: number; recycles: number }): Node => {
    const cols = n.cols.slice();
    const down = n.down.slice();
    let { home, talon, waste, recycles } = n;
    let moving: number[];
    if (r) {
      moving = [talon[r.at]!];
      talon = talon.slice();
      talon.splice(r.at, 1);
      waste = r.at;
      recycles = r.recycles;
    } else {
      const src = cols[from]!;
      const cut = src.length - count;
      moving = src.slice(cut);
      cols[from] = src.slice(0, cut);
      if (cut > 0 && down[from]! === cut) down[from]!--;
    }
    if (to < 0) {
      home = home.slice();
      home[suit(moving[0]!)]!++;
    } else cols[to] = cols[to]!.concat(moving);
    const c: Node = { home, cols, down, talon, waste, recycles, parent: n, step: { draws: r?.draws ?? 0, from: r ? -1 : from, to, count }, depth: n.depth + 1, score: 0 };
    c.score = value(c);
    return c;
  };
  /** Adds a position. Returns true once the search is over. */
  const offer = (c: Node): boolean => {
    const k = keyOf(c, posMatters);
    if (seen.has(k)) return false;
    seen.add(k);
    made++;
    if (plain(c)) {
      won = c;
      return true;
    }
    open.push(c);
    return false;
  };
  const goesHome = (n: Node, c: number) => n.home[suit(c)] === rank(c);
  /** No card still in play can need this one on a column. */
  const safe = (n: Node, c: number) => {
    const other = red(c) ? [0, 2] : [1, 3];
    return rank(c) <= 1 || Math.min(n.home[other[0]!]!, n.home[other[1]!]!) >= rank(c);
  };

  const expand = (n: Node): boolean => {
    const tops = n.cols.map((c) => (c.length ? c[c.length - 1]! : -1));
    for (let i = 0; i < 7; i++) if (tops[i]! >= 0 && goesHome(n, tops[i]!) && safe(n, tops[i]!)) return offer(child(n, i, -1, 1));
    const stock = reachable({ talon: n.talon, waste: n.waste, recycles: n.recycles, draw: b.draw });
    if (!posMatters) for (const r of stock) if (goesHome(n, n.talon[r.at]!) && safe(n, n.talon[r.at]!)) return offer(child(n, -1, -1, 1, r));
    const empty = tops.indexOf(-1);
    for (let i = 0; i < 7; i++) {
      const col = n.cols[i]!;
      if (!col.length) continue;
      const top = tops[i]!;
      if (goesHome(n, top) && offer(child(n, i, -1, 1))) return true;
      const up = col.length - n.down[i]!;
      for (let count = 1; count <= up; count++) {
        const lead = col[col.length - count]!;
        const whole = count === up;
        // Splitting a run only helps when it frees a card that can go home.
        if (!whole && !goesHome(n, col[col.length - count - 1]!)) continue;
        for (let t = 0; t < 7; t++) if (t !== i && tops[t]! >= 0 && fits(lead, tops[t]!) && offer(child(n, i, t, count))) return true;
        if (empty >= 0 && (rank(lead) === 12 || b.anyOnEmpty) && !(whole && n.down[i] === 0) && offer(child(n, i, empty, count))) return true;
      }
    }
    for (const r of stock) {
      const c = n.talon[r.at]!;
      if (goesHome(n, c) && offer(child(n, -1, -1, 1, r))) return true;
      for (let t = 0; t < 7; t++) if (tops[t]! >= 0 && fits(c, tops[t]!) && offer(child(n, -1, t, 1, r))) return true;
      if (empty >= 0 && (rank(c) === 12 || b.anyOnEmpty) && offer(child(n, -1, empty, 1, r))) return true;
    }
    return false;
  };

  if (plain(root)) won = root;
  while (!won && open.size && made < limit) expand(open.pop());
  if (!won) return null;
  const steps: SolverStep[] = [];
  for (let n: Node | null = won; n?.step; n = n.parent) steps.push(n.step);
  return steps.reverse();
}

/**
 * False when nothing can ever change any more: no card can be turned face up and no card of the stock or waste can be
 * played, however the open cards are moved around. Exact, except that very large searches count as "still something".
 */
export function canProgress(b: SolverBoard, limit = 1500): boolean {
  if (!b.talon.length && b.down.every((d) => d === 0)) return true;
  const talon = reachable(b).map((r) => b.talon[r.at]!);
  type Pos = { home: number[]; cols: number[][] };
  const key = (p: Pos) => p.cols.map((c) => String.fromCharCode(...c.map((x) => x + 1))).join('|');
  const start: Pos = { home: b.home, cols: b.cols };
  const seen = new Set([key(start)]);
  const queue = [start];
  while (queue.length) {
    const p = queue.pop()!;
    const tops = p.cols.map((c) => (c.length ? c[c.length - 1]! : -1));
    const empty = tops.indexOf(-1);
    const opens = (c: number) => empty >= 0 && (b.anyOnEmpty || rank(c) === 12);
    const goesHome = (c: number) => p.home[suit(c)] === rank(c);
    if (talon.some((c) => goesHome(c) || opens(c) || tops.some((t) => t >= 0 && fits(c, t)))) return true;
    const visit = (cols: number[][], home: number[]) => {
      const next = { home, cols };
      const k = key(next);
      if (!seen.has(k)) {
        seen.add(k);
        queue.push(next);
      }
    };
    for (let i = 0; i < 7; i++) {
      const col = p.cols[i]!;
      const up = col.length - b.down[i]!;
      const turns = (count: number) => count === up && b.down[i]! > 0;
      if (up > 0 && goesHome(tops[i]!)) {
        if (turns(1)) return true;
        const home = p.home.slice();
        home[suit(tops[i]!)]!++;
        visit(p.cols.map((c, j) => (j === i ? c.slice(0, -1) : c)), home);
      }
      for (let count = 1; count <= up; count++) {
        const lead = col[col.length - count]!;
        for (let t = 0; t < 7; t++) {
          if (t === i || !(tops[t]! >= 0 ? fits(lead, tops[t]!) : t === empty && opens(lead) && count < col.length)) continue;
          if (turns(count)) return true;
          visit(p.cols.map((c, j) => (j === i ? c.slice(0, -count) : j === t ? c.concat(col.slice(-count)) : c)), p.home);
        }
      }
    }
    for (let su = 0; su < 4; su++) {
      if (!p.home[su]) continue;
      const c = su * 13 + p.home[su]! - 1;
      for (let t = 0; t < 7; t++) {
        if (!(tops[t]! >= 0 ? fits(c, tops[t]!) : t === empty && opens(c))) continue;
        const home = p.home.slice();
        home[su]!--;
        visit(p.cols.map((x, j) => (j === t ? x.concat(c) : x)), home);
      }
    }
    if (seen.size > limit) return true;
  }
  return false;
}
