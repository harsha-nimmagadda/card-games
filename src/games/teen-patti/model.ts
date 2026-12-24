/**
 * Teen Patti shared types, settings, view redaction/validation, betting option helpers, and summary.
 * Pure, no DOM.
 */
import { isJoker, parseCards, type Card } from '../../cards/deck';
import { formatChips } from '../../cards/render';
import type { Seat, ViewSummary } from '../types';
import { bool, isInt, isIntArray, isObj } from '../util';

/** How long each pot of a hand is shown (one after the other), and the pause before the next deal. */
export const POT_SHOW_MS = 2300;
export const HAND_OVER_MS = 5000;
export const handOverMs = (res: TPHandResult | null): number => HAND_OVER_MS + POT_SHOW_MS * ((res?.pots.length ?? 1) - 1);
/** After an accepted sideshow: how long the table waits when only bots compared, and for people who do not press Continue. */
export const COMPARE_BOTS_MS = 2400;
export const COMPARE_MAX_MS = 20_000;

export type PotLimitSetting = 0 | 128 | 1024;
export type MatchLengthSetting = 20 | 0;

export interface TPSettings {
  startingChips: 1000 | 5000;
  boot: 5 | 10 | 50;
  potLimit: PotLimitSetting;
  sideshow: boolean;
  matchLength: MatchLengthSetting;
}

export const DEFAULT_SETTINGS: TPSettings = {
  startingChips: 1000,
  boot: 10,
  potLimit: 1024,
  sideshow: true,
  matchLength: 20,
};

export function parseSettings(x: unknown): TPSettings {
  const o = isObj(x) ? x : {};
  const startingChips = o.startingChips === 5000 ? 5000 : 1000;
  const boot = o.boot === 5 || o.boot === 50 ? o.boot : 10;
  const potLimit: PotLimitSetting = o.potLimit === 0 || o.potLimit === 128 ? o.potLimit : 1024;
  const sideshow = bool(o.sideshow, true);
  const matchLength: MatchLengthSetting = o.matchLength === 0 ? 0 : 20;
  return { startingChips, boot, potLimit, sideshow, matchLength };
}

/** 'compare': a sideshow was accepted, and the two players are looking at each other's cards. */
export type TPPhase = 'play' | 'sideshow' | 'compare' | 'handOver' | 'over';

export interface PendingSideshow {
  requester: Seat;
  target: Seat;
}

export type TPLastEvent =
  | { type: 'deal'; hand: number; boot: number }
  | { type: 'see'; seat: Seat }
  | { type: 'pack'; seat: Seat }
  | { type: 'bet'; seat: Seat; amount: number; blind: boolean; raised: boolean; allIn: boolean }
  | { type: 'sideshowReq'; seat: Seat; target: Seat; amount: number }
  | { type: 'sideshowRes'; seat: Seat; target: Seat; accepted: boolean; loser: Seat | null }
  | { type: 'show'; seat: Seat; target: Seat; amount: number; winners: Seat[]; handName: string }
  | { type: 'forcedShow'; reason: 'potLimit' | 'allIn'; winners: Seat[]; handName: string }
  | { type: 'foldWin'; winners: Seat[]; pot: number };

export interface TPPot {
  amount: number;
  winners: Seat[];
  /** The winning hand; null when everyone else packed. */
  handName: string | null;
}

export interface TPHandResult {
  /** Everyone who won something. */
  winners: Seat[];
  /** Chips that were won (an unmatched bet that goes back to its owner is not counted). */
  pot: number;
  payouts: number[];
  reason: 'fold' | 'show' | 'potLimit' | 'allIn';
  /** Name of the hand that won the main pot. */
  handName: string | null;
  /** Main pot first; more than one after an all-in. */
  pots: TPPot[];
  /** Hand names of the players who showed. */
  seatHands: (string | null)[];
}

export interface TPStats {
  /** Chips per seat at the start and after every hand (thinned out in very long matches). */
  history: number[][];
  biggestPot: { seat: Seat; amount: number; hand: number; handName: string | null } | null;
  /** Biggest pot won without ever looking at the cards. */
  blindWin: { seat: Seat; amount: number; hand: number } | null;
  bestHand: { seat: Seat; hand: number; cards: Card[]; name: string } | null;
  sideshowWins: number[];
}

