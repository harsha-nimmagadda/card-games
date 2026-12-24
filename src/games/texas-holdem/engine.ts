import { draw, parseCards, shuffledDeck, type Card } from '../../cards/deck';
import { makeRng } from '../rng';
import type { GameEngine, PlayerInfo, Seat, ViewSummary } from '../types';
import { bool, isInt, isIntArray, isObj, pick } from '../util';
import { botMove } from './bot';
import { evaluateHand } from './handEval';

export type StartingStack = 500 | 1000 | 5000;
export type BigBlind = 10 | 20 | 50;
export type MatchLength = 'elimination' | '30hands';
export type TurnTimer = 0 | 30;

export interface THSettings {
  startingStack: StartingStack;
  bigBlind: BigBlind;
  doubleBlinds: boolean;
  matchLength: MatchLength;
  turnTimer: TurnTimer;
}

export const DEFAULT_SETTINGS: THSettings = {
  startingStack: 1000,
  bigBlind: 20,
  doubleBlinds: true,
  matchLength: 'elimination',
  turnTimer: 0,
};

export function parseSettings(x: unknown): THSettings {
  const o = isObj(x) ? x : {};
  const startingStack: StartingStack = o.startingStack === 500 || o.startingStack === 1000 || o.startingStack === 5000 ? o.startingStack : 1000;
  const bigBlind: BigBlind = o.bigBlind === 10 || o.bigBlind === 20 || o.bigBlind === 50 ? o.bigBlind : 20;
  const doubleBlinds = bool(o.doubleBlinds, true);
  const matchLength: MatchLength = pick(o.matchLength, ['elimination', '30hands'], 'elimination');
  const turnTimer: TurnTimer = o.turnTimer === 30 ? 30 : 0;
  return { startingStack, bigBlind, doubleBlinds, matchLength, turnTimer };
}

export type Street = 'preflop' | 'flop' | 'turn' | 'river';
export type Phase = 'play' | 'handOver' | 'over';

export interface Pot {
  amount: number;
  eligible: Seat[];
}

export interface PotWin {
  amount: number;
  winners: Seat[];
  handName: string;
  winningCards: Card[];
}

export interface HandResult {
  showdown: boolean;
  pots: PotWin[];
  seatHands: (string | null)[];
  winningCards: Card[];
  winners: Seat[];
}

/** Shown on the results screen. Only pots that were won and hands that were shown, so nothing hidden leaks. */
export interface MatchStats {
  /** Stacks at the start and after every finished hand. */
  history: number[][];
  biggestPot: { amount: number; seat: Seat; hand: number; handName: string } | null;
  bestHand: { seat: Seat; name: string; cards: Card[]; hand: number; score: number } | null;
}

export interface THState {
  stats: MatchStats;
  /** Everyone left is all-in: hands are face up and the rest of the board is dealt street by street. */
  runout: boolean;
  runoutAt: number;
  names: string[];
  settings: THSettings;
  allBots: boolean;
  phase: Phase;
  street: Street;
  handNum: number;
  sb: number;
  bb: number;
  dealer: Seat;
  sbSeat: Seat;
  bbSeat: Seat;
  turn: Seat;
  stacks: number[];
  busted: boolean[];
  holeCards: Card[][];
  deck: Card[];
  community: Card[];
  bets: number[];
  totalBets: number[];
  folded: boolean[];
  allIn: boolean[];
  acted: boolean[];
  highBet: number;
  lastRaiseSize: number;
  lastAction: (string | null)[];
  handResult: HandResult | null;
  status: string;
  moves: number;
  turnSeq: number;
  turnStartedAt: number;
  handOverAt: number;
  rng: number;
}

export type THAction =
  | { t: 'fold' }
  | { t: 'check' }
  | { t: 'call' }
  | { t: 'raise'; to: number }
  | { t: 'allin' }
  | { t: 'next' };

export interface THView {
  /** Null until the match is over. */
  stats: MatchStats | null;
  runout: boolean;
  names: string[];
  phase: Phase;
  street: Street;
  handNum: number;
  sb: number;
  bb: number;
  dealer: Seat;
  sbSeat: Seat;
  bbSeat: Seat;
  turn: Seat;
  stacks: number[];
  busted: boolean[];
  holeCards: (Card[] | number)[];
  community: Card[];
  bets: number[];
  totalBets: number[];
  pots: Pot[];
  folded: boolean[];
  allIn: boolean[];
  lastAction: (string | null)[];
  toCall: number;
  canRaise: boolean;
  minRaiseTo: number;
  maxRaiseTo: number;
  handResult: HandResult | null;
  status: string;
  moves: number;
  turnSeq: number;
  turnLimit: number;
}

