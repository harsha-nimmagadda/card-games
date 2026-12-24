/**
 * Klondike Solitaire engine. Pure and deterministic (see src/games/types.ts and PLAN.md).
 * Stock, waste, 4 foundations ('f0'..'f3'), and 7 tableau columns ('t0'..'t6').
 */
import { isRed, parseCards, rankOf, shuffledDeck, suitOf, type Card } from '../../cards/deck';
import { makeRng } from '../rng';
import type { GameEngine, PlayerInfo, Seat, ViewSummary } from '../types';
import { bool, isInt, isObj, pick } from '../util';

export type DrawMode = 1 | 3;
export type ScoringMode = 'standard' | 'vegas';

export interface SolitaireSettings {
  draw: DrawMode;
  scoring: ScoringMode;
  winnable: boolean;
}

export const DEFAULT_SETTINGS: SolitaireSettings = {
  draw: 1,
  scoring: 'standard',
  winnable: true,
};

export function parseSettings(x: unknown): SolitaireSettings {
  const o = isObj(x) ? x : {};
  return {
    draw: o.draw === 3 ? 3 : 1,
    scoring: pick(o.scoring, ['standard', 'vegas'] as const, 'standard'),
    winnable: bool(o.winnable, true),
  };
}

export type FoundationId = 'f0' | 'f1' | 'f2' | 'f3';
export type TableauId = 't0' | 't1' | 't2' | 't3' | 't4' | 't5' | 't6';
export type PileId = 'w' | FoundationId | TableauId;
export type DestId = FoundationId | TableauId;

export type SolitaireAction =
  | { t: 'draw' }
  | { t: 'move'; from: PileId; to: DestId; count: number }
  | { t: 'undo' }
  | { t: 'auto' }
  | { t: 'resign' }
  | { t: 'new' };

export interface TableauPile {
  down: Card[];
  up: Card[];
}

export interface SolitaireSnap {
  stock: Card[];
  waste: Card[];
  foundations: [Card[], Card[], Card[], Card[]];
  tableau: TableauPile[];
  score: number;
  moves: number;
  recycles: number;
}

export interface SolitaireState {
  settings: SolitaireSettings;
  stock: Card[];
  waste: Card[];
  foundations: [Card[], Card[], Card[], Card[]];
  tableau: TableauPile[];
  score: number;
  moves: number;
  recycles: number;
  startedAt: number | null;
  elapsedMs: number;
  auto: boolean;
  lastAutoAt: number;
  over: boolean;
  won: boolean;
  undo: SolitaireSnap[];
  names: string[];
  rng: number;
}

export interface TableauPileView {
  down: (Card | null)[];
  up: Card[];
}

export interface SolitaireView {
  settings: SolitaireSettings;
  stock: number;
  waste: Card[];
  wasteCount: number;
  foundations: [Card[], Card[], Card[], Card[]];
  tableau: TableauPileView[];
  score: number;
  moves: number;
  recycles: number;
  elapsedMs: number;
  auto: boolean;
  over: boolean;
  won: boolean;
  canAuto: boolean;
  canUndo: boolean;
  names: string[];
}

export const FOUNDATION_IDS: readonly FoundationId[] = ['f0', 'f1', 'f2', 'f3'];
export const TABLEAU_IDS: readonly TableauId[] = ['t0', 't1', 't2', 't3', 't4', 't5', 't6'];
const MAX_UNDO = 100;
const AUTO_STEP_MS = 120;
const WINNABLE_MAX_ATTEMPTS = 20;
const WINNABLE_TIME_BUDGET_MS = 200;
const WINNABLE_NODE_BUDGET = 3500;

function isFoundationId(id: string): id is FoundationId {
  return id.length === 2 && id[0] === 'f' && id[1]! >= '0' && id[1]! <= '3';
}

function isTableauId(id: string): id is TableauId {
  return id.length === 2 && id[0] === 't' && id[1]! >= '0' && id[1]! <= '6';
}

function isPileId(id: unknown): id is PileId {
  return typeof id === 'string' && (id === 'w' || isFoundationId(id) || isTableauId(id));
}

function isDestId(id: unknown): id is DestId {
  return typeof id === 'string' && (isFoundationId(id) || isTableauId(id));
}

function pileIndex(id: FoundationId | TableauId): number {
  return Number(id[1]);
}