export interface TPState {
  settings: TPSettings;
  names: string[];
  chips: number[];
  contrib: number[];
  pot: number;
  stake: number;
  hands: Card[][];
  seen: boolean[];
  packed: boolean[];
  busted: boolean[];
  /** Last thing each player did this hand, e.g. "Raised 40". */
  acts: (string | null)[];
  /**
   * Every payment as [blind units, chips]. A seen player pays twice the chips for the same unit, so units are what make
   * bets comparable: an all-in player competes for everyone's chips up to their own number of units.
   */
  ledger: [number, number][][];
  humans: boolean[];
  /** People still looking at a sideshow result. */
  looking: Seat[];
  compareAt: number;
  stats: TPStats;
  publicRevealed: boolean[];
  sideshowReveals: boolean[][];
  dealer: Seat;
  turn: Seat;
  phase: TPPhase;
  pendingSideshow: PendingSideshow | null;
  hand: number;
  handOverAt: number;
  handResult: TPHandResult | null;
  last: TPLastEvent | null;
  moves: number;
  rng: number;
}

export type TPAction =
  | { t: 'see' }
  | { t: 'pack' }
  | { t: 'call' }
  | { t: 'raise' }
  | { t: 'show' }
  | { t: 'sideshow'; accept?: boolean }
  /** Seen enough of the sideshow result. */
  | { t: 'ok' }
  | { t: 'next' };

export interface TPView {
  settings: TPSettings;
  names: string[];
  chips: number[];
  contrib: number[];
  pot: number;
  stake: number;
  hands: (Card[] | number)[];
  seen: boolean[];
  packed: boolean[];
  busted: boolean[];
  publicRevealed: boolean[];
  dealer: Seat;
  turn: Seat;
  phase: TPPhase;
  pendingSideshow: PendingSideshow | null;
  looking: Seat[];
  acts: (string | null)[];
  hand: number;
  handResult: TPHandResult | null;
  last: TPLastEvent | null;
  moves: number;
  /** Only once the match is over. */
  stats: TPStats | null;
}

export function activeSeats(s: { packed: readonly boolean[] }): Seat[] {
  const out: Seat[] = [];
  for (let i = 0; i < s.packed.length; i++) if (!s.packed[i]) out.push(i);
  return out;
}

/** Previous active (non-packed) player walking counter-clockwise from `seat`. */
export function prevActiveSeat(s: { packed: readonly boolean[] }, seat: Seat): Seat | null {
  const n = s.packed.length;
  for (let step = 1; step < n; step++) {
    const i = (seat - step + n) % n;
    if (!s.packed[i]) return i;
  }
  return null;
}

export function maxStakeFor(st: TPSettings): number {
  const blindCap = 128 * st.boot;
  return st.potLimit > 0 ? Math.min(blindCap, st.potLimit * st.boot) : blindCap;
}

export interface BetOptions {
  isBlind: boolean;
  rawCallAmt: number;
  callAmt: number;
  raiseAmt: number;
  canSee: boolean;
  canCall: boolean;
  canRaise: boolean;
  canShow: boolean;
  /** Two players left, but the other one is blind and I am not. */
  showBlocked: boolean;
  showAmt: number;
  sideshowTarget: Seat | null;
}