const HAND_OVER_MS = 5000;
/** Showdowns stay up long enough to read every pot (the table shows them one after the other). */
const SHOWDOWN_MS = 4500;
const PER_POT_MS = 2100;
/** Pause before the flop, turn, river and result once everyone is all-in. */
const RUNOUT_MS: Record<Street, number> = { preflop: 1600, flop: 1700, turn: 2200, river: 1300 };
const MAX_HISTORY = 160;
const handOverMs = (s: THState): number => (s.handResult?.showdown ? SHOWDOWN_MS + PER_POT_MS * s.handResult.pots.length : HAND_OVER_MS);
const MAX_HANDS = 30;

function activeSeats(busted: readonly boolean[]): Seat[] {
  const out: Seat[] = [];
  for (let i = 0; i < busted.length; i++) if (!busted[i]) out.push(i);
  return out;
}

function nextWhere(n: number, from: Seat, pred: (s: Seat) => boolean): Seat {
  for (let step = 1; step <= n; step++) {
    const s = (from + step) % n;
    if (pred(s)) return s;
  }
  return -1;
}

/**
 * Slice `totalBets` into contested pots and uncalled refunds.
 * Any slice with only 1 contributor is an uncalled bet and refunded directly.
 */
export function computePots(totalBets: readonly number[], folded: readonly boolean[]): { pots: Pot[]; refund: number[] } {
  const n = totalBets.length;
  const refund = new Array<number>(n).fill(0);
  const levels = Array.from(new Set(totalBets.filter((b) => b > 0))).sort((a, b) => a - b);
  const pots: Pot[] = [];

  let prev = 0;
  for (const lvl of levels) {
    const contributors: Seat[] = [];
    let amount = 0;
    for (let i = 0; i < n; i++) {
      const contrib = Math.min(totalBets[i]!, lvl) - Math.min(totalBets[i]!, prev);
      if (contrib > 0) {
        contributors.push(i);
        amount += contrib;
      }
    }
    prev = lvl;
    if (amount <= 0) continue;

    if (contributors.length === 1) {
      refund[contributors[0]!]! += amount;
      continue;
    }

    const eligible = contributors.filter((i) => !folded[i]);
    if (eligible.length === 0) {
      // Edge case: folded players put in more than remaining non-folded players; attach dead money to previous pot.
      if (pots.length > 0) pots[pots.length - 1]!.amount += amount;
      continue;
    }

    const top = pots[pots.length - 1];
    if (top && top.eligible.length === eligible.length && top.eligible.every((s, idx) => s === eligible[idx])) {
      top.amount += amount;
    } else {
      pots.push({ amount, eligible });
    }
  }

  return { pots, refund };
}

/** Current street betting bounds for `seat`. */
export function bettingBounds(s: Pick<THState, 'stacks' | 'bets' | 'acted' | 'highBet' | 'lastRaiseSize' | 'bb' | 'folded' | 'allIn' | 'busted'>, seat: Seat): {
  toCall: number;
  canRaise: boolean;
  minRaiseTo: number;
  maxRaiseTo: number;
} {
  if (seat < 0 || seat >= s.stacks.length || s.busted[seat] || s.folded[seat] || s.allIn[seat]) {
    return { toCall: 0, canRaise: false, minRaiseTo: 0, maxRaiseTo: 0 };
  }
  const stack = s.stacks[seat]!;
  const bet = s.bets[seat]!;
  const needed = Math.max(0, s.highBet - bet);
  const toCall = Math.min(stack, needed);
  const maxRaiseTo = bet + stack;
  // Raising against players who are all all-in would only be refunded.
  const rival = s.stacks.some((_, i) => i !== seat && !s.busted[i] && !s.folded[i] && !s.allIn[i]);
  const canRaise = rival && !s.acted[seat] && stack > needed;
  const fullTarget = s.highBet === 0 ? s.bb : s.highBet + Math.max(s.bb, s.lastRaiseSize);
  const minRaiseTo = canRaise ? Math.min(maxRaiseTo, fullTarget) : maxRaiseTo;
  return { toCall, canRaise, minRaiseTo, maxRaiseTo };
}

function blindsForHand(st: THSettings, handNum: number, totalChips: number): { sb: number; bb: number } {
  const mult = st.doubleBlinds ? Math.pow(2, Math.min(10, Math.floor((handNum - 1) / 10))) : 1;
  const bb = Math.min(totalChips, st.bigBlind * mult);
  const sb = Math.max(1, Math.floor(bb / 2));
  return { sb, bb };
}