function cloneSnap(s: SolitaireState): SolitaireSnap {
  return {
    stock: s.stock.slice(),
    waste: s.waste.slice(),
    foundations: [s.foundations[0].slice(), s.foundations[1].slice(), s.foundations[2].slice(), s.foundations[3].slice()],
    tableau: s.tableau.map((p) => ({ down: p.down.slice(), up: p.up.slice() })),
    score: s.score,
    moves: s.moves,
    recycles: s.recycles,
  };
}

function pushUndo(undo: SolitaireSnap[], s: SolitaireState): SolitaireSnap[] {
  const next = undo.length >= MAX_UNDO ? undo.slice(undo.length - MAX_UNDO + 1) : undo.slice();
  next.push(cloneSnap(s));
  return next;
}

/** Deal a fresh SolitaireState from an RNG (does not run winnable search). */
export function deal(players: PlayerInfo[], st: SolitaireSettings, seed: number): SolitaireState {
  const rng = makeRng(seed);
  const deck = shuffledDeck(rng);
  const tableau: TableauPile[] = [];
  let cursor = 0;
  for (let col = 0; col < 7; col++) {
    const down = deck.slice(cursor, cursor + col);
    cursor += col;
    const up = [deck[cursor++]!];
    tableau.push({ down, up });
  }
  const stock = deck.slice(cursor);
  return {
    settings: st,
    stock,
    waste: [],
    foundations: [[], [], [], []],
    tableau,
    score: st.scoring === 'vegas' ? -52 : 0,
    moves: 0,
    recycles: 0,
    startedAt: null,
    elapsedMs: 0,
    auto: false,
    lastAutoAt: 0,
    over: false,
    won: false,
    undo: [],
    names: [players[0]?.name ?? 'Player'],
    rng: rng.state(),
  };
}

export function canRecycle(s: {
  settings: SolitaireSettings;
  stock: readonly Card[] | number;
  waste: readonly Card[];
  recycles: number;
}): boolean {
  const stockLen = typeof s.stock === 'number' ? s.stock : s.stock.length;
  if (stockLen > 0 || s.waste.length === 0) return false;
  if (s.settings.scoring === 'vegas') {
    const maxRecycles = s.settings.draw === 1 ? 0 : 2; // 1 pass for draw 1, 3 passes for draw 3
    return s.recycles < maxRecycles;
  }
  return true;
}

export function canAutoComplete(s: {
  over: boolean;
  auto: boolean;
  stock: readonly Card[] | number;
  waste: readonly Card[];
  tableau: readonly { down: readonly (Card | null)[]; up: readonly Card[] }[];
}): boolean {
  if (s.over || s.auto) return false;
  const stockLen = typeof s.stock === 'number' ? s.stock : s.stock.length;
  if (stockLen > 0 || s.waste.length > 0) return false;
  let remaining = 0;
  for (const p of s.tableau) {
    if (p.down.length > 0) return false;
    remaining += p.up.length;
  }
  return remaining > 0;
}

/** Check if moving `count` cards from `from` to `to` is legal on any state-like or view-like board. */
export function canMoveCards(
  board: {
    waste: readonly Card[];
    foundations: readonly (readonly Card[])[];
    tableau: readonly { down: readonly (Card | null)[]; up: readonly Card[] }[];
  },
  from: PileId,
  to: DestId,
  count = 1,
): boolean {
  if (from === to || count < 1) return false;
  let moving: readonly Card[];
  if (from === 'w') {
    if (count !== 1 || board.waste.length === 0) return false;
    moving = [board.waste[board.waste.length - 1]!];
  } else if (isFoundationId(from)) {
    if (count !== 1) return false;
    const fp = board.foundations[pileIndex(from)]!;
    if (fp.length === 0) return false;
    moving = [fp[fp.length - 1]!];
  } else {
    const tp = board.tableau[pileIndex(from)]!;
    if (count > tp.up.length) return false;
    moving = tp.up.slice(tp.up.length - count);
  }

  const lead = moving[0]!;
  const leadRank = rankOf(lead);
  if (isFoundationId(to)) {
    if (moving.length !== 1) return false;
    const fp = board.foundations[pileIndex(to)]!;
    if (fp.length === 0) return leadRank === 1;
    const top = fp[fp.length - 1]!;
    return suitOf(top) === suitOf(lead) && leadRank === rankOf(top) + 1;
  }

  const tp = board.tableau[pileIndex(to)]!;
  if (tp.up.length === 0) {
    return tp.down.length === 0 && leadRank === 13;
  }
  const top = tp.up[tp.up.length - 1]!;
  return isRed(top) !== isRed(lead) && rankOf(top) === leadRank + 1;
}