export function betOptions(s: Pick<TPView, 'settings' | 'chips' | 'stake' | 'seen' | 'packed' | 'phase' | 'turn'>, seat: Seat): BetOptions {
  const isBlind = !s.seen[seat];
  const myChips = s.chips[seat] ?? 0;
  const rawCallAmt = isBlind ? s.stake : 2 * s.stake;
  const callAmt = Math.min(myChips, rawCallAmt);
  const raiseAmt = isBlind ? 2 * s.stake : 4 * s.stake;
  const act = activeSeats(s);
  const activeCount = act.length;
  const canActPlay = s.phase === 'play' && s.turn === seat && !s.packed[seat];
  const canSee = canActPlay && isBlind && myChips > 0;
  const canCall = canActPlay && myChips > 0;
  // Raising against people who are all-in would only push chips back and forth.
  const canRaise = canActPlay && myChips >= raiseAmt && s.stake * 2 <= maxStakeFor(s.settings) && act.some((o) => o !== seat && s.chips[o]! > 0);
  const lastTwo = canActPlay && activeCount === 2 && myChips > 0;
  // A seen player may not demand a Show from somebody who is still playing blind.
  const showBlocked = lastTwo && !isBlind && act.some((o) => o !== seat && !s.seen[o]);
  const canShow = lastTwo && !showBlocked;
  let sideshowTarget: Seat | null = null;
  if (canActPlay && s.settings.sideshow && activeCount > 2 && !isBlind && myChips > 0) {
    const prev = prevActiveSeat(s, seat);
    if (prev !== null && s.seen[prev]) sideshowTarget = prev;
  }
  return {
    isBlind,
    rawCallAmt,
    callAmt,
    raiseAmt,
    canSee,
    canCall,
    canRaise,
    canShow,
    showBlocked,
    showAmt: callAmt,
    sideshowTarget,
  };
}

export function view(s: TPState, seat: Seat | null): TPView {
  return {
    settings: s.settings,
    names: s.names,
    chips: s.chips,
    contrib: s.contrib,
    pot: s.pot,
    stake: s.stake,
    hands: s.hands.map((h, i) => {
      if (h.length === 0) return 0;
      const canSee =
        seat === null ||
        s.publicRevealed[i] ||
        (i === seat && s.seen[seat]) ||
        (s.sideshowReveals[seat]?.[i] ?? false);
      return canSee ? h.slice() : h.length;
    }),
    seen: s.seen,
    packed: s.packed,
    busted: s.busted,
    publicRevealed: s.publicRevealed,
    dealer: s.dealer,
    turn: s.turn,
    phase: s.phase,
    pendingSideshow: s.pendingSideshow,
    looking: s.looking,
    acts: s.acts,
    hand: s.hand,
    handResult: s.handResult,
    last: s.last,
    moves: s.moves,
    stats: s.phase === 'over' ? s.stats : null,
  };
}

const isBoolArr = (x: unknown, n: number): x is boolean[] =>
  Array.isArray(x) && x.length === n && x.every((v) => typeof v === 'boolean');

function isValidSettings(x: unknown): x is TPSettings {
  if (!isObj(x)) return false;
  return (
    (x.startingChips === 1000 || x.startingChips === 5000) &&
    (x.boot === 5 || x.boot === 10 || x.boot === 50) &&
    (x.potLimit === 0 || x.potLimit === 128 || x.potLimit === 1024) &&
    typeof x.sideshow === 'boolean' &&
    (x.matchLength === 0 || x.matchLength === 20)
  );
}

function isValidLast(x: unknown, n: number): x is TPLastEvent {
  if (!isObj(x) || typeof x.type !== 'string') return false;
  switch (x.type) {
    case 'deal':
      return isInt(x.hand, 1, 1e6) && isInt(x.boot, 1, 1e6);
    case 'see':
    case 'pack':
      return isInt(x.seat, 0, n - 1);
    case 'bet':
      return (
        isInt(x.seat, 0, n - 1) &&
        isInt(x.amount, 0, 1e9) &&
        typeof x.blind === 'boolean' &&
        typeof x.raised === 'boolean' &&
        typeof x.allIn === 'boolean'
      );
    case 'sideshowReq':
      return isInt(x.seat, 0, n - 1) && isInt(x.target, 0, n - 1) && x.seat !== x.target && isInt(x.amount, 0, 1e9);
    case 'sideshowRes':
      return (
        isInt(x.seat, 0, n - 1) &&
        isInt(x.target, 0, n - 1) &&
        x.seat !== x.target &&
        typeof x.accepted === 'boolean' &&
        (x.loser === null || isInt(x.loser, 0, n - 1))
      );
    case 'show':
      return (
        isInt(x.seat, 0, n - 1) &&
        isInt(x.target, 0, n - 1) &&
        x.seat !== x.target &&
        isInt(x.amount, 0, 1e9) &&
        isIntArray(x.winners, null, 0, n - 1) &&
        x.winners.length >= 1 &&
        typeof x.handName === 'string' &&
        x.handName.length <= 80
      );
    case 'forcedShow':
      return (
        (x.reason === 'potLimit' || x.reason === 'allIn') &&
        isIntArray(x.winners, null, 0, n - 1) &&
        x.winners.length >= 1 &&
        typeof x.handName === 'string' &&
        x.handName.length <= 80
      );
    case 'foldWin':
      return isIntArray(x.winners, null, 0, n - 1) && x.winners.length >= 1 && isInt(x.pot, 0, 1e9);
    default:
      return false;
  }
}

