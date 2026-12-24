import { cardLabel, draw, isJoker, parseCards, RANKS, shuffledDeck, type Card } from '../../cards/deck';
import { makeRng, shuffle } from '../rng';
import type { GameEngine, PlayerInfo, Seat, ViewSummary } from '../types';
import { isInt, isObj, pick } from '../util';
import { botMove } from './bot';
import { bestGrouping, validateDeclaration } from './melds';

export type IRMode = 'pool101' | 'pool201' | 'deals2' | 'deals3';
export type TurnTimer = 0 | 30 | 45;

export interface IRSettings {
  mode: IRMode;
  turnTimer: TurnTimer;
}

export const DEFAULT_SETTINGS: IRSettings = {
  mode: 'pool101',
  turnTimer: 0,
};

export function parseSettings(x: unknown): IRSettings {
  const o = isObj(x) ? x : {};
  const mode = pick<IRMode>(o.mode, ['pool101', 'pool201', 'deals2', 'deals3'], DEFAULT_SETTINGS.mode);
  const turnTimer = o.turnTimer === 30 || o.turnTimer === 45 ? o.turnTimer : 0;
  return { mode, turnTimer };
}

export function modeConfig(mode: IRMode): {
  poolLimit: number | null;
  totalDeals: number | null;
  firstDrop: number;
  middleDrop: number;
  label: string;
} {
  switch (mode) {
    case 'pool101':
      return { poolLimit: 101, totalDeals: null, firstDrop: 20, middleDrop: 40, label: 'Pool 101' };
    case 'pool201':
      return { poolLimit: 201, totalDeals: null, firstDrop: 25, middleDrop: 50, label: 'Pool 201' };
    case 'deals2':
      return { poolLimit: null, totalDeals: 2, firstDrop: 20, middleDrop: 40, label: '2 Deals' };
    case 'deals3':
      return { poolLimit: null, totalDeals: 3, firstDrop: 20, middleDrop: 40, label: '3 Deals' };
  }
}

export const INVALID_DECLARE_PENALTY = 80;
export const DEAL_OVER_WAIT_MS = 6000;

export type DealSeatStatus = 'declared' | 'dropped' | 'invalid' | 'lost' | 'wonByDefault' | 'eliminated';

export interface DealSeatInfo {
  groups: Card[][];
  deadwood: Card[];
  points: number;
  status: DealSeatStatus;
}

export interface IREvent {
  seat: Seat;
  kind: 'drawDeck' | 'drawOpen' | 'discard' | 'declare' | 'invalidDeclare' | 'drop' | 'timeout' | 'timeoutDrop' | 'dealStart';
  /** Public card (discarded, picked from open pile, or finishing discard); never a hidden closed-deck card. */
  card?: Card;
  points?: number;
}

export interface IRState {
  names: string[];
  mode: IRMode;
  turnTimer: TurnTimer;
  hands: Card[][];
  deck: Card[];
  open: Card[];
  wildCard: Card;
  wildRank: string;
  scores: number[];
  dealPoints: number[];
  dropped: boolean[];
  invalidDeclared: boolean[];
  eliminated: boolean[];
  hasDrawn: boolean[];
  consecutiveTimeouts: number[];
  lastOpenPick: (Card | null)[];
  dealer: Seat;
  turn: Seat;
  drawn: boolean;
  phase: 'play' | 'dealOver' | 'over';
  deal: number;
  turnStartedAt: number;
  turnSeq: number;
  dealOverAt: number;
  moves: number;
  last: IREvent | null;
  dealGroups: (DealSeatInfo | null)[] | null;
  winnerSeats: Seat[] | null;
  rng: number;
}

export type IRAction =
  | { t: 'drawDeck' }
  | { t: 'drawOpen' }
  | { t: 'discard'; card: Card }
  | { t: 'declare'; discard: Card; groups: Card[][] }
  | { t: 'drop' }
  | { t: 'next' };