function updateElapsed(s: SolitaireState, now: number): { startedAt: number; elapsedMs: number } {
  const startedAt = s.startedAt ?? now;
  const elapsedMs = Math.max(s.elapsedMs, now - startedAt);
  return { startedAt, elapsedMs };
}

function applyDraw(s: SolitaireState, now: number): SolitaireState | null {
  if (s.over || s.auto) return null;
  if (s.stock.length === 0 && !canRecycle(s)) return null;

  const { startedAt, elapsedMs } = updateElapsed(s, now);
  const undo = pushUndo(s.undo, s);

  if (s.stock.length > 0) {
    const n = Math.min(s.settings.draw, s.stock.length);
    const drawn = s.stock.slice(s.stock.length - n).reverse();
    const stock = s.stock.slice(0, s.stock.length - n);
    const waste = [...s.waste, ...drawn];
    return { ...s, stock, waste, moves: s.moves + 1, startedAt, elapsedMs, undo };
  }

  // Recycle waste back to stock.
  const stock = s.waste.slice().reverse();
  let score = s.score;
  if (s.settings.scoring === 'standard' && s.settings.draw === 1) {
    score = Math.max(0, score - 100);
  }
  return {
    ...s,
    stock,
    waste: [],
    score,
    moves: s.moves + 1,
    recycles: s.recycles + 1,
    startedAt,
    elapsedMs,
    undo,
  };
}

function applyMove(s: SolitaireState, from: PileId, to: DestId, count: number, now: number, recordUndo = true): SolitaireState | null {
  if (s.over) return null;
  if (!canMoveCards(s, from, to, count)) return null;

  const { startedAt, elapsedMs } = updateElapsed(s, now);
  const undo = recordUndo ? pushUndo(s.undo, s) : s.undo;

  let waste = s.waste;
  const foundations: [Card[], Card[], Card[], Card[]] = [
    s.foundations[0].slice(),
    s.foundations[1].slice(),
    s.foundations[2].slice(),
    s.foundations[3].slice(),
  ];
  const tableau = s.tableau.map((p) => ({ down: p.down.slice(), up: p.up.slice() }));

  let moving: Card[];
  let flipped = false;

  if (from === 'w') {
    moving = [waste[waste.length - 1]!];
    waste = waste.slice(0, -1);
  } else if (isFoundationId(from)) {
    const fp = foundations[pileIndex(from)]!;
    moving = [fp.pop()!];
  } else {
    const tp = tableau[pileIndex(from)]!;
    moving = tp.up.splice(tp.up.length - count, count);
    if (tp.up.length === 0 && tp.down.length > 0) {
      tp.up.push(tp.down.pop()!);
      flipped = true;
    }
  }

  if (isFoundationId(to)) {
    foundations[pileIndex(to)]!.push(moving[0]!);
  } else {
    tableau[pileIndex(to)]!.up.push(...moving);
  }

  let score = s.score;
  if (s.settings.scoring === 'standard') {
    let delta = 0;
    if (from === 'w' && isTableauId(to)) delta += 5;
    else if ((from === 'w' || isTableauId(from)) && isFoundationId(to)) delta += 10;
    else if (isFoundationId(from) && isTableauId(to)) delta -= 15;
    if (flipped) delta += 5;
    score = Math.max(0, score + delta);
  } else {
    if (isFoundationId(to) && !isFoundationId(from)) score += 5;
    else if (isFoundationId(from) && !isFoundationId(to)) score -= 5;
  }

  const totalFoundation = foundations.reduce((a, f) => a + f.length, 0);
  const won = totalFoundation === 52;
  if (won && s.settings.scoring === 'standard') {
    const seconds = Math.floor(elapsedMs / 1000);
    if (seconds > 30) score += Math.floor(700000 / seconds);
  }

  return {
    ...s,
    waste,
    foundations,
    tableau,
    score,
    moves: s.moves + 1,
    startedAt,
    elapsedMs,
    over: won,
    won,
    auto: won ? false : s.auto,
    undo,
  };
}