function dealHand(
  base: {
    names: string[];
    settings: THSettings;
    allBots: boolean;
    stacks: number[];
    handNum: number;
    dealer: Seat;
    moves: number;
    turnSeq: number;
    rng: number;
    stats: MatchStats;
  },
  now: number,
): THState {
  const n = base.names.length;
  const rng = makeRng(base.rng);
  const busted = base.stacks.map((st) => st <= 0);
  const active = activeSeats(busted);
  const totalChips = base.stacks.reduce((a, b) => a + b, 0);
  const { sb, bb } = blindsForHand(base.settings, base.handNum, totalChips);

  // Rotate dealer clockwise to an active seat (if current dealer busted or first hand).
  const dealer = busted[base.dealer] ? nextWhere(n, base.dealer, (s) => !busted[s]) : base.dealer;
  const isHeadsUp = active.length === 2;
  const sbSeat = isHeadsUp ? dealer : nextWhere(n, dealer, (s) => !busted[s]);
  const bbSeat = nextWhere(n, sbSeat, (s) => !busted[s]);

  let deck = shuffledDeck(rng);
  const holeCards: Card[][] = Array.from({ length: n }, () => []);
  // Deal 2 cards starting left of dealer.
  for (let round = 0; round < 2; round++) {
    let cur = dealer;
    for (let k = 0; k < active.length; k++) {
      cur = nextWhere(n, cur, (s) => !busted[s]);
      const [drawn, rest] = draw(deck, 1);
      holeCards[cur]!.push(drawn[0]!);
      deck = rest;
    }
  }

  const stacks = base.stacks.slice();
  const bets = new Array<number>(n).fill(0);
  const totalBets = new Array<number>(n).fill(0);
  const folded = busted.slice();
  const allIn = new Array<boolean>(n).fill(false);
  const acted = new Array<boolean>(n).fill(false);
  const lastAction: (string | null)[] = busted.map((b) => (b ? 'Out' : null));

  const postBlind = (seat: Seat, amount: number, tag: string) => {
    const paid = Math.min(stacks[seat]!, amount);
    stacks[seat]! -= paid;
    bets[seat] = paid;
    totalBets[seat] = paid;
    if (stacks[seat] === 0) allIn[seat] = true;
    lastAction[seat] = `${tag} ${paid}`;
  };

  postBlind(sbSeat, sb, 'SB');
  postBlind(bbSeat, bb, 'BB');

  // A big blind who cannot cover it does not make the hand cheaper: the price to call is still the full big blind.
  const highBet = bb;
  const lastRaiseSize = bb;

  // Preflop first to act: in heads-up, SB (dealer); otherwise UTG (left of BB).
  const preflopStart = isHeadsUp ? sbSeat : nextWhere(n, bbSeat, (s) => !busted[s]);
  const turn = findNextToAct(n, preflopStart, true, folded, allIn, acted, bets, highBet);

  const s: THState = {
    names: base.names,
    settings: base.settings,
    allBots: base.allBots,
    stats: base.stats,
    runout: false,
    runoutAt: 0,
    phase: 'play',
    street: 'preflop',
    handNum: base.handNum,
    sb,
    bb,
    dealer,
    sbSeat,
    bbSeat,
    turn,
    stacks,
    busted,
    holeCards,
    deck,
    community: [],
    bets,
    totalBets,
    folded,
    allIn,
    acted,
    highBet,
    lastRaiseSize,
    lastAction,
    handResult: null,
    status: `Hand ${base.handNum} · Blinds ${sb}/${bb}`,
    moves: base.moves,
    turnSeq: base.turnSeq + 1,
    turnStartedAt: now,
    handOverAt: 0,
    rng: rng.state(),
  };

  // Edge case: everyone (or all but 1) went all-in posting blinds.
  if (turn === -1) return settleAfterStreet(s, now);
  return s;
}

/**
 * Find the next seat (starting at `start`, inclusive if `includeStart`) that still must act on this street.
 * Returns -1 if the betting street is complete.
 */
function findNextToAct(
  n: number,
  start: Seat,
  includeStart: boolean,
  folded: readonly boolean[],
  allIn: readonly boolean[],
  acted: readonly boolean[],
  bets: readonly number[],
  highBet: number,
): Seat {
  const nonFoldedNonAllIn: Seat[] = [];
  for (let i = 0; i < n; i++) {
    if (!folded[i] && !allIn[i]) nonFoldedNonAllIn.push(i);
  }
  if (nonFoldedNonAllIn.length === 0) return -1;
  // If only 1 player has chips left, they only act if they haven't matched highBet yet.
  if (nonFoldedNonAllIn.length === 1) {
    const sole = nonFoldedNonAllIn[0]!;
    // Only what the others really put in counts (a short blind leaves highBet above every bet).
    let price = 0;
    for (let i = 0; i < n; i++) if (i !== sole && !folded[i]) price = Math.max(price, bets[i]!);
    return bets[sole]! < Math.min(highBet, price) ? sole : -1;
  }

  for (let offset = includeStart ? 0 : 1; offset < n + (includeStart ? 0 : 1); offset++) {
    const s = (start + offset) % n;
    if (folded[s] || allIn[s]) continue;
    if (!acted[s] || bets[s]! < highBet) return s;
  }
  return -1;
}