export interface IRView {
  names: string[];
  mode: IRMode;
  turnLimitSec: TurnTimer;
  hands: (Card[] | number)[];
  deck: number;
  open: Card | null;
  openCount: number;
  wildCard: Card;
  wildRank: string;
  scores: number[];
  dealPoints: number[];
  dropped: boolean[];
  eliminated: boolean[];
  hasDrawn: boolean[];
  turn: Seat;
  drawn: boolean;
  phase: 'play' | 'dealOver' | 'over';
  deal: number;
  totalDeals: number | null;
  turnSeq: number;
  moves: number;
  last: IREvent | null;
  dealGroups: (DealSeatInfo | null)[] | null;
  winnerSeats: Seat[] | null;
}

const isRank = (x: unknown): x is string => typeof x === 'string' && x.length === 1 && RANKS.includes(x);

function removeOne(hand: readonly Card[], card: Card): Card[] | null {
  const i = hand.indexOf(card);
  if (i < 0) return null;
  const out = hand.slice();
  out.splice(i, 1);
  return out;
}

function multisetMatches(a: readonly Card[], b: readonly Card[]): boolean {
  if (a.length !== b.length) return false;
  const rem = a.slice();
  for (const c of b) {
    const i = rem.indexOf(c);
    if (i < 0) return false;
    rem.splice(i, 1);
  }
  return true;
}

function nextSeatWhere(from: Seat, n: number, pred: (s: Seat) => boolean): Seat {
  for (let off = 1; off <= n; off++) {
    const s = (from + off) % n;
    if (pred(s)) return s;
  }
  return from;
}

function dealNewHand(
  names: string[],
  mode: IRMode,
  turnTimer: TurnTimer,
  scores: number[],
  eliminated: boolean[],
  dealer: Seat,
  deal: number,
  seed: number,
  now: number,
  moves: number,
  turnSeq: number,
): IRState {
  const n = names.length;
  const rng = makeRng(seed);
  const activeCount = eliminated.filter((e) => !e).length;
  const decks = activeCount <= 2 ? 1 : 2;
  let deck = shuffledDeck(rng, { decks, jokers: decks });

  const hands: Card[][] = [];
  for (let i = 0; i < n; i++) {
    if (eliminated[i]) {
      hands.push([]);
    } else {
      const [h, rest] = draw(deck, 13);
      hands.push(h);
      deck = rest;
    }
  }

  const [wildArr, deckAfterWild] = draw(deck, 1);
  const wildCard = wildArr[0]!;
  const wildRank = isJoker(wildCard) ? 'A' : wildCard[0]!;
  const [openArr, finalDeck] = draw(deckAfterWild, 1);
  const firstTurn = nextSeatWhere(dealer, n, (s) => !eliminated[s]);

  return {
    names,
    mode,
    turnTimer,
    hands,
    deck: finalDeck,
    open: openArr,
    wildCard,
    wildRank,
    scores,
    dealPoints: Array(n).fill(0),
    dropped: Array(n).fill(false),
    invalidDeclared: Array(n).fill(false),
    eliminated,
    hasDrawn: Array(n).fill(false),
    consecutiveTimeouts: Array(n).fill(0),
    lastOpenPick: Array(n).fill(null),
    dealer,
    turn: firstTurn,
    drawn: false,
    phase: 'play',
    deal,
    turnStartedAt: now,
    turnSeq,
    dealOverAt: 0,
    moves,
    last: { seat: firstTurn, kind: 'dealStart' },
    dealGroups: null,
    winnerSeats: null,
    rng: rng.state(),
  };
}

export function init(players: PlayerInfo[], settings: IRSettings, seed: number, now: number): IRState {
  const rng = makeRng(seed);
  const n = players.length;
  const dealer = rng.int(n);
  return dealNewHand(
    players.map((p) => p.name),
    settings.mode,
    settings.turnTimer,
    Array(n).fill(0),
    Array(n).fill(false),
    dealer,
    1,
    rng.state(),
    now,
    0,
    1,
  );
}