function applyUndo(s: SolitaireState, now: number): SolitaireState | null {
  if (s.over || s.auto || s.undo.length === 0) return null;
  const prev = s.undo[s.undo.length - 1]!;
  const undo = s.undo.slice(0, -1);
  const elapsedMs = s.startedAt !== null ? Math.max(s.elapsedMs, now - s.startedAt) : 0;
  return {
    ...s,
    stock: prev.stock.slice(),
    waste: prev.waste.slice(),
    foundations: [prev.foundations[0].slice(), prev.foundations[1].slice(), prev.foundations[2].slice(), prev.foundations[3].slice()],
    tableau: prev.tableau.map((p) => ({ down: p.down.slice(), up: p.up.slice() })),
    score: prev.score,
    moves: prev.moves,
    recycles: prev.recycles,
    elapsedMs,
    undo,
  };
}

function applyAuto(s: SolitaireState, now: number): SolitaireState | null {
  if (!canAutoComplete(s)) return null;
  const { startedAt, elapsedMs } = updateElapsed(s, now);
  return {
    ...s,
    startedAt,
    elapsedMs,
    auto: true,
    lastAutoAt: now - AUTO_STEP_MS,
  };
}

function nextAutoMove(s: SolitaireState): { from: TableauId; to: FoundationId } | null {
  let best: { from: TableauId; to: FoundationId; rank: number } | null = null;
  for (const tid of TABLEAU_IDS) {
    const tp = s.tableau[pileIndex(tid)]!;
    if (tp.up.length === 0) continue;
    const card = tp.up[tp.up.length - 1]!;
    const f = findFoundationDest(s, card);
    if (!f) continue;
    const r = rankOf(card);
    if (!best || r < best.rank) best = { from: tid, to: f, rank: r };
  }
  return best ? { from: best.from, to: best.to } : null;
}

export function findFoundationDest(
  board: { foundations: readonly (readonly Card[])[] },
  card: Card,
): FoundationId | null {
  const r = rankOf(card);
  const suit = suitOf(card);
  for (const fid of FOUNDATION_IDS) {
    const fp = board.foundations[pileIndex(fid)]!;
    if (r === 1) {
      if (fp.length === 0) return fid;
    } else if (fp.length > 0) {
      const top = fp[fp.length - 1]!;
      if (suitOf(top) === suit && rankOf(top) + 1 === r) return fid;
    }
  }
  return null;
}

export type HintBoard = SolitaireState | SolitaireView;

function isSafeToFoundation(s: HintBoard, card: Card): boolean {
  const r = rankOf(card);
  if (r <= 2) return true;
  if (canAutoComplete(s)) return true;
  const needRed = !isRed(card);
  let minOpp = 13;
  let oppFoundations = 0;
  for (const fp of s.foundations) {
    if (fp.length === 0) continue;
    const top = fp[fp.length - 1]!;
    if (isRed(top) === needRed) {
      oppFoundations++;
      minOpp = Math.min(minOpp, rankOf(top));
    }
  }
  if (oppFoundations < 2) minOpp = 0;
  return minOpp >= r - 1;
}

function isCardReachableInWaste(s: HintBoard): boolean {
  if (s.waste.length === 0) return false;
  if ('wasteCount' in s && s.wasteCount > s.waste.length) return true;
  // After recycling, waste.reverse() becomes stock; check reachable cards on a pass.
  const recycled = s.waste.slice().reverse();
  const stride = s.settings.draw;
  const check = (c: Card): boolean => {
    if (findFoundationDest(s, c) !== null) return true;
    for (const tid of TABLEAU_IDS) {
      const tp = s.tableau[pileIndex(tid)]!;
      if (tp.up.length === 0) {
        if (tp.down.length === 0 && rankOf(c) === 13) return true;
      } else {
        const top = tp.up[tp.up.length - 1]!;
        if (isRed(top) !== isRed(c) && rankOf(top) === rankOf(c) + 1) return true;
      }
    }
    return false;
  };
  if (stride === 1) return recycled.some(check);
  // In Draw 3, cards drawn at the top of each 3-card batch (plus the final remainder card) are exposed on pass 1.
  let idx = recycled.length;
  while (idx > 0) {
    const take = Math.min(3, idx);
    const exposed = recycled[idx - take]!;
    if (check(exposed)) return true;
    idx -= take;
  }
  return false;
}