function refundUncalledOnStreet(s: THState): THState {
  const { refund } = computePots(s.totalBets, s.folded);
  let any = false;
  for (let i = 0; i < refund.length; i++) if (refund[i]! > 0) any = true;
  if (!any) return s;
  const stacks = s.stacks.slice();
  const totalBets = s.totalBets.slice();
  const allIn = s.allIn.slice();
  for (let i = 0; i < refund.length; i++) {
    if (refund[i]! > 0) {
      stacks[i]! += refund[i]!;
      totalBets[i]! -= refund[i]!;
      if (stacks[i]! > 0) allIn[i] = false;
    }
  }
  return { ...s, stacks, totalBets, allIn };
}

function finishHand(s: THState, now: number): THState {
  const settled = refundUncalledOnStreet(s);
  const n = settled.names.length;
  const stacks = settled.stacks.slice();
  const { pots } = computePots(settled.totalBets, settled.folded);
  const live = settled.folded.map((f, i) => (!f ? i : -1)).filter((i) => i >= 0);

  if (live.length === 1) {
    const winner = live[0]!;
    const wonTotal = pots.reduce((acc, p) => acc + p.amount, 0);
    stacks[winner]! += wonTotal;
    const handResult: HandResult = {
      showdown: false,
      pots: [{ amount: wonTotal, winners: [winner], handName: 'Uncontested', winningCards: [] }],
      seatHands: new Array<string | null>(n).fill(null),
      winningCards: [],
      winners: [winner],
    };
    return finalizeHandState(
      {
        ...settled,
        stacks,
        bets: new Array<number>(n).fill(0),
        totalBets: new Array<number>(n).fill(0),
        turn: -1,
        handResult,
        status: `${settled.names[winner]} wins ${wonTotal} (uncontested)`,
      },
      now,
    );
  }

  // Showdown: deal any remaining community cards up to 5.
  let deck = settled.deck;
  let community = settled.community.slice();
  if (community.length < 5) {
    const [extra, rest] = draw(deck, 5 - community.length);
    community = [...community, ...extra];
    deck = rest;
  }

  const evals = new Array<ReturnType<typeof evaluateHand> | null>(n).fill(null);
  const seatHands = new Array<string | null>(n).fill(null);
  for (const seat of live) {
    const ev = evaluateHand([...settled.holeCards[seat]!, ...community]);
    evals[seat] = ev;
    seatHands[seat] = ev.name;
  }

  const potWins: PotWin[] = [];
  const allWinners = new Set<Seat>();

  for (const pot of pots) {
    let bestScore = -1;
    let winners: Seat[] = [];
    for (const seat of pot.eligible) {
      const sc = evals[seat]!.score;
      if (sc > bestScore) {
        bestScore = sc;
        winners = [seat];
      } else if (sc === bestScore) {
        winners.push(seat);
      }
    }
    // Sort winners clockwise starting immediately left of the dealer button for odd chips.
    winners.sort((a, b) => ((a - settled.dealer - 1 + n) % n) - ((b - settled.dealer - 1 + n) % n));
    const share = Math.floor(pot.amount / winners.length);
    const rem = pot.amount % winners.length;
    winners.forEach((w, idx) => {
      stacks[w]! += share + (idx < rem ? 1 : 0);
      allWinners.add(w);
    });
    const bestEval = evals[winners[0]!]!;
    // Same winners as the pot before: to the players that is one bigger win, not another pot.
    const prev = potWins[potWins.length - 1];
    if (prev && prev.winners.length === winners.length && winners.every((x) => prev.winners.includes(x))) {
      prev.amount += pot.amount;
      continue;
    }
    potWins.push({
      amount: pot.amount,
      winners,
      handName: bestEval.name,
      winningCards: bestEval.cards,
    });
  }

  const mainPot = potWins[0];
  const winningCards = mainPot ? mainPot.winningCards.slice() : [];
  const winners = [...allWinners];
  const status = potWins.length ? shorten(describePots(potWins, settled.names)) : settled.status;
  let best = settled.stats.bestHand;
  for (const seat of live) {
    const ev = evals[seat]!;
    if (!best || ev.score > best.score) best = { seat, name: ev.name, cards: ev.cards.slice(), hand: settled.handNum, score: ev.score };
  }

  const handResult: HandResult = {
    showdown: true,
    pots: potWins,
    seatHands,
    winningCards,
    winners,
  };

  return finalizeHandState(
    {
      ...settled,
      stats: { ...settled.stats, bestHand: best },
      deck,
      community,
      stacks,
      bets: new Array<number>(n).fill(0),
      totalBets: new Array<number>(n).fill(0),
      turn: -1,
      handResult,
      status,
    },
    now,
  );
}

const shorten = (t: string): string => (t.length > 160 ? `${t.slice(0, 159)}…` : t);

/** "Ana wins 300 with Flush, Ace high · side pot: Ben wins 80 with Pair of Tens" */
export function describePots(pots: readonly PotWin[], names: readonly string[]): string {
  return pots
    .map((p, i) => {
      const who = p.winners.map((w) => names[w]).join(' & ');
      const label = i === 0 ? '' : pots.length > 2 ? `side pot ${i}: ` : 'side pot: ';
      return `${label}${who} ${p.winners.length > 1 ? 'split' : 'wins'} ${p.amount} with ${p.handName}`;
    })
    .join(' · ');
}