function buildDealGroups(
  s: IRState,
  declarer: Seat | null,
  declarerGroups: Card[][] | null,
  winnerByDefault: Seat | null,
): (DealSeatInfo | null)[] {
  const n = s.hands.length;
  const out: (DealSeatInfo | null)[] = [];
  for (let i = 0; i < n; i++) {
    if (s.eliminated[i]) {
      out.push({ groups: [], deadwood: [], points: s.dealPoints[i]!, status: 'eliminated' });
      continue;
    }
    if (declarer === i && declarerGroups) {
      out.push({ groups: declarerGroups.map((g) => g.slice()), deadwood: [], points: 0, status: 'declared' });
      continue;
    }
    const g = bestGrouping(s.hands[i]!, s.wildRank);
    if (s.invalidDeclared[i]) {
      out.push({ groups: g.groups, deadwood: g.deadwood, points: s.dealPoints[i]!, status: 'invalid' });
    } else if (s.dropped[i]) {
      out.push({ groups: g.groups, deadwood: g.deadwood, points: s.dealPoints[i]!, status: 'dropped' });
    } else if (winnerByDefault === i) {
      out.push({ groups: g.groups, deadwood: g.deadwood, points: 0, status: 'wonByDefault' });
    } else {
      out.push({ groups: g.groups, deadwood: g.deadwood, points: g.points, status: 'lost' });
    }
  }
  return out;
}

function concludeDeal(
  s: IRState,
  dealPoints: number[],
  scores: number[],
  dealGroups: (DealSeatInfo | null)[],
  dealWinners: Seat[],
  last: IREvent,
  now: number,
): IRState {
  const cfg = modeConfig(s.mode);
  const eliminated = s.eliminated.slice();

  if (cfg.poolLimit !== null) {
    for (let i = 0; i < eliminated.length; i++) {
      if (!eliminated[i] && scores[i]! >= cfg.poolLimit) {
        eliminated[i] = true;
      }
    }
    const alive = eliminated.map((e, i) => (e ? -1 : i)).filter((i) => i >= 0);
    if (alive.length <= 1) {
      const winners =
        alive.length === 1
          ? alive
          : (() => {
              const min = Math.min(...scores);
              return scores.map((sc, i) => (sc === min ? i : -1)).filter((i) => i >= 0);
            })();
      return {
        ...s,
        dealPoints,
        scores,
        eliminated,
        drawn: false,
        phase: 'over',
        dealGroups,
        winnerSeats: winners,
        last,
        moves: s.moves + 1,
        turnSeq: s.turnSeq + 1,
      };
    }
  } else if (cfg.totalDeals !== null && s.deal >= cfg.totalDeals) {
    const min = Math.min(...scores);
    const winners = scores.map((sc, i) => (sc === min ? i : -1)).filter((i) => i >= 0);
    return {
      ...s,
      dealPoints,
      scores,
      eliminated,
      drawn: false,
      phase: 'over',
      dealGroups,
      winnerSeats: winners,
      last,
      moves: s.moves + 1,
      turnSeq: s.turnSeq + 1,
    };
  }

  return {
    ...s,
    dealPoints,
    scores,
    eliminated,
    drawn: false,
    phase: 'dealOver',
    dealOverAt: now,
    dealGroups,
    winnerSeats: dealWinners,
    last,
    moves: s.moves + 1,
    turnSeq: s.turnSeq + 1,
  };
}

