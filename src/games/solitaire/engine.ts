/**
 * Klondike Solitaire engine. Pure and deterministic (see src/games/types.ts and PLAN.md).
 * Stock, waste, 4 foundations ('f0'..'f3'), and 7 tableau columns ('t0'..'t6').
 */
import { cardLabel, isRed, parseCards, rankOf, shuffledDeck, suitOf, type Card, type Suit } from '../../cards/deck';
import { makeRng } from '../rng';
import type { GameEngine, PlayerInfo, Seat, ViewSummary } from '../types';
import { bool, isInt, isObj, pick } from '../util';
import { PROVEN_DRAW_1, PROVEN_DRAW_3 } from './deals';
import { canProgress, solveBoard, type SolverBoard, type SolverStep } from './solver';

export type DrawMode = 1 | 3;
export type ScoringMode = 'standard' | 'vegas';
/** What may start an empty column: only a king (the classic rule) or any card. */
export type EmptyRule = 'king' | 'any';

export interface SolitaireSettings {
  draw: DrawMode;
  scoring: ScoringMode;
  winnable: boolean;
  empty: EmptyRule;
}

export const DEFAULT_SETTINGS: SolitaireSettings = {
  draw: 1,
  scoring: 'standard',
  winnable: true,
  empty: 'king',
};