function withHandStats(s: THState): MatchStats {
  let history = [...s.stats.history, s.stacks.slice()];
  // Very long matches: thin out the older half, always keeping the start and the latest hand.
  if (history.length > MAX_HISTORY) history = history.filter((_, i) => i === 0 || i % 2 === 0 || i === history.length - 1);
  let biggestPot = s.stats.biggestPot;
  const pots = s.handResult?.pots ?? [];
  const total = pots.reduce((a, p) => a + p.amount, 0);
  if (pots[0] && total > (biggestPot?.amount ?? 0)) {
    biggestPot = { amount: total, seat: pots[0].winners[0]!, hand: s.handNum, handName: pots[0].handName };
  }
  return { ...s.stats, history, biggestPot };
}

function finalizeHandState(s: THState, now: number): THState {
  const playersWithChips = s.stacks.filter((st) => st > 0).length;
  const reachedMaxHands = s.settings.matchLength === '30hands' && s.handNum >= MAX_HANDS;
  const matchOver = playersWithChips <= 1 || reachedMaxHands;
  return {
    ...s,
    stats: withHandStats(s),
    runout: false,
    phase: matchOver ? 'over' : 'handOver',
    handOverAt: now,
    turnSeq: s.turnSeq + 1,
  };
}

function dealStreet(s: THState): { street: Street; deck: Card[]; community: Card[] } {
  const street: Street = s.street === 'preflop' ? 'flop' : s.street === 'flop' ? 'turn' : 'river';
  const [drawn, deck] = draw(s.deck, street === 'flop' ? 3 : 1);
  return { street, deck, community: [...s.community, ...drawn] };
}

function settleAfterStreet(s: THState, now: number): THState {
  const liveCount = s.folded.filter((f) => !f).length;
  if (liveCount <= 1 || s.street === 'river') {
    return finishHand(s, now);
  }

  // Advance to next street (or straight to showdown if < 2 players can still bet).
  const n = s.names.length;
  const nonAllIn = s.folded.filter((f, i) => !f && !s.allIn[i]).length;
  if (nonAllIn < 2) {
    if (s.allBots) return finishHand(s, now); // nobody is watching
    return {
      ...refundUncalledOnStreet(s),
      runout: true,
      runoutAt: now,
      bets: new Array<number>(n).fill(0),
      highBet: 0,
      turn: -1,
      turnSeq: s.turnSeq + 1,
      status: 'All in! Dealing the board',
    };
  }

  const { street: nextStreet, deck: rest, community } = dealStreet(s);
  const bets = new Array<number>(n).fill(0);
  const acted = new Array<boolean>(n).fill(false);
  const lastAction = s.lastAction.map((_a, i) => (s.busted[i] ? 'Out' : s.folded[i] ? 'Fold' : s.allIn[i] ? 'All-in' : null));

  // Postflop starts immediately left of the dealer (in heads-up, that is BB).
  const postflopStart = nextWhere(n, s.dealer, (i) => !s.folded[i] && !s.allIn[i]);
  const turn = findNextToAct(n, postflopStart, true, s.folded, s.allIn, acted, bets, 0);

  return {
    ...s,
    street: nextStreet,
    deck: rest,
    community,
    bets,
    acted,
    highBet: 0,
    lastRaiseSize: s.bb,
    lastAction,
    turn,
    turnSeq: s.turnSeq + 1,
    turnStartedAt: now,
  };
}

export function init(players: PlayerInfo[], st: THSettings, seed: number, now: number): THState {
  const settings = parseSettings(st);
  const rng = makeRng(seed);
  const dealer = rng.int(players.length);
  return dealHand(
    {
      names: players.map((p) => p.name),
      settings,
      allBots: players.every((p) => p.kind === 'bot'),
      stacks: players.map(() => settings.startingStack),
      handNum: 1,
      dealer,
      moves: 0,
      turnSeq: 0,
      stats: { history: [players.map(() => settings.startingStack)], biggestPot: null, bestHand: null },
      rng: rng.state(),
    },
    now,
  );
}

export function startNextHand(s: THState, now: number): THState {
  const n = s.names.length;
  const nextDealer = nextWhere(n, s.dealer, (i) => s.stacks[i]! > 0);
  return dealHand(
    {
      names: s.names,
      settings: s.settings,
      allBots: s.allBots,
      stacks: s.stacks,
      handNum: s.handNum + 1,
      dealer: nextDealer >= 0 ? nextDealer : s.dealer,
      moves: s.moves + 1,
      turnSeq: s.turnSeq,
      rng: s.rng,
      stats: s.stats,
    },
    now,
  );
}