/** Suggest a useful legal move for `s` (state or view), or null if none is available. */
export function hint(s: HintBoard): SolitaireAction | null {
  if (s.over || s.auto) return null;
  const stockLen = typeof s.stock === 'number' ? s.stock : s.stock.length;

  // 1. Safe moves to foundation (tableau first, then waste).
  for (const tid of TABLEAU_IDS) {
    const tp = s.tableau[pileIndex(tid)]!;
    if (tp.up.length === 0) continue;
    const card = tp.up[tp.up.length - 1]!;
    const f = findFoundationDest(s, card);
    if (f && isSafeToFoundation(s, card)) return { t: 'move', from: tid, to: f, count: 1 };
  }
  if (s.waste.length > 0) {
    const card = s.waste[s.waste.length - 1]!;
    const f = findFoundationDest(s, card);
    if (f && isSafeToFoundation(s, card)) return { t: 'move', from: 'w', to: f, count: 1 };
  }

  // 2. Full face-up stack move from a column with face-down cards (deepest down stack first).
  const downCols = TABLEAU_IDS.map((id, i) => ({ id, down: s.tableau[i]!.down.length, up: s.tableau[i]!.up }))
    .filter((c) => c.down > 0 && c.up.length > 0)
    .sort((a, b) => b.down - a.down);
  for (const src of downCols) {
    const count = src.up.length;
    // Prefer non-empty destination first, then empty destination (for Kings).
    for (const tid of TABLEAU_IDS) {
      if (tid === src.id || s.tableau[pileIndex(tid)]!.up.length === 0) continue;
      if (canMoveCards(s, src.id, tid, count)) return { t: 'move', from: src.id, to: tid, count };
    }
    for (const tid of TABLEAU_IDS) {
      if (tid === src.id || s.tableau[pileIndex(tid)]!.up.length > 0) continue;
      if (canMoveCards(s, src.id, tid, count)) return { t: 'move', from: src.id, to: tid, count };
    }
  }

  // 3. Waste -> Tableau (prefer non-empty destination first).
  if (s.waste.length > 0) {
    for (const tid of TABLEAU_IDS) {
      if (s.tableau[pileIndex(tid)]!.up.length > 0 && canMoveCards(s, 'w', tid, 1)) {
        return { t: 'move', from: 'w', to: tid, count: 1 };
      }
    }
    for (const tid of TABLEAU_IDS) {
      if (s.tableau[pileIndex(tid)]!.up.length === 0 && canMoveCards(s, 'w', tid, 1)) {
        return { t: 'move', from: 'w', to: tid, count: 1 };
      }
    }
  }

  // 4. Empty a column with no face-down cards by moving a non-King stack onto a non-empty column.
  for (const srcId of TABLEAU_IDS) {
    const src = s.tableau[pileIndex(srcId)]!;
    if (src.down.length > 0 || src.up.length === 0) continue;
    if (rankOf(src.up[0]!) === 13) continue; // never move a King from an already clean column to an empty one
    for (const tid of TABLEAU_IDS) {
      if (tid === srcId || s.tableau[pileIndex(tid)]!.up.length === 0) continue;
      if (canMoveCards(s, srcId, tid, src.up.length)) return { t: 'move', from: srcId, to: tid, count: src.up.length };
    }
  }

  // 5. Any remaining foundation move.
  for (const tid of TABLEAU_IDS) {
    const tp = s.tableau[pileIndex(tid)]!;
    if (tp.up.length === 0) continue;
    const f = findFoundationDest(s, tp.up[tp.up.length - 1]!);
    if (f) return { t: 'move', from: tid, to: f, count: 1 };
  }
  if (s.waste.length > 0) {
    const f = findFoundationDest(s, s.waste[s.waste.length - 1]!);
    if (f) return { t: 'move', from: 'w', to: f, count: 1 };
  }

  // 6. Partial-stack tableau move only when it immediately exposes a card playable to foundation.
  for (const srcId of TABLEAU_IDS) {
    const src = s.tableau[pileIndex(srcId)]!;
    for (let count = 1; count < src.up.length; count++) {
      const exposed = src.up[src.up.length - count - 1]!;
      if (findFoundationDest(s, exposed) === null) continue;
      for (const tid of TABLEAU_IDS) {
        if (tid === srcId) continue;
        if (canMoveCards(s, srcId, tid, count)) return { t: 'move', from: srcId, to: tid, count };
      }
    }
  }

  // 7. Draw from stock, or recycle if waste contains a reachable playable card.
  if (stockLen > 0) return { t: 'draw' };
  if (canRecycle(s) && isCardReachableInWaste(s)) return { t: 'draw' };

  return null;
}