function drawFromClosedDeck(deck: Card[], open: Card[], rngSeed: number): { card: Card; deck: Card[]; open: Card[]; rng: number } | null {
  let d = deck;
  let o = open;
  let rngState = rngSeed;
  if (d.length === 0) {
    if (o.length <= 1) return null;
    const rng = makeRng(rngSeed);
    const top = o[o.length - 1]!;
    d = shuffle(o.slice(0, -1), rng);
    o = [top];
    rngState = rng.state();
  }
  const [picked, rest] = draw(d, 1);
  if (picked.length === 0) return null;
  return { card: picked[0]!, deck: rest, open: o, rng: rngState };
}

function activeInDealSeats(s: { dropped: boolean[]; eliminated: boolean[] }): Seat[] {
  const res: Seat[] = [];
  for (let i = 0; i < s.dropped.length; i++) {
    if (!s.dropped[i] && !s.eliminated[i]) res.push(i);
  }
  return res;
}

function applyDropOrInvalid(
  s: IRState,
  seat: Seat,
  penalty: number,
  isInvalid: boolean,
  isTimeout: boolean,
  now: number,
): IRState {
  const n = s.hands.length;
  const hands = s.hands.map((h) => h.slice());
  const open = s.open.slice();
  if (s.drawn && hands[seat]!.length > 13) {
    const extra = hands[seat]!.pop()!;
    open.push(extra);
  }
  const dropped = s.dropped.slice();
  dropped[seat] = true;
  const invalidDeclared = s.invalidDeclared.slice();
  if (isInvalid) invalidDeclared[seat] = true;

  const dealPoints = s.dealPoints.slice();
  dealPoints[seat] = penalty;
  const scores = s.scores.slice();
  scores[seat] = scores[seat]! + penalty;

  const timeouts = s.consecutiveTimeouts.slice();
  if (!isTimeout) timeouts[seat] = 0;

  const last: IREvent = {
    seat,
    kind: isInvalid ? 'invalidDeclare' : isTimeout ? 'timeoutDrop' : 'drop',
    points: penalty,
  };

  const nextState: IRState = {
    ...s,
    hands,
    open,
    dropped,
    invalidDeclared,
    dealPoints,
    scores,
    consecutiveTimeouts: timeouts,
    drawn: false,
  };

  const remaining = activeInDealSeats(nextState);
  if (remaining.length <= 1) {
    const winner = remaining[0] ?? null;
    const dealGroups = buildDealGroups(nextState, null, null, winner);
    return concludeDeal(nextState, dealPoints, scores, dealGroups, winner !== null ? [winner] : [], last, now);
  }

  const nextTurn = nextSeatWhere(seat, n, (i) => !dropped[i] && !s.eliminated[i]);
  return {
    ...nextState,
    turn: nextTurn,
    turnStartedAt: now,
    turnSeq: s.turnSeq + 1,
    moves: s.moves + 1,
    last,
  };
}