export function apply(s: THState, seat: Seat, a: THAction, now: number): THState | null {
  if (s.phase === 'over') return null;
  if (seat < 0 || seat >= s.names.length) return null;

  if (s.phase === 'handOver') {
    if (a.t !== 'next') return null;
    return startNextHand(s, now);
  }

  // phase === 'play'
  if (a.t === 'next' || seat !== s.turn) return null;
  if (s.busted[seat] || s.folded[seat] || s.allIn[seat]) return null;

  const n = s.names.length;
  const { toCall, canRaise, minRaiseTo, maxRaiseTo } = bettingBounds(s, seat);
  const stacks = s.stacks.slice();
  const bets = s.bets.slice();
  const totalBets = s.totalBets.slice();
  const folded = s.folded.slice();
  const allIn = s.allIn.slice();
  const acted = s.acted.slice();
  const lastAction = s.lastAction.slice();
  let highBet = s.highBet;
  let lastRaiseSize = s.lastRaiseSize;
  let status = s.status;

  if (a.t === 'fold') {
    folded[seat] = true;
    acted[seat] = true;
    lastAction[seat] = 'Fold';
    status = `${s.names[seat]} folded`;
  } else if (a.t === 'check') {
    if (toCall !== 0) return null;
    acted[seat] = true;
    lastAction[seat] = 'Check';
    status = `${s.names[seat]} checked`;
  } else if (a.t === 'call') {
    if (toCall <= 0) return null;
    stacks[seat]! -= toCall;
    bets[seat]! += toCall;
    totalBets[seat]! += toCall;
    acted[seat] = true;
    if (stacks[seat] === 0) {
      allIn[seat] = true;
      lastAction[seat] = `All-in ${bets[seat]}`;
      status = `${s.names[seat]} called all-in (${bets[seat]})`;
    } else {
      lastAction[seat] = `Call ${bets[seat]}`;
      status = `${s.names[seat]} called ${bets[seat]}`;
    }
  } else {
    // 'raise' or 'allin'
    const target = a.t === 'allin' ? maxRaiseTo : a.to;
    if (!Number.isInteger(target) || target <= bets[seat]! || target > maxRaiseTo) return null;

    if (target <= highBet) {
      // Only 'allin' that falls short of or equals highBet is a call; 'raise' must exceed highBet.
      if (a.t === 'raise') return null;
      const paid = target - bets[seat]!;
      stacks[seat]! -= paid;
      bets[seat] = target;
      totalBets[seat]! += paid;
      allIn[seat] = true;
      acted[seat] = true;
      lastAction[seat] = `All-in ${target}`;
      status = `${s.names[seat]} went all-in (${target})`;
    } else {
      if (!canRaise) return null;
      const isAllIn = target === maxRaiseTo;
      if (!isAllIn && target < minRaiseTo) return null;

      const wasZero = highBet === 0;
      const raiseInc = target - highBet;
      const fullIncrementRequired = wasZero ? s.bb : Math.max(s.bb, lastRaiseSize);
      const isFullRaise = raiseInc >= fullIncrementRequired;

      const paid = target - bets[seat]!;
      stacks[seat]! -= paid;
      bets[seat] = target;
      totalBets[seat]! += paid;
      highBet = target;

      if (isFullRaise) {
        lastRaiseSize = raiseInc;
        // Reopen betting for all other active players.
        for (let i = 0; i < n; i++) {
          if (i !== seat && !folded[i] && !allIn[i]) acted[i] = false;
        }
      }
      acted[seat] = true;

      if (isAllIn) {
        allIn[seat] = true;
        lastAction[seat] = `All-in ${target}`;
        status = `${s.names[seat]} went all-in to ${target}`;
      } else if (wasZero) {
        lastAction[seat] = `Bet ${target}`;
        status = `${s.names[seat]} bet ${target}`;
      } else {
        lastAction[seat] = `Raise ${target}`;
        status = `${s.names[seat]} raised to ${target}`;
      }
    }
  }

  const moves = s.moves + 1;
  const liveCount = folded.filter((f) => !f).length;
  if (liveCount <= 1) {
    return finishHand({ ...s, stacks, bets, totalBets, folded, allIn, acted, lastAction, highBet, lastRaiseSize, status, moves }, now);
  }

  const nextTurn = findNextToAct(n, seat, false, folded, allIn, acted, bets, highBet);
  if (nextTurn === -1) {
    return settleAfterStreet({ ...s, stacks, bets, totalBets, folded, allIn, acted, lastAction, highBet, lastRaiseSize, status, moves }, now);
  }

  return {
    ...s,
    stacks,
    bets,
    totalBets,
    folded,
    allIn,
    acted,
    highBet,
    lastRaiseSize,
    lastAction,
    turn: nextTurn,
    status,
    moves,
    turnSeq: s.turnSeq + 1,
    turnStartedAt: now,
  };
}