function stateKey(s: SolitaireState): string {
  const f = s.foundations.map((p) => p.length).join(',');
  const t = s.tableau.map((p) => `${p.down.length}:${p.up.join('')}`).join('|');
  return `${s.stock.length}:${s.waste.join('')}:${s.recycles}|${f}|${t}`;
}

function candidateSolverMoves(s: SolitaireState): SolitaireAction[] {
  const out: SolitaireAction[] = [];
  const primary = hint(s);
  if (primary) out.push(primary);

  // Add alternative branches for DFS: other foundation moves, tableau moves uncovering down cards, waste->tableau, draw.
  for (const tid of TABLEAU_IDS) {
    const tp = s.tableau[pileIndex(tid)]!;
    if (tp.up.length === 0) continue;
    const f = findFoundationDest(s, tp.up[tp.up.length - 1]!);
    if (f) out.push({ t: 'move', from: tid, to: f, count: 1 });
  }
  if (s.waste.length > 0) {
    const f = findFoundationDest(s, s.waste[s.waste.length - 1]!);
    if (f) out.push({ t: 'move', from: 'w', to: f, count: 1 });
  }
  for (const srcId of TABLEAU_IDS) {
    const src = s.tableau[pileIndex(srcId)]!;
    if (src.up.length === 0) continue;
    if (src.down.length > 0 || rankOf(src.up[0]!) !== 13) {
      for (const tid of TABLEAU_IDS) {
        if (tid !== srcId && canMoveCards(s, srcId, tid, src.up.length)) {
          out.push({ t: 'move', from: srcId, to: tid, count: src.up.length });
        }
      }
    }
  }
  if (s.waste.length > 0) {
    for (const tid of TABLEAU_IDS) {
      if (canMoveCards(s, 'w', tid, 1)) out.push({ t: 'move', from: 'w', to: tid, count: 1 });
    }
  }
  if (s.stock.length > 0 || canRecycle(s)) out.push({ t: 'draw' });

  // Deduplicate keeping order.
  const seen = new Set<string>();
  return out.filter((a) => {
    const k = a.t === 'move' ? `${a.from}>${a.to}#${a.count}` : a.t;
    if (seen.has(k)) return false;
    seen.add(k);
    return true;
  });
}

/** Quick bounded solver used when "Winnable deals only" is enabled. */
export function isWinnable(initial: SolitaireState, timeBudgetMs = WINNABLE_TIME_BUDGET_MS): boolean {
  const start = typeof performance !== 'undefined' ? performance.now() : 0;
  // Fast greedy pass first.
  let g: SolitaireState = { ...initial, undo: [] };
  for (let step = 0; step < 300 && !g.won; step++) {
    if (canAutoComplete(g)) return true;
    const a = hint(g);
    if (!a) break;
    const next = apply(g, 0, a, 0);
    if (!next) break;
    g = { ...next, undo: [] };
  }
  if (g.won || canAutoComplete(g)) return true;

  // Bounded DFS with visited-state cache.
  const visited = new Set<string>();
  const stack: { state: SolitaireState; moves: SolitaireAction[]; idx: number }[] = [
    { state: { ...initial, undo: [] }, moves: candidateSolverMoves(initial), idx: 0 },
  ];
  visited.add(stateKey(initial));
  let nodes = 0;

  while (stack.length > 0 && nodes < WINNABLE_NODE_BUDGET) {
    if ((nodes & 127) === 0 && typeof performance !== 'undefined' && performance.now() - start >= timeBudgetMs) {
      return false;
    }
    const frame = stack[stack.length - 1]!;
    if (frame.idx >= frame.moves.length || stack.length > 260) {
      stack.pop();
      continue;
    }
    const a = frame.moves[frame.idx++]!;
    nodes++;
    const next = apply(frame.state, 0, a, 0);
    if (!next) continue;
    if (next.won || canAutoComplete(next)) return true;
    const key = stateKey(next);
    if (visited.has(key)) continue;
    visited.add(key);
    const clean: SolitaireState = { ...next, undo: [] };
    stack.push({ state: clean, moves: candidateSolverMoves(clean), idx: 0 });
  }
  return false;
}