export function apply(s: IRState, seat: Seat, a: IRAction, now: number): IRState | null {
  const n = s.hands.length;
  if (seat < 0 || seat >= n) return null;

  if (a.t === 'next') {
    if (s.phase !== 'dealOver') return null;
    const nextDealer = nextSeatWhere(s.dealer, n, (i) => !s.eliminated[i]);
    return dealNewHand(
      s.names,
      s.mode,
      s.turnTimer,
      s.scores.slice(),
      s.eliminated.slice(),
      nextDealer,
      s.deal + 1,
      s.rng,
      now,
      s.moves + 1,
      s.turnSeq + 1,
    );
  }

  if (s.phase !== 'play' || seat !== s.turn || s.dropped[seat] || s.eliminated[seat]) return null;
  const cfg = modeConfig(s.mode);

  switch (a.t) {
    case 'drawDeck': {
      if (s.drawn) return null;
      const res = drawFromClosedDeck(s.deck, s.open, s.rng);
      if (!res) return null;
      const hands = s.hands.map((h) => h.slice());
      hands[seat]!.push(res.card);
      const hasDrawn = s.hasDrawn.slice();
      hasDrawn[seat] = true;
      const timeouts = s.consecutiveTimeouts.slice();
      timeouts[seat] = 0;
      return {
        ...s,
        hands,
        deck: res.deck,
        open: res.open,
        rng: res.rng,
        drawn: true,
        hasDrawn,
        consecutiveTimeouts: timeouts,
        moves: s.moves + 1,
        last: { seat, kind: 'drawDeck' },
      };
    }

    case 'drawOpen': {
      if (s.drawn || s.open.length === 0) return null;
      const open = s.open.slice();
      const top = open.pop()!;
      const hands = s.hands.map((h) => h.slice());
      hands[seat]!.push(top);
      const hasDrawn = s.hasDrawn.slice();
      hasDrawn[seat] = true;
      const timeouts = s.consecutiveTimeouts.slice();
      timeouts[seat] = 0;
      const lastOpenPick = s.lastOpenPick.slice();
      lastOpenPick[seat] = top;
      return {
        ...s,
        hands,
        open,
        drawn: true,
        hasDrawn,
        consecutiveTimeouts: timeouts,
        lastOpenPick,
        moves: s.moves + 1,
        last: { seat, kind: 'drawOpen', card: top },
      };
    }

    case 'discard': {
      if (!s.drawn) return null;
      const nextHand = removeOne(s.hands[seat]!, a.card);
      if (!nextHand) return null;
      const hands = s.hands.map((h) => h.slice());
      hands[seat] = nextHand;
      const open = [...s.open, a.card];
      const timeouts = s.consecutiveTimeouts.slice();
      timeouts[seat] = 0;
      const nextTurn = nextSeatWhere(seat, n, (i) => !s.dropped[i] && !s.eliminated[i]);
      return {
        ...s,
        hands,
        open,
        drawn: false,
        consecutiveTimeouts: timeouts,
        turn: nextTurn,
        turnStartedAt: now,
        turnSeq: s.turnSeq + 1,
        moves: s.moves + 1,
        last: { seat, kind: 'discard', card: a.card },
      };
    }

    case 'drop': {
      const firstDrop = !s.hasDrawn[seat] && !s.drawn;
      const penalty = firstDrop ? cfg.firstDrop : cfg.middleDrop;
      return applyDropOrInvalid(s, seat, penalty, false, false, now);
    }

    case 'declare': {
      if (!s.drawn) return null;
      const rem = removeOne(s.hands[seat]!, a.discard);
      if (!rem) return null;
      const flat = a.groups.flat();
      if (!multisetMatches(rem, flat)) return null;

      const hands = s.hands.map((h) => h.slice());
      hands[seat] = rem;
      const open = [...s.open, a.discard];
      const timeouts = s.consecutiveTimeouts.slice();
      timeouts[seat] = 0;

      const sAfterDiscard: IRState = { ...s, hands, open, consecutiveTimeouts: timeouts, drawn: false };

      if (!validateDeclaration(a.groups, s.wildRank)) {
        return applyDropOrInvalid(sAfterDiscard, seat, INVALID_DECLARE_PENALTY, true, false, now);
      }

      // Valid declaration!
      const dealPoints = s.dealPoints.slice();
      const scores = s.scores.slice();
      dealPoints[seat] = 0;
      for (let i = 0; i < n; i++) {
        if (i === seat || s.dropped[i] || s.eliminated[i]) continue;
        const g = bestGrouping(hands[i]!, s.wildRank);
        dealPoints[i] = g.points;
        scores[i] = scores[i]! + g.points;
      }
      const nextWithPoints: IRState = { ...sAfterDiscard, dealPoints, scores };
      const dealGroups = buildDealGroups(nextWithPoints, seat, a.groups, null);
      return concludeDeal(
        nextWithPoints,
        dealPoints,
        scores,
        dealGroups,
        [seat],
        { seat, kind: 'declare', card: a.discard, points: 0 },
        now,
      );
    }
  }
}