export function tick(s: THState, now: number): THState | null {
  if (s.phase === 'handOver') {
    if (now - s.handOverAt >= handOverMs(s)) return startNextHand(s, now);
    return null;
  }
  if (s.phase === 'play' && s.runout) {
    if (now - s.runoutAt < RUNOUT_MS[s.street]) return null;
    if (s.street === 'river') return finishHand(s, now);
    const next = dealStreet(s);
    return { ...s, ...next, runoutAt: now, turnSeq: s.turnSeq + 1, status: `All in! ${next.street[0]!.toUpperCase()}${next.street.slice(1)} dealt` };
  }
  if (s.phase === 'play' && s.settings.turnTimer > 0 && s.turn >= 0) {
    if (now - s.turnStartedAt >= s.settings.turnTimer * 1000) {
      const { toCall } = bettingBounds(s, s.turn);
      return apply(s, s.turn, toCall === 0 ? { t: 'check' } : { t: 'fold' }, now);
    }
  }
  return null;
}

export function view(s: THState, seat: Seat | null): THView {
  const showShowdown = (s.phase === 'handOver' || s.phase === 'over') && !!s.handResult?.showdown;
  const holeCards: (Card[] | number)[] = s.holeCards.map((h, i) => {
    if (h.length === 0) return 0;
    if (seat === null || seat === i) return h.slice();
    // All-in with no betting left: every live hand is turned face up, as at a real tournament table.
    if ((showShowdown || s.runout) && !s.folded[i]) return h.slice();
    return h.length;
  });

  // Pots accumulated from previous streets (totalBets minus current street bets).
  const prevBets = s.totalBets.map((tb, i) => Math.max(0, tb - s.bets[i]!));
  const { pots } = computePots(prevBets, s.folded);
  const bounds = s.phase === 'play' ? bettingBounds(s, s.turn) : { toCall: 0, canRaise: false, minRaiseTo: 0, maxRaiseTo: 0 };

  return {
    stats: s.phase === 'over' ? s.stats : null,
    runout: s.runout,
    names: s.names.slice(),
    phase: s.phase,
    street: s.street,
    handNum: s.handNum,
    sb: s.sb,
    bb: s.bb,
    dealer: s.dealer,
    sbSeat: s.sbSeat,
    bbSeat: s.bbSeat,
    turn: s.turn,
    stacks: s.stacks.slice(),
    busted: s.busted.slice(),
    holeCards,
    community: s.community.slice(),
    bets: s.bets.slice(),
    totalBets: s.totalBets.slice(),
    pots,
    folded: s.folded.slice(),
    allIn: s.allIn.slice(),
    lastAction: s.lastAction.slice(),
    toCall: bounds.toCall,
    canRaise: bounds.canRaise,
    minRaiseTo: bounds.minRaiseTo,
    maxRaiseTo: bounds.maxRaiseTo,
    handResult: s.handResult,
    status: s.status,
    moves: s.moves,
    turnSeq: s.turnSeq,
    turnLimit: s.settings.turnTimer,
  };
}

function isBoolArray(x: unknown, len: number): x is boolean[] {
  return Array.isArray(x) && x.length === len && x.every((v) => typeof v === 'boolean');
}

function parseHandResult(x: unknown, n: number): HandResult | null {
  if (!isObj(x)) return null;
  if (typeof x.showdown !== 'boolean' || !Array.isArray(x.pots) || x.pots.length > n) return null;
  for (const p of x.pots) {
    if (!isObj(p)) return null;
    if (!isInt(p.amount, 0, 1e9) || !isIntArray(p.winners, null, 0, n - 1) || p.winners.length === 0 || p.winners.length > n) return null;
    if (typeof p.handName !== 'string' || p.handName.length > 80) return null;
    const wc = parseCards(p.winningCards, 5);
    if (!wc || (wc.length !== 0 && wc.length !== 5)) return null;
  }
  if (!Array.isArray(x.seatHands) || x.seatHands.length !== n || !x.seatHands.every((h) => h === null || (typeof h === 'string' && h.length <= 80))) return null;
  const topWc = parseCards(x.winningCards, 5);
  if (!topWc || (topWc.length !== 0 && topWc.length !== 5)) return null;
  if (!isIntArray(x.winners, null, 0, n - 1) || x.winners.length === 0 || x.winners.length > n) return null;
  return x as unknown as HandResult;
}

function parseStats(x: unknown, n: number): boolean {
  if (!isObj(x) || !Array.isArray(x.history) || x.history.length > MAX_HISTORY + 1) return false;
  if (!x.history.every((row) => isIntArray(row, n, 0, 1e9))) return false;
  const b = x.biggestPot;
  if (b !== null && !(isObj(b) && isInt(b.amount, 0, 1e9) && isInt(b.seat, 0, n - 1) && isInt(b.hand, 1, 1e6) && typeof b.handName === 'string' && b.handName.length <= 80)) return false;
  const h = x.bestHand;
  if (h === null) return true;
  return isObj(h) && isInt(h.seat, 0, n - 1) && isInt(h.hand, 1, 1e6) && isInt(h.score, 0, 1e12) && typeof h.name === 'string' && h.name.length <= 80 && parseCards(h.cards, 5)?.length === 5;
}