export function init(players: PlayerInfo[], st: SolitaireSettings, seed: number, _now = 0): SolitaireState {
  if (!st.winnable) return deal(players, st, seed);
  let curSeed = seed;
  let last: SolitaireState | null = null;
  for (let attempt = 0; attempt < WINNABLE_MAX_ATTEMPTS; attempt++) {
    const candidate = deal(players, st, curSeed);
    last = candidate;
    if (isWinnable(candidate, WINNABLE_TIME_BUDGET_MS)) return candidate;
    curSeed = candidate.rng;
  }
  return last!;
}

export function apply(s: SolitaireState, seat: Seat, a: SolitaireAction, now: number): SolitaireState | null {
  if (seat !== 0) return null;
  switch (a.t) {
    case 'draw':
      return applyDraw(s, now);
    case 'move':
      return applyMove(s, a.from, a.to, a.count, now, true);
    case 'undo':
      return applyUndo(s, now);
    case 'auto':
      return applyAuto(s, now);
    case 'resign': {
      if (s.over || s.auto) return null;
      const elapsedMs = s.startedAt !== null ? Math.max(s.elapsedMs, now - s.startedAt) : 0;
      return { ...s, elapsedMs, over: true, won: false };
    }
    case 'new': {
      const players: PlayerInfo[] = [{ seat: 0, name: s.names[0] ?? 'Player', kind: 'human' }];
      return init(players, s.settings, s.rng, now);
    }
  }
}

export function tick(s: SolitaireState, now: number): SolitaireState | null {
  if (s.over) return null;
  if (s.auto) {
    if (now > s.lastAutoAt && now - s.lastAutoAt < AUTO_STEP_MS) return null;
    const step = nextAutoMove(s);
    if (!step) return { ...s, auto: false };
    const next = applyMove(s, step.from, step.to, 1, now, false);
    if (!next) return { ...s, auto: false };
    return { ...next, lastAutoAt: now };
  }
  if (s.startedAt !== null && now > s.startedAt) {
    const nextElapsed = Math.max(s.elapsedMs, now - s.startedAt);
    if (Math.floor(nextElapsed / 1000) > Math.floor(s.elapsedMs / 1000)) {
      return { ...s, elapsedMs: nextElapsed };
    }
  }
  return null;
}

export function view(s: SolitaireState, seat: Seat | null): SolitaireView {
  const reveal = seat === null || s.over;
  return {
    settings: { ...s.settings },
    stock: s.stock.length,
    waste: s.waste.slice(-3),
    wasteCount: s.waste.length,
    foundations: [s.foundations[0].slice(), s.foundations[1].slice(), s.foundations[2].slice(), s.foundations[3].slice()],
    tableau: s.tableau.map((p) => ({
      down: reveal ? p.down.slice() : p.down.map(() => null),
      up: p.up.slice(),
    })),
    score: s.score,
    moves: s.moves,
    recycles: s.recycles,
    elapsedMs: s.elapsedMs,
    auto: s.auto,
    over: s.over,
    won: s.won,
    canAuto: canAutoComplete(s),
    canUndo: !s.over && !s.auto && s.undo.length > 0,
    names: s.names.slice(),
  };
}