export function tick(s: IRState, now: number): IRState | null {
  if (s.phase === 'dealOver') {
    if (now - s.dealOverAt < DEAL_OVER_WAIT_MS) return null;
    const n = s.hands.length;
    const nextDealer = nextSeatWhere(s.dealer, n, (i) => !s.eliminated[i]);
    return dealNewHand(
      s.names,
      s.mode,
      s.turnTimer,
      s.scores.slice(),
      s.eliminated.slice(),
      nextDealer,
      s.deal + 1,
      s.rng,
      now,
      s.moves + 1,
      s.turnSeq + 1,
    );
  }

  if (s.phase !== 'play' || s.turnTimer === 0) return null;
  if (now - s.turnStartedAt < s.turnTimer * 1000) return null;

  const seat = s.turn;
  const timeouts = s.consecutiveTimeouts.slice();
  timeouts[seat] = timeouts[seat]! + 1;

  if (timeouts[seat]! >= 3) {
    const cfg = modeConfig(s.mode);
    const firstDrop = !s.hasDrawn[seat] && !s.drawn;
    const penalty = firstDrop ? cfg.firstDrop : cfg.middleDrop;
    return applyDropOrInvalid({ ...s, consecutiveTimeouts: timeouts }, seat, penalty, false, true, now);
  }

  const n = s.hands.length;
  const hands = s.hands.map((h) => h.slice());
  let deck = s.deck;
  let open = s.open.slice();
  let rng = s.rng;
  let discarded: Card;

  if (!s.drawn) {
    const res = drawFromClosedDeck(deck, open, rng);
    if (res) {
      deck = res.deck;
      open = res.open;
      rng = res.rng;
      discarded = res.card;
      open.push(discarded);
    } else if (open.length > 0) {
      discarded = open[open.length - 1]!;
    } else {
      return null;
    }
  } else {
    discarded = hands[seat]!.pop()!;
    open.push(discarded);
  }

  const hasDrawn = s.hasDrawn.slice();
  hasDrawn[seat] = true;
  const nextTurn = nextSeatWhere(seat, n, (i) => !s.dropped[i] && !s.eliminated[i]);
  return {
    ...s,
    hands,
    deck,
    open,
    rng,
    drawn: false,
    hasDrawn,
    consecutiveTimeouts: timeouts,
    turn: nextTurn,
    turnStartedAt: now,
    turnSeq: s.turnSeq + 1,
    moves: s.moves + 1,
    last: { seat, kind: 'timeout', card: discarded },
  };
}

export function view(s: IRState, seat: Seat | null): IRView {
  const revealAll = seat === null || s.phase !== 'play';
  const cfg = modeConfig(s.mode);
  return {
    names: s.names,
    mode: s.mode,
    turnLimitSec: s.turnTimer,
    hands: s.hands.map((h, i) => (revealAll || i === seat ? h.slice() : h.length)),
    deck: s.deck.length,
    open: s.open.length > 0 ? s.open[s.open.length - 1]! : null,
    openCount: s.open.length,
    wildCard: s.wildCard,
    wildRank: s.wildRank,
    scores: s.scores.slice(),
    dealPoints: s.dealPoints.slice(),
    dropped: s.dropped.slice(),
    eliminated: s.eliminated.slice(),
    hasDrawn: s.hasDrawn.slice(),
    turn: s.turn,
    drawn: s.drawn,
    phase: s.phase,
    deal: s.deal,
    totalDeals: cfg.totalDeals,
    turnSeq: s.turnSeq,
    moves: s.moves,
    last: s.last,
    dealGroups: s.phase === 'play' ? null : s.dealGroups,
    winnerSeats: s.phase === 'play' ? null : s.winnerSeats,
  };
}

const VALID_STATUSES: readonly DealSeatStatus[] = ['declared', 'dropped', 'invalid', 'lost', 'wonByDefault', 'eliminated'];
const VALID_EVENT_KINDS: readonly IREvent['kind'][] = [
  'drawDeck',
  'drawOpen',
  'discard',
  'declare',
  'invalidDeclare',
  'drop',
  'timeout',
  'timeoutDrop',
  'dealStart',
];