export function parseView(x: unknown): THView | null {
  if (!isObj(x)) return null;
  const {
    names,
    phase,
    street,
    handNum,
    sb,
    bb,
    dealer,
    sbSeat,
    bbSeat,
    turn,
    stacks,
    busted,
    holeCards,
    community,
    bets,
    totalBets,
    pots,
    folded,
    allIn,
    lastAction,
    toCall,
    canRaise,
    minRaiseTo,
    maxRaiseTo,
    handResult,
    status,
    moves,
    turnSeq,
    turnLimit,
  } = x;

  if (!Array.isArray(names) || names.length < 2 || names.length > 6) return null;
  const n = names.length;
  if (typeof x.runout !== 'boolean' || (x.stats !== null && !parseStats(x.stats, n))) return null;
  if (!names.every((s) => typeof s === 'string' && s.length <= 40)) return null;
  if (phase !== 'play' && phase !== 'handOver' && phase !== 'over') return null;
  if (street !== 'preflop' && street !== 'flop' && street !== 'turn' && street !== 'river') return null;
  if (!isInt(handNum, 1, 1e6) || !isInt(sb, 1, 1e9) || !isInt(bb, 1, 1e9)) return null;
  if (!isInt(dealer, 0, n - 1) || !isInt(sbSeat, 0, n - 1) || !isInt(bbSeat, 0, n - 1) || !isInt(turn, -1, n - 1)) return null;
  if (!isIntArray(stacks, n, 0, 1e9) || !isIntArray(bets, n, 0, 1e9) || !isIntArray(totalBets, n, 0, 1e9)) return null;
  if (!isBoolArray(busted, n) || !isBoolArray(folded, n) || !isBoolArray(allIn, n)) return null;

  if (!Array.isArray(holeCards) || holeCards.length !== n) return null;
  for (const h of holeCards) {
    if (isInt(h, 0, 2)) continue;
    const cards = parseCards(h, 2);
    if (!cards || (cards.length !== 0 && cards.length !== 2)) return null;
  }

  const comm = parseCards(community, 5);
  if (!comm || ![0, 3, 4, 5].includes(comm.length)) return null;

  if (!Array.isArray(pots) || pots.length > n) return null;
  for (const p of pots) {
    if (!isObj(p) || !isInt(p.amount, 0, 1e9) || !isIntArray(p.eligible, null, 0, n - 1) || p.eligible.length === 0 || p.eligible.length > n) return null;
  }

  if (!Array.isArray(lastAction) || lastAction.length !== n || !lastAction.every((a) => a === null || (typeof a === 'string' && a.length <= 40))) return null;
  if (!isInt(toCall, 0, 1e9) || typeof canRaise !== 'boolean' || !isInt(minRaiseTo, 0, 1e9) || !isInt(maxRaiseTo, 0, 1e9)) return null;
  if (handResult !== null && parseHandResult(handResult, n) === null) return null;
  if (typeof status !== 'string' || status.length > 160) return null;
  if (!isInt(moves, 0, 1e6) || !isInt(turnSeq, 0, 1e6) || !isInt(turnLimit, 0, 120)) return null;

  return x as unknown as THView;
}

export function summary(v: THView): ViewSummary {
  const scores = v.stacks;
  if (v.phase === 'over') {
    const best = Math.max(...scores);
    const winners = scores.map((sc, i) => (sc === best ? i : -1)).filter((i) => i >= 0);
    const text =
      winners.length > 1
        ? `${winners.map((w) => v.names[w]).join(' & ')} tie with ${best} chips`
        : `${v.names[winners[0]!]} wins with ${best} chips`;
    return { toAct: [], scores, status: v.status, outcome: { winners, text }, lingerMs: v.handResult?.showdown ? 2200 + 2100 * v.handResult.pots.length : 1800 };
  }
  if (v.phase === 'handOver') {
    return { toAct: v.names.map((_, i) => i), scores, status: v.status, outcome: null, quiet: true };
  }
  return { toAct: v.turn >= 0 ? [v.turn] : [], scores, status: v.status, outcome: null };
}

export const engine: GameEngine<THState, THAction, THView, THSettings> = {
  init,
  parseAction(x) {
    if (!isObj(x)) return null;
    if (x.t === 'fold' || x.t === 'check' || x.t === 'call' || x.t === 'allin' || x.t === 'next') return { t: x.t };
    if (x.t === 'raise' && isInt(x.to, 1, 1e9)) return { t: 'raise', to: x.to };
    return null;
  },
  apply,
  tick,
  view,
  parseView,
  summary,
  bot: (s, seat, level, rng, now) => {
    if (s.phase === 'handOver') {
      if (s.allBots || now - s.handOverAt >= handOverMs(s) - 500) return { t: 'next' };
      return null;
    }
    if (s.phase !== 'play' || s.turn !== seat) return null;
    return botMove(view(s, seat), seat, level, rng);
  },
  botDelayMs: 650,
};