export function parseView(x: unknown): SolitaireView | null {
  if (!isObj(x)) return null;
  const { settings, stock, waste, wasteCount, foundations, tableau, score, moves, recycles, elapsedMs, auto, over, won, canAuto, canUndo, names } = x;
  if (!isObj(settings)) return null;
  if (settings.draw !== 1 && settings.draw !== 3) return null;
  if (settings.scoring !== 'standard' && settings.scoring !== 'vegas') return null;
  if (typeof settings.winnable !== 'boolean') return null;
  if (!isInt(stock, 0, 52)) return null;
  const parsedWaste = parseCards(waste, 3);
  if (parsedWaste === null) return null;
  if (!isInt(wasteCount, parsedWaste.length, 52)) return null;
  if (!Array.isArray(foundations) || foundations.length !== 4 || !foundations.every((f) => parseCards(f, 13) !== null)) return null;
  if (!Array.isArray(tableau) || tableau.length !== 7) return null;
  for (const p of tableau) {
    if (!isObj(p)) return null;
    if (!Array.isArray(p.down) || p.down.length > 20 || !p.down.every((c) => c === null || parseCards([c], 1) !== null)) return null;
    if (parseCards(p.up, 20) === null) return null;
  }
  if (!isInt(score, -52, 1_000_000)) return null;
  if (!isInt(moves, 0, 1_000_000) || !isInt(recycles, 0, 1_000_000)) return null;
  if (typeof elapsedMs !== 'number' || !Number.isFinite(elapsedMs) || elapsedMs < 0 || elapsedMs > 1e10) return null;
  if (typeof auto !== 'boolean' || typeof over !== 'boolean' || typeof won !== 'boolean' || typeof canAuto !== 'boolean' || typeof canUndo !== 'boolean') return null;
  if (!Array.isArray(names) || names.length !== 1 || typeof names[0] !== 'string' || names[0].length > 40) return null;
  return x as unknown as SolitaireView;
}

export function formatScore(score: number, scoring: ScoringMode): string {
  if (scoring === 'vegas') return score < 0 ? `-$${-score}` : `$${score}`;
  return String(score);
}

export function formatTime(elapsedMs: number): string {
  const totalSec = Math.max(0, Math.floor(elapsedMs / 1000));
  const mins = Math.floor(totalSec / 60);
  const secs = totalSec % 60;
  return `${mins}:${secs < 10 ? '0' : ''}${secs}`;
}

export function summary(v: SolitaireView): ViewSummary {
  const scoreStr = formatScore(v.score, v.settings.scoring);
  const timeStr = formatTime(v.elapsedMs);
  const status = `Score ${scoreStr} · ${v.moves} ${v.moves === 1 ? 'move' : 'moves'} · ${timeStr}`;
  if (!v.over) {
    return {
      toAct: v.auto ? [] : [0],
      scores: [scoreStr],
      status,
      outcome: null,
    };
  }
  return {
    toAct: [],
    scores: [scoreStr],
    status,
    outcome: {
      winners: v.won ? [0] : [],
      title: v.won ? 'Solved!' : 'Deal given up',
      text: `${v.won ? 'Solved' : 'Gave up'} · Score ${scoreStr} · ${v.moves} ${v.moves === 1 ? 'move' : 'moves'} · ${timeStr}`,
    },
  };
}

/** Find the best legal destination for tapping a card/stack on a view. */
export function bestAutoMove(v: SolitaireView, from: PileId, count: number): DestId | null {
  if (count === 1) {
    let card: Card | null = null;
    if (from === 'w') card = v.waste[v.waste.length - 1] ?? null;
    else if (isTableauId(from)) {
      const up = v.tableau[pileIndex(from)]!.up;
      card = up[up.length - 1] ?? null;
    }
    if (card) {
      const f = findFoundationDest(v, card);
      if (f) return f;
    }
  }
  // Prefer non-empty tableau piles first, then empty tableau piles.
  for (const tid of TABLEAU_IDS) {
    if (tid === from || v.tableau[pileIndex(tid)]!.up.length === 0) continue;
    if (canMoveCards(v, from, tid, count)) return tid;
  }
  for (const tid of TABLEAU_IDS) {
    if (tid === from || v.tableau[pileIndex(tid)]!.up.length > 0) continue;
    if (canMoveCards(v, from, tid, count)) return tid;
  }
  return null;
}

export function parseAction(x: unknown): SolitaireAction | null {
  if (!isObj(x) || typeof x.t !== 'string') return null;
  switch (x.t) {
    case 'draw':
    case 'undo':
    case 'auto':
    case 'resign':
    case 'new':
      return { t: x.t };
    case 'move': {
      if (!isPileId(x.from) || !isDestId(x.to) || x.from === x.to) return null;
      const count = x.count === undefined ? 1 : x.count;
      if (!isInt(count, 1, 13)) return null;
      return { t: 'move', from: x.from, to: x.to, count };
    }
    default:
      return null;
  }
}

export const engine: GameEngine<SolitaireState, SolitaireAction, SolitaireView, SolitaireSettings> = {
  init: (players, st, seed, now) => init(players, st, seed, now),
  parseAction,
  apply,
  tick,
  view,
  parseView,
  summary,
  bot: () => null,
};