function parseDealSeatInfo(x: unknown): DealSeatInfo | null {
  if (!isObj(x)) return null;
  if (!Array.isArray(x.groups) || x.groups.length > 14) return null;
  for (const g of x.groups) {
    if (parseCards(g, 14) === null) return null;
  }
  if (parseCards(x.deadwood, 14) === null) return null;
  if (!isInt(x.points, 0, 80)) return null;
  if (typeof x.status !== 'string' || !VALID_STATUSES.includes(x.status as DealSeatStatus)) return null;
  return x as unknown as DealSeatInfo;
}

export function parseView(x: unknown): IRView | null {
  if (!isObj(x)) return null;
  const {
    names,
    mode,
    turnLimitSec,
    hands,
    deck,
    open,
    openCount,
    wildCard,
    wildRank,
    scores,
    dealPoints,
    dropped,
    eliminated,
    hasDrawn,
    turn,
    drawn,
    phase,
    deal,
    totalDeals,
    turnSeq,
    moves,
    last,
    dealGroups,
    winnerSeats,
  } = x;

  if (!Array.isArray(names) || names.length < 2 || names.length > 6) return null;
  const n = names.length;
  if (!names.every((s) => typeof s === 'string' && s.length <= 40)) return null;
  if (mode !== 'pool101' && mode !== 'pool201' && mode !== 'deals2' && mode !== 'deals3') return null;
  if (turnLimitSec !== 0 && turnLimitSec !== 30 && turnLimitSec !== 45) return null;

  if (!Array.isArray(hands) || hands.length !== n) return null;
  if (!hands.every((h) => isInt(h, 0, 14) || parseCards(h, 14) !== null)) return null;

  if (!isInt(deck, 0, 106) || !isInt(openCount, 0, 106)) return null;
  if (open !== null && parseCards([open], 1) === null) return null;
  if (parseCards([wildCard], 1) === null || !isRank(wildRank)) return null;

  if (!Array.isArray(scores) || scores.length !== n || !scores.every((v) => isInt(v, 0, 1e5))) return null;
  if (!Array.isArray(dealPoints) || dealPoints.length !== n || !dealPoints.every((v) => isInt(v, 0, 80))) return null;
  if (!Array.isArray(dropped) || dropped.length !== n || !dropped.every((v) => typeof v === 'boolean')) return null;
  if (!Array.isArray(eliminated) || eliminated.length !== n || !eliminated.every((v) => typeof v === 'boolean')) return null;
  if (!Array.isArray(hasDrawn) || hasDrawn.length !== n || !hasDrawn.every((v) => typeof v === 'boolean')) return null;

  if (!isInt(turn, 0, n - 1) || typeof drawn !== 'boolean') return null;
  if (phase !== 'play' && phase !== 'dealOver' && phase !== 'over') return null;
  if (!isInt(deal, 1, 1000)) return null;
  if (totalDeals !== null && totalDeals !== 2 && totalDeals !== 3) return null;
  if (!isInt(turnSeq, 0, 1e7) || !isInt(moves, 0, 1e7)) return null;

  if (last !== null) {
    if (!isObj(last)) return null;
    if (!isInt(last.seat, 0, n - 1)) return null;
    if (typeof last.kind !== 'string' || !VALID_EVENT_KINDS.includes(last.kind as IREvent['kind'])) return null;
    if (last.card !== undefined && parseCards([last.card], 1) === null) return null;
    if (last.points !== undefined && !isInt(last.points, 0, 80)) return null;
  }

  if (dealGroups !== null) {
    if (!Array.isArray(dealGroups) || dealGroups.length !== n) return null;
    if (!dealGroups.every((g) => g === null || parseDealSeatInfo(g) !== null)) return null;
  }

  if (winnerSeats !== null) {
    if (!Array.isArray(winnerSeats) || winnerSeats.length > n || !winnerSeats.every((s) => isInt(s, 0, n - 1))) return null;
  }

  return x as unknown as IRView;
}