const optName = (x: unknown): boolean => x === null || (typeof x === 'string' && x.length <= 80);
const seatList = (x: unknown, n: number): x is number[] => isIntArray(x, null, 0, n - 1) && x.length <= n;

function isValidResult(x: unknown, n: number): x is TPHandResult {
  if (!isObj(x)) return false;
  return (
    seatList(x.winners, n) &&
    x.winners.length >= 1 &&
    isInt(x.pot, 0, 1e9) &&
    isIntArray(x.payouts, n, 0, 1e9) &&
    (x.reason === 'fold' || x.reason === 'show' || x.reason === 'potLimit' || x.reason === 'allIn') &&
    optName(x.handName) &&
    Array.isArray(x.pots) &&
    x.pots.length >= 1 &&
    x.pots.length <= n &&
    x.pots.every((p) => isObj(p) && isInt(p.amount, 0, 1e9) && seatList(p.winners, n) && p.winners.length >= 1 && optName(p.handName)) &&
    Array.isArray(x.seatHands) &&
    x.seatHands.length === n &&
    x.seatHands.every(optName)
  );
}

function isValidStats(x: unknown, n: number): x is TPStats {
  if (!isObj(x) || !Array.isArray(x.history) || x.history.length > 1000) return false;
  if (!x.history.every((row) => isIntArray(row, n, 0, 1e9)) || !isIntArray(x.sideshowWins, n, 0, 1e6)) return false;
  const who = (o: unknown): o is Record<string, unknown> => isObj(o) && isInt(o.seat, 0, n - 1) && isInt(o.hand, 1, 1e6);
  const { biggestPot: big, blindWin: blind, bestHand: best } = x;
  if (big !== null && !(who(big) && isInt(big.amount, 0, 1e9) && optName(big.handName))) return false;
  if (blind !== null && !(who(blind) && isInt(blind.amount, 0, 1e9))) return false;
  if (best !== null) {
    if (!who(best) || typeof best.name !== 'string' || best.name.length > 80) return false;
    const cards = parseCards(best.cards, 3);
    if (!cards || cards.length !== 3 || cards.some(isJoker)) return false;
  }
  return true;
}

export function parseView(x: unknown): TPView | null {
  if (!isObj(x)) return null;
  const {
    settings,
    names,
    chips,
    contrib,
    pot,
    stake,
    hands,
    seen,
    packed,
    busted,
    publicRevealed,
    dealer,
    turn,
    phase,
    pendingSideshow,
    hand,
    handResult,
    last,
    moves,
  } = x;
  if (!isValidSettings(settings)) return null;
  if (!Array.isArray(names) || names.length < 2 || names.length > 6) return null;
  const n = names.length;
  if (!names.every((nm) => typeof nm === 'string' && nm.length <= 40)) return null;
  if (!isIntArray(chips, n, 0, 1e9) || !isIntArray(contrib, n, 0, 1e9)) return null;
  if (!isInt(pot, 0, 1e9) || !isInt(stake, 1, 1e9) || !isInt(hand, 1, 1e6) || !isInt(moves, 0, 1e9)) return null;
  if (!isInt(dealer, 0, n - 1) || !isInt(turn, 0, n - 1)) return null;
  if (phase !== 'play' && phase !== 'sideshow' && phase !== 'compare' && phase !== 'handOver' && phase !== 'over') return null;
  if (!isBoolArr(seen, n) || !isBoolArr(packed, n) || !isBoolArr(busted, n) || !isBoolArr(publicRevealed, n)) return null;
  if (!Array.isArray(hands) || hands.length !== n) return null;
  for (const h of hands) {
    if (isInt(h, 0, 3)) continue;
    const cards = parseCards(h, 3);
    if (!cards || cards.length !== 3 || cards.some(isJoker)) return null;
  }
  if (pendingSideshow !== null) {
    if (!isObj(pendingSideshow)) return null;
    if (!isInt(pendingSideshow.requester, 0, n - 1) || !isInt(pendingSideshow.target, 0, n - 1)) return null;
    if (pendingSideshow.requester === pendingSideshow.target) return null;
  }
  if (!seatList(x.looking, n)) return null;
  if (!Array.isArray(x.acts) || x.acts.length !== n || !x.acts.every(optName)) return null;
  if (handResult !== null && !isValidResult(handResult, n)) return null;
  if (x.stats !== null && !isValidStats(x.stats, n)) return null;
  if (last !== null && !isValidLast(last, n)) return null;
  return x as unknown as TPView;
}