export function parseSettings(x: unknown): SolitaireSettings {
  const o = isObj(x) ? x : {};
  return {
    draw: o.draw === 3 ? 3 : 1,
    scoring: pick(o.scoring, ['standard', 'vegas'] as const, 'standard'),
    winnable: bool(o.winnable, true),
    empty: pick(o.empty, ['king', 'any'] as const, 'king'),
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
  | { t: 'new' }
  /** Ask for a good move. It appears in the view until the next move. */
  | { t: 'hint' }
  /** Lay the same deal out again (can be undone). */
  | { t: 'restart' }
  /** The app went to the background, or a menu is open: the clock stands still until the player is back. */
  | { t: 'pause' }
  | { t: 'resume' };

/** proven: the solver has won this very deal; unproven: it looked and found no way; random: nobody looked. */
export type DealKind = 'proven' | 'unproven' | 'random';

export interface HintInfo {
  /** Null when no useful move was found. */
  action: SolitaireAction | null;
  /** True when this move is part of a complete way to win. */
  sure: boolean;
}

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
  plan: SolitaireAction[] | null;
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
  /** Up to when the time has been counted. Null before the first move. */
  clockAt: number | null;
  elapsedMs: number;
  paused: boolean;
  auto: boolean;
  lastAutoAt: number;
  over: boolean;
  won: boolean;
  undo: SolitaireSnap[];
  /** The board as it was dealt. */
  start: SolitaireSnap | null;
  names: string[];
  rng: number;
  deal: DealKind;
  /** The rest of a known way to win from here. Never in the view. */
  plan: SolitaireAction[] | null;
  hint: HintInfo | null;
  /** Nothing can change any more, see canProgress. */
  stuck: boolean;
  hints: number;
  undos: number;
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
  deal: DealKind;
  paused: boolean;
  hint: HintInfo | null;
  stuck: boolean;
  hints: number;
  undos: number;
}

export const FOUNDATION_IDS: readonly FoundationId[] = ['f0', 'f1', 'f2', 'f3'];
export const TABLEAU_IDS: readonly TableauId[] = ['t0', 't1', 't2', 't3', 't4', 't5', 't6'];
const MAX_UNDO = 3000;
const AUTO_STEP_MS = 120;
/** A gap this long between two ticks means the device slept: that time does not count. */
const SLEEP_MS = 3000;
/** Positions the solver may look at: per deal, for all deals together (under 0.1 s on a laptop), and for one hint. */
const DEAL_NODES = 1200;
const ALL_NODES = 20_000;
const HINT_NODES = 10_000;
/** The home pile takes this long to settle before the results open (the UI sends the cards home meanwhile). */
export const HOME_MS = 3700;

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

/** States are never changed in place, so a snapshot may share their arrays. */
function snap(s: SolitaireState): SolitaireSnap {
  return { stock: s.stock, waste: s.waste, foundations: s.foundations, tableau: s.tableau, score: s.score, moves: s.moves, recycles: s.recycles, plan: s.plan };
}

function pushUndo(s: SolitaireState): SolitaireSnap[] {
  return [...(s.undo.length >= MAX_UNDO ? s.undo.slice(1) : s.undo), snap(s)];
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
  const s: SolitaireState = {
    settings: st,
    stock,
    waste: [],
    foundations: [[], [], [], []],
    tableau,
    score: st.scoring === 'vegas' ? -52 : 0,
    moves: 0,
    recycles: 0,
    clockAt: null,
    elapsedMs: 0,
    paused: false,
    auto: false,
    lastAutoAt: 0,
    over: false,
    won: false,
    undo: [],
    start: null,
    names: [players[0]?.name ?? 'Player'],
    rng: rng.state(),
    deal: 'random',
    plan: null,
    hint: null,
    stuck: false,
    hints: 0,
    undos: 0,
  };
  return { ...s, start: snap(s) };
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

/** Every card is face up and within reach: the rest can go home by itself. */
export function canAutoComplete(s: {
  over: boolean;
  auto: boolean;
  settings: SolitaireSettings;
  stock: readonly Card[] | number;
  waste: readonly Card[];
  tableau: readonly { down: readonly (Card | null)[]; up: readonly Card[] }[];
}): boolean {
  if (s.over || s.auto || s.tableau.some((p) => p.down.length > 0)) return false;
  const talon = (typeof s.stock === 'number' ? s.stock : s.stock.length) + s.waste.length;
  // Turning one card at a time without a limit reaches every card of the stock.
  if (talon > 0) return s.settings.draw === 1 && s.settings.scoring === 'standard';
  return s.tableau.some((p) => p.up.length > 0);
}

/** Check if moving `count` cards from `from` to `to` is legal on any state-like or view-like board. */
export function canMoveCards(
  board: {
    settings?: SolitaireSettings;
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
    return tp.down.length === 0 && (leadRank === 13 || board.settings?.empty === 'any');
  }
  const top = tp.up[tp.up.length - 1]!;
  return isRed(top) !== isRed(lead) && rankOf(top) === leadRank + 1;
}

/** Count the time up to `now`. A player's move also ends a pause. */
function clock(s: SolitaireState, now: number): Pick<SolitaireState, 'clockAt' | 'elapsedMs' | 'paused'> {
  return { clockAt: now, elapsedMs: s.elapsedMs + (s.clockAt === null || s.paused ? 0 : Math.max(0, now - s.clockAt)), paused: false };
}

function applyDraw(s: SolitaireState, now: number): SolitaireState | null {
  if (s.over || s.auto) return null;
  if (s.stock.length === 0 && !canRecycle(s)) return null;

  const time = clock(s, now);
  const undo = pushUndo(s);

  if (s.stock.length > 0) {
    const n = Math.min(s.settings.draw, s.stock.length);
    const drawn = s.stock.slice(s.stock.length - n).reverse();
    const stock = s.stock.slice(0, s.stock.length - n);
    const waste = [...s.waste, ...drawn];
    return { ...s, stock, waste, moves: s.moves + 1, ...time, undo };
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
    ...time,
    undo,
  };
}

function applyMove(s: SolitaireState, from: PileId, to: DestId, count: number, now: number, recordUndo = true): SolitaireState | null {
  if (s.over) return null;
  if (!canMoveCards(s, from, to, count)) return null;

  // The cards that go home by themselves do not cost the player any time.
  const time = s.auto ? { clockAt: now, elapsedMs: s.elapsedMs, paused: false } : clock(s, now);
  const undo = recordUndo ? pushUndo(s) : s.undo;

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

  const won = foundations.every((f) => f.length === 13);
  if (won) score += timeBonus(s.settings, time.elapsedMs);

  return {
    ...s,
    waste,
    foundations,
    tableau,
    score,
    moves: s.moves + 1,
    ...time,
    over: won,
    won,
    auto: won ? false : s.auto,
    undo,
  };
}

function timeBonus(st: SolitaireSettings, elapsedMs: number): number {
  const seconds = Math.floor(elapsedMs / 1000);
  return st.scoring === 'standard' && seconds > 30 ? Math.floor(700000 / seconds) : 0;
}

function applyUndo(s: SolitaireState, now: number): SolitaireState | null {
  if (s.over || s.auto || s.undo.length === 0) return null;
  return { ...s, ...s.undo[s.undo.length - 1]!, ...clock(s, now), undo: s.undo.slice(0, -1), undos: s.undos + 1 };
}

function applyRestart(s: SolitaireState, now: number): SolitaireState | null {
  if (s.over || s.auto || s.moves === 0 || !s.start) return null;
  return { ...s, ...s.start, ...clock(s, now), undo: pushUndo(s) };
}

function applyAuto(s: SolitaireState, now: number): SolitaireState | null {
  if (!canAutoComplete(s)) return null;
  return { ...s, ...clock(s, now), auto: true, lastAutoAt: now - AUTO_STEP_MS };
}

/** Send the lowest card that fits home, also straight out of the stock (nobody has to turn it over and over). */
function autoStep(s: SolitaireState, now: number): SolitaireState | null {
  let best: { rank: number; card: Card; from: PileId | 's'; to: FoundationId } | null = null;
  const look = (card: Card | undefined, from: PileId | 's') => {
    const to = card ? findFoundationDest(s, card) : null;
    if (card && to && (!best || rankOf(card) < best.rank)) best = { rank: rankOf(card), card, from, to };
  };
  for (const tid of TABLEAU_IDS) look(s.tableau[pileIndex(tid)]!.up.slice(-1)[0], tid);
  for (const c of s.waste) look(c, 'w');
  for (const c of s.stock) look(c, 's');
  if (!best) return null;
  const { card, from, to } = best as { card: Card; from: PileId | 's'; to: FoundationId };
  if (from !== 'w' && from !== 's') return applyMove(s, from, to, 1, now, false);
  // Put the card on top of the waste, then play it from there.
  const ready = { ...s, stock: s.stock.filter((c) => c !== card), waste: [...s.waste.filter((c) => c !== card), card] };
  return applyMove(ready, 'w', to, 1, now, false);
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
        if (tp.down.length === 0 && (rankOf(c) === 13 || s.settings.empty === 'any')) return true;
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

// ---------------------------------------------------------------- solver

const SUIT_NO: Record<Suit, number> = { S: 0, H: 1, C: 2, D: 3 };
const num = (c: Card) => SUIT_NO[suitOf(c)!] * 13 + rankOf(c) - 1;

export function toBoard(s: SolitaireState): SolverBoard {
  const home = [0, 0, 0, 0];
  for (const f of s.foundations) if (f.length) home[SUIT_NO[suitOf(f[0]!)!]] = f.length;
  return {
    home,
    cols: s.tableau.map((p) => [...p.down, ...p.up].map(num)),
    down: s.tableau.map((p) => p.down.length),
    talon: [...s.waste, ...s.stock.slice().reverse()].map(num),
    waste: s.waste.length,
    draw: s.settings.draw,
    recycles: s.settings.scoring === 'vegas' ? (s.settings.draw === 1 ? 0 : 2) - s.recycles : Infinity,
    anyOnEmpty: s.settings.empty === 'any',
  };
}

/** Play the solver's steps by the rules of this engine, so a solution counts only if every move really is legal. */
function toActions(s: SolitaireState, steps: SolverStep[]): SolitaireAction[] | null {
  const out: SolitaireAction[] = [];
  let cur: SolitaireState = { ...s, undo: [], auto: false };
  const go = (a: SolitaireAction, next: SolitaireState | null): boolean => {
    if (!next) return false;
    out.push(a);
    cur = { ...next, undo: [] };
    return true;
  };
  for (const st of steps) {
    let turns = st.draws;
    // Turning the waste over is an extra tap when the stock is empty; the solver counts it as one draw as well.
    while (turns-- > 0) if (!go({ t: 'draw' }, applyDraw(cur, 0))) return null;
    const from: PileId = st.from < 0 ? 'w' : TABLEAU_IDS[st.from]!;
    const card = (from === 'w' ? cur.waste : cur.tableau[st.from]!.up).slice(-1)[0];
    const to = st.to < 0 ? card && findFoundationDest(cur, card) : TABLEAU_IDS[st.to]!;
    if (!to || !go({ t: 'move', from, to, count: st.count }, applyMove(cur, from, to, st.count, 0, false))) return null;
  }
  return cur.won || canAutoComplete(cur) ? out : null;
}

/** A complete way to win from here (up to the point where the rest goes home by itself), or null if none was found. */
export function solve(s: SolitaireState, limit = HINT_NODES): SolitaireAction[] | null {
  const steps = solveBoard(toBoard(s), limit);
  return steps && toActions(s, steps);
}

export const isWinnable = (s: SolitaireState, limit = HINT_NODES): boolean => solve(s, limit) !== null;

export function init(players: PlayerInfo[], st: SolitaireSettings, seed: number, _now = 0): SolitaireState {
  const first = deal(players, st, seed);
  if (!st.winnable) return first;
  const proven = (s: SolitaireState): SolitaireState | null => {
    const plan = solve(s, DEAL_NODES);
    return plan && { ...s, deal: 'proven', plan, start: { ...s.start!, plan } };
  };
  let s = first;
  for (let used = 0; used < ALL_NODES; used += DEAL_NODES) {
    const ok = proven(s);
    if (ok) return ok;
    s = deal(players, st, s.rng);
  }
  // Out of luck (mostly "Vegas, draw 1", where few deals can be won): take one that is known to work.
  const list = st.draw === 1 ? PROVEN_DRAW_1 : PROVEN_DRAW_3;
  const known = proven(deal(players, st, list[makeRng(s.rng).int(list.length)]!));
  return known ? { ...known, rng: s.rng } : { ...first, deal: 'unproven' };
}

const sameAction = (a: SolitaireAction, b: SolitaireAction): boolean =>
  a.t === b.t && (a.t !== 'move' || (b.t === 'move' && a.from === b.from && a.to === b.to && a.count === b.count));

/** After a move: keep the known way to win if it was followed, and see whether anything can still be done. */
function settle(prev: SolitaireState, a: SolitaireAction, next: SolitaireState | null): SolitaireState | null {
  if (!next) return null;
  const plan = prev.plan?.length && sameAction(prev.plan[0]!, a) ? prev.plan.slice(1) : null;
  return { ...next, plan, hint: null, stuck: !next.over && !plan && !canProgress(toBoard(next)) };
}

function applyHint(s: SolitaireState, now: number): SolitaireState | null {
  if (s.over || s.auto) return null;
  const plan = s.stuck ? null : s.plan?.length ? s.plan : solve(s);
  const next = plan?.[0] ?? null;
  const time = s.clockAt === null ? {} : clock(s, now);
  return { ...s, ...time, plan, hints: s.hints + 1, hint: next ? { action: next, sure: true } : { action: s.stuck ? null : hint(s), sure: false } };
}

export function apply(s: SolitaireState, seat: Seat, a: SolitaireAction, now: number): SolitaireState | null {
  if (seat !== 0) return null;
  switch (a.t) {
    case 'draw':
      return settle(s, a, applyDraw(s, now));
    case 'move':
      return s.auto ? null : settle(s, a, applyMove(s, a.from, a.to, a.count, now, true));
    case 'undo': {
      const back = applyUndo(s, now);
      return back && { ...back, hint: null, stuck: !back.plan && !canProgress(toBoard(back)) };
    }
    case 'restart': {
      const again = applyRestart(s, now);
      return again && { ...again, hint: null, stuck: false };
    }
    case 'auto': {
      const go = applyAuto(s, now);
      return go && { ...go, hint: null };
    }
    case 'hint':
      return applyHint(s, now);
    case 'pause':
      if (s.over || s.paused) return null;
      return { ...s, ...(s.clockAt === null || s.auto ? {} : clock(s, now)), paused: true };
    case 'resume':
      if (s.over || !s.paused) return null;
      return { ...s, clockAt: s.clockAt === null ? null : now, paused: false };
    case 'resign':
      if (s.over || s.auto) return null;
      return { ...s, ...(s.clockAt === null ? {} : clock(s, now)), hint: null, stuck: false, over: true, won: false };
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
    const next = autoStep(s, now);
    return next ? { ...next, lastAutoAt: now } : { ...s, auto: false };
  }
  if (s.clockAt === null || s.paused) return null;
  const gap = now - s.clockAt;
  if (gap > SLEEP_MS) return { ...s, clockAt: now };
  if (Math.floor((s.elapsedMs + gap) / 1000) > Math.floor(s.elapsedMs / 1000)) return { ...s, ...clock(s, now) };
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
    deal: s.deal,
    paused: s.paused,
    hint: s.hint,
    stuck: s.stuck,
    hints: s.hints,
    undos: s.undos,
  };
}

export function parseView(x: unknown): SolitaireView | null {
  if (!isObj(x)) return null;
  const { settings, stock, waste, wasteCount, foundations, tableau, score, moves, recycles, elapsedMs, auto, over, won, canAuto, canUndo, names, hint: tip } = x;
  if (!isObj(settings)) return null;
  if (settings.draw !== 1 && settings.draw !== 3) return null;
  if (settings.scoring !== 'standard' && settings.scoring !== 'vegas') return null;
  if (typeof settings.winnable !== 'boolean') return null;
  if (settings.empty !== 'king' && settings.empty !== 'any') return null;
  if (x.deal !== 'proven' && x.deal !== 'unproven' && x.deal !== 'random') return null;
  if (typeof x.paused !== 'boolean' || typeof x.stuck !== 'boolean' || !isInt(x.hints, 0, 1e6) || !isInt(x.undos, 0, 1e6)) return null;
  if (tip !== null && (!isObj(tip) || typeof tip.sure !== 'boolean' || (tip.action !== null && !parseAction(tip.action)))) return null;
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

export const cardsHome = (v: SolitaireView): number => v.foundations.reduce((n, f) => n + f.length, 0);
export const movesText = (n: number): string => `${n} ${n === 1 ? 'move' : 'moves'}`;

/** The running time is on the table, not here: this line is read out by screen readers whenever it changes. */
export function summary(v: SolitaireView): ViewSummary {
  const score = formatScore(v.score, v.settings.scoring);
  const status = `Score ${score} · ${movesText(v.moves)}`;
  if (!v.over) return { toAct: v.auto ? [] : [0], scores: [score], status, outcome: null };
  const time = formatTime(v.elapsedMs);
  return {
    toAct: [],
    scores: [score],
    status,
    lingerMs: v.won ? HOME_MS : 0,
    outcome: {
      winners: v.won ? [0] : [],
      title: v.won ? 'Solved!' : 'You gave up this deal',
      text: v.won ? `All 52 cards are home, in ${time} and ${movesText(v.moves)}.` : `${cardsHome(v)} of 52 cards were home after ${time}.`,
    },
  };
}

// ---------------------------------------------------------------- why not

const RANK_WORD = ['', 'ace', '2', '3', '4', '5', '6', '7', '8', '9', '10', 'jack', 'queen', 'king'];
const PLURAL: Record<Suit, string> = { S: 'spades', H: 'hearts', D: 'diamonds', C: 'clubs' };
const needs = (c: Card) => `a ${isRed(c) ? 'black' : 'red'} ${RANK_WORD[rankOf(c) + 1]}`;

type Board = Parameters<typeof canMoveCards>[0];

function movingCards(b: Board, from: PileId, count: number): readonly Card[] {
  if (from === 'w') return b.waste.slice(-1);
  if (isFoundationId(from)) return b.foundations[pileIndex(from)]!.slice(-1);
  return b.tableau[pileIndex(from)]!.up.slice(-count);
}

/** In words: why these cards cannot go there. Null when they can. */
export function whyNot(b: Board, from: PileId, to: DestId, count = 1): string | null {
  if (canMoveCards(b, from, to, count)) return null;
  const c = movingCards(b, from, count)[0];
  if (!c) return 'There is no card to move.';
  const name = cardLabel(c);
  if (isFoundationId(to)) {
    if (count > 1) return 'Cards go home one at a time.';
    const pile = b.foundations[pileIndex(to)]!;
    if (!pile.length) return `An empty home pile starts with an ace, not with the ${name}.`;
    const top = pile[pile.length - 1]!;
    const suit = suitOf(top)!;
    if (pile.length === 13) return `The ${PLURAL[suit]} are complete.`;
    return `This pile takes ${PLURAL[suit]} in order: next is the ${cardLabel(RANK_CODE[pile.length + 1]! + suit)}.`;
  }
  const up = b.tableau[pileIndex(to)]!.up;
  if (!up.length) return `Only a king may start an empty column. The ${name} needs ${needs(c)}. You can allow any card in the settings of the next deal.`;
  const top = up[up.length - 1]!;
  if (rankOf(c) === 13) return `A king goes on nothing but an empty column.`;
  if (rankOf(top) === rankOf(c) + 1) return `Red and black take turns: the ${name} needs ${needs(c)}, not the ${cardLabel(top)}.`;
  return `The ${name} needs ${needs(c)}, not the ${cardLabel(top)}.`;
}
const RANK_CODE = ' A23456789TJQK';

/** In words: why tapping these cards does nothing. */
export function whyNowhere(b: Board, from: PileId, count: number): string {
  if (isFoundationId(from)) return 'This card is home. Drag it back to a column if you need it.';
  const c = movingCards(b, from, count)[0];
  if (!c) return 'There is no card to move.';
  const name = cardLabel(c);
  if (rankOf(c) === 13) {
    const clean = from !== 'w' && b.tableau[pileIndex(from)]!.down.length === 0 && b.tableau[pileIndex(from)]!.up.length === count;
    return clean ? `The ${name} already has a column of its own.` : `The ${name} needs an empty column.`;
  }
  const free = b.tableau.some((p) => !p.up.length && !p.down.length) && b.settings?.empty !== 'any';
  return `No place for the ${name} now: it needs ${needs(c)}.${free ? ' Only a king may start an empty column.' : ''}`;
}

/** Find the best legal destination for tapping a card/stack on a view. */
export function bestAutoMove(v: SolitaireView, from: PileId, count: number): DestId | null {
  // Cards at home only come back when they are dragged.
  if (isFoundationId(from)) return null;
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
  const own = from === 'w' ? null : v.tableau[pileIndex(from as TableauId)]!;
  // Moving a whole open column to another empty place changes nothing.
  if (own && own.down.length === 0 && own.up.length === count) return null;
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
    case 'hint':
    case 'restart':
    case 'pause':
    case 'resume':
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