export function summary(v: IRView): ViewSummary {
  const scores = v.scores.map((sc, i) => (v.eliminated[i] ? `${sc} (out)` : sc));
  const who = v.last ? (v.names[v.last.seat] ?? '?') : '';
  let status: string | undefined;

  if (v.last) {
    switch (v.last.kind) {
      case 'dealStart':
        status = `Deal ${v.deal}${v.totalDeals ? `/${v.totalDeals}` : ''} · Wild: ${cardLabel(v.wildRank + 'S').slice(0, -1)}`;
        break;
      case 'drawDeck':
        status = `${who} drew from deck`;
        break;
      case 'drawOpen':
        status = `${who} took ${v.last.card ? cardLabel(v.last.card) : 'card'} from open pile`;
        break;
      case 'discard':
        status = `${who} discarded ${v.last.card ? cardLabel(v.last.card) : ''}`;
        break;
      case 'declare':
        status = `${who} declared!`;
        break;
      case 'invalidDeclare':
        status = `${who} made an invalid declaration (+80 pts)`;
        break;
      case 'drop':
        status = `${who} dropped (+${v.last.points ?? 0} pts)`;
        break;
      case 'timeout':
        status = `${who} timed out (auto-discard ${v.last.card ? cardLabel(v.last.card) : ''})`;
        break;
      case 'timeoutDrop':
        status = `${who} dropped after 3 timeouts (+${v.last.points ?? 0} pts)`;
        break;
    }
  }

  if (v.phase === 'over') {
    const winners = v.winnerSeats ?? [];
    const wNames = winners.map((w) => v.names[w] ?? '?').join(' & ');
    const text =
      winners.length > 0
        ? `${wNames} ${winners.length > 1 ? 'tie' : 'wins'} (${winners.map((w) => `${v.scores[w]} pts`).join(' / ')})`
        : 'Match complete';
    return { toAct: [], scores, status, outcome: { winners, text } };
  }

  if (v.phase === 'dealOver') {
    const toAct = v.eliminated.map((e, i) => (e ? -1 : i)).filter((i) => i >= 0);
    return { toAct, scores, status: status ?? `Deal ${v.deal} complete`, outcome: null, quiet: true };
  }

  return { toAct: [v.turn], scores, status, outcome: null };
}

export function parseAction(x: unknown): IRAction | null {
  if (!isObj(x) || typeof x.t !== 'string') return null;
  switch (x.t) {
    case 'drawDeck':
    case 'drawOpen':
    case 'drop':
    case 'next':
      return { t: x.t };
    case 'discard': {
      const cards = parseCards([x.card], 1);
      return cards ? { t: 'discard', card: cards[0]! } : null;
    }
    case 'declare': {
      const disc = parseCards([x.discard], 1);
      if (!disc || !Array.isArray(x.groups) || x.groups.length === 0 || x.groups.length > 13) return null;
      const groups: Card[][] = [];
      let total = 0;
      for (const g of x.groups) {
        const parsed = parseCards(g, 13);
        if (!parsed || parsed.length === 0) return null;
        groups.push(parsed);
        total += parsed.length;
      }
      if (total !== 13) return null;
      return { t: 'declare', discard: disc[0]!, groups };
    }
    default:
      return null;
  }
}

export const engine: GameEngine<IRState, IRAction, IRView, IRSettings> = {
  init,
  parseAction,
  apply,
  tick,
  view,
  parseView,
  summary,
  bot: (s, seat, level, rng) => botMove(view(s, seat), s.open, s.lastOpenPick, seat, level, rng),
  botDelayMs: 700,
};