export function formatEventStatus(v: TPView): string | undefined {
  const e = v.last;
  if (!e) return undefined;
  const nm = (s: Seat) => v.names[s] ?? `P${s + 1}`;
  switch (e.type) {
    case 'deal':
      return `Hand ${e.hand} · Boot ${formatChips(e.boot)}`;
    case 'see':
      return `${nm(e.seat)} looked at their cards`;
    case 'pack':
      return `${nm(e.seat)} packed`;
    case 'bet': {
      const kind = e.blind ? (e.raised ? 'Blind ×2' : 'Blind') : e.raised ? 'Raised' : 'Chaal';
      return `${nm(e.seat)}: ${kind} ${formatChips(e.amount)}${e.allIn ? ' (All-in)' : ''}`;
    }
    case 'sideshowReq':
      return `${nm(e.seat)} paid ${formatChips(e.amount)} and asks ${nm(e.target)} for a sideshow`;
    case 'sideshowRes':
      return e.accepted ? `Sideshow: ${nm(e.loser!)} packed` : `${nm(e.target)} declined the sideshow`;
    case 'show':
    case 'forcedShow': {
      const why = e.type === 'show' ? `${nm(e.seat)} asked for a Show` : e.reason === 'potLimit' ? 'Pot limit reached' : 'All in';
      const pots = v.handResult?.pots ?? [];
      const main = pots[0]?.winners ?? e.winners;
      return `${why}: ${main.map(nm).join(' & ')} won${pots.length > 1 ? ' the main pot' : ''} (${e.handName})`;
    }
    case 'foldWin':
      return `${e.winners.map(nm).join(' & ')} won ${formatChips(e.pot)}, everyone else packed`;
  }
}

export function summary(v: TPView): ViewSummary {
  const n = v.names.length;
  const scores = v.chips;
  const status = formatEventStatus(v);
  if (v.phase === 'over') {
    const best = Math.max(...v.chips);
    const winners = v.chips.map((c, i) => (c === best ? i : -1)).filter((i) => i >= 0);
    const winNames = winners.map((w) => v.names[w] ?? `P${w + 1}`).join(' & ');
    return {
      toAct: [],
      scores,
      status,
      lingerMs: v.handResult?.reason === 'fold' ? 2600 : handOverMs(v.handResult),
      outcome: {
        winners,
        text: `${winNames} ${winners.length > 1 ? 'tie' : 'wins'} with ${formatChips(best)} chips after ${v.hand} hand${v.hand === 1 ? '' : 's'}`,
      },
    };
  }
  if (v.phase === 'handOver') {
    return {
      toAct: Array.from({ length: n }, (_, i) => i),
      scores,
      status,
      outcome: null,
      quiet: true,
    };
  }
  if (v.phase === 'compare') return { toAct: v.looking, scores, status, outcome: null, quiet: true };
  return {
    toAct: [v.turn],
    scores,
    status,
    outcome: null,
    // Pass & play: a moment to see the bet land before the hand-off (after a sideshow result, Continue was already pressed).
    lingerMs: v.last?.type === 'sideshowRes' && v.last.accepted ? undefined : 800,
  };
}
