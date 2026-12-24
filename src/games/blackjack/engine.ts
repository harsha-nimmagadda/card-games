/**
 * Blackjack engine: 1–6 players against the house dealer. Pure, deterministic (see src/games/types.ts).
 * Phases: 'bet' -> ('insurance' if dealer shows Ace) -> 'play' -> 'dealer' -> 'roundOver' -> ('bet' | 'over').
 */
import { draw, isCard, parseCards, shuffledDeck, type Card } from '../../cards/deck';
import { makeRng, shuffle } from '../rng';
import type { GameEngine, PlayerInfo, Seat, ViewSummary } from '../types';
import { bool, isInt, isIntArray, isObj } from '../util';
import { botMove } from './bot';

export interface BJSettings {
  startingChips: 500 | 1000;
  minBet: 10 | 25;
  /** 'broke' = rising stakes: the minimum bet doubles every RISE_EVERY rounds until one player is left. */
  rounds: 10 | 20 | 'broke';
  decks: 1 | 6;
  hitSoft17: boolean;
}

export const DEFAULT_SETTINGS: BJSettings = {
  startingChips: 1000,
  minBet: 10,
  rounds: 20,
  decks: 6,
  hitSoft17: false,
};

export function parseSettings(x: unknown): BJSettings {
  const o = isObj(x) ? x : {};
  return {
    startingChips: o.startingChips === 500 || o.startingChips === 1000 ? o.startingChips : DEFAULT_SETTINGS.startingChips,
    minBet: o.minBet === 10 || o.minBet === 25 ? o.minBet : DEFAULT_SETTINGS.minBet,
    rounds: o.rounds === 10 || o.rounds === 20 || o.rounds === 'broke' ? o.rounds : DEFAULT_SETTINGS.rounds,
    decks: o.decks === 1 || o.decks === 6 ? o.decks : DEFAULT_SETTINGS.decks,
    hitSoft17: bool(o.hitSoft17, DEFAULT_SETTINGS.hitSoft17),
  };
}

export const DEALER_TICK_MS = 850;
export const ROUND_OVER_MS = 6000;
/** Nobody at the table is a person any more: hurry to the end. */
const FAST = 0.2;
/** Rising stakes: rounds per level, and what a solo player has to reach to break the bank. */
export const RISE_EVERY = 8;
export const BANK_GOAL = 5;
/** Most rows kept in the chip history. */
const HISTORY_MAX = 400;
export const MAX_SPLIT_HANDS = 4;

export type BJPhase = 'bet' | 'insurance' | 'play' | 'dealer' | 'roundOver' | 'over';
export type PlayActionName = 'hit' | 'stand' | 'double' | 'split' | 'surrender';
export type HandResult = 'win' | 'lose' | 'push' | 'blackjack' | 'bust' | 'surrender';

export interface BJHand {
  cards: Card[];
  bet: number;
  doubled: boolean;
  surrendered: boolean;
  fromSplit: boolean;
  splitAce: boolean;
  done: boolean;
  result: HandResult | null;
  net: number;
}

export interface BJStats {
  /** Chips per seat at the start and after every round. */
  history: number[][];
  blackjacks: number[];
  /** Most rounds won in a row. */
  bestStreak: number[];
  biggestWin: { seat: Seat; amount: number; round: number } | null;
}

export interface BJState {
  settings: BJSettings;
  /** Current minimum bet (grows with rising stakes). */
  minBet: number;
  humans: boolean[];
  stats: BJStats;
  streak: number[];
  names: string[];
  phase: BJPhase;
  round: number;
  shoe: Card[];
  discard: Card[];
  shoeSeq: number;
  shuffling: boolean;
  dealer: Card[];
  dealerRevealed: boolean;
  chips: number[];
  bets: number[];
  lastBet: number[];
  out: boolean[];
  insurance: (boolean | null)[];
  insuranceBet: number[];
  insuranceNet: number[];
  hands: BJHand[][];
  turnSeat: Seat;
  turnHand: number;
  phaseAt: number;
  moves: number;
  last: string;
  rng: number;
}

export type BJAction =
  | { t: 'bet'; amount: number }
  | { t: 'insurance'; take: boolean }
  | { t: 'hit' }
  | { t: 'stand' }
  | { t: 'double' }
  | { t: 'split' }
  | { t: 'surrender' }
  | { t: 'next' };

export interface BJHandView {
  cards: Card[];
  bet: number;
  doubled: boolean;
  surrendered: boolean;
  fromSplit: boolean;
  done: boolean;
  result: HandResult | null;
  net: number;
}

export interface BJSeatView {
  name: string;
  chips: number;
  bet: number;
  lastBet: number;
  out: boolean;
  insurance: boolean | null;
  insuranceBet: number;
  insuranceNet: number;
  hands: BJHandView[];
}

export interface BJView {
  phase: BJPhase;
  round: number;
  maxRounds: 10 | 20 | 'broke';
  minBet: number;
  maxBet: number;
  startingChips: number;
  hitSoft17: boolean;
  decks: 1 | 6;
  shoe: number;
  discard: number;
  shoeSeq: number;
  shuffling: boolean;
  dealer: (Card | null)[];
  dealerRevealed: boolean;
  seats: BJSeatView[];
  turnSeat: Seat;
  turnHand: number;
  allowed: PlayActionName[];
  toAct: Seat[];
  moves: number;
  last: string;
  /** Only once the match is over. */
  stats: BJStats | null;
}

// ---------------------------------------------------------------- hand math

export function cardPoints(c: Card): number {
  const r = c[0];
  if (r === 'A') return 11;
  if (r === 'T' || r === 'J' || r === 'Q' || r === 'K') return 10;
  return Number(r);
}

export function isTenValue(c: Card): boolean {
  const r = c[0];
  return r === 'T' || r === 'J' || r === 'Q' || r === 'K';
}

export function isSplittablePair(a: Card, b: Card): boolean {
  return a[0] === b[0] || (isTenValue(a) && isTenValue(b));
}

export function handTotal(cards: readonly Card[]): { total: number; soft: boolean; bust: boolean } {
  let total = 0;
  let aces = 0;
  for (const c of cards) {
    if (c[0] === 'A') {
      total += 11;
      aces++;
    } else {
      total += cardPoints(c);
    }
  }
  while (total > 21 && aces > 0) {
    total -= 10;
    aces--;
  }
  return { total, soft: aces > 0 && total <= 21, bust: total > 21 };
}

export function isNaturalBlackjack(cards: readonly Card[], fromSplit = false): boolean {
  return !fromSplit && cards.length === 2 && handTotal(cards).total === 21;
}

export function dealerShouldHit(cards: readonly Card[], hitSoft17: boolean): boolean {
  const { total, soft } = handTotal(cards);
  if (total < 17) return true;
  return total === 17 && soft && hitSoft17;
}

export function formatHandTotal(cards: readonly (Card | null)[]): string {
  const vis = cards.filter((c): c is Card => c !== null);
  if (vis.length === 0) return '';
  const { total, soft, bust } = handTotal(vis);
  if (bust) return `Bust (${total})`;
  if (soft && total < 21) return `${total - 10} or ${total}`;
  return String(total);
}

// ---------------------------------------------------------------- helpers

const maxBetFor = (s: BJState): number => s.minBet * 50;
const speed = (s: BJState): number => (s.humans.some(Boolean) && !s.humans.some((h, i) => h && !s.out[i]) ? FAST : 1);

/** Chips a seat won or lost this round, insurance included. */
export const roundNet = (seat: { hands: readonly { net: number }[]; insuranceNet: number }): number => seat.hands.reduce((a, h) => a + h.net, 0) + seat.insuranceNet;

function drawOne(
  shoe: Card[],
  discard: Card[],
  rngState: number,
  shoeSeq: number,
  shuffling: boolean,
): { card: Card | null; shoe: Card[]; discard: Card[]; rng: number; shoeSeq: number; shuffling: boolean } {
  let curShoe = shoe;
  let curDiscard = discard;
  let curRng = rngState;
  let seq = shoeSeq;
  let shuf = shuffling;
  if (curShoe.length === 0 && curDiscard.length > 0) {
    const rng = makeRng(curRng);
    curShoe = shuffle(curDiscard, rng);
    curDiscard = [];
    curRng = rng.state();
    seq++;
    shuf = true;
  }
  const [drawn, rest] = draw(curShoe, 1);
  return { card: drawn[0] ?? null, shoe: rest, discard: curDiscard, rng: curRng, shoeSeq: seq, shuffling: shuf };
}

function makeHand(cards: Card[], bet: number, opts: { fromSplit?: boolean; splitAce?: boolean } = {}): BJHand {
  const fromSplit = !!opts.fromSplit;
  const splitAce = !!opts.splitAce;
  const { total } = handTotal(cards);
  const done = splitAce || total >= 21;
  return {
    cards,
    bet,
    doubled: false,
    surrendered: false,
    fromSplit,
    splitAce,
    done,
    result: null,
    net: 0,
  };
}

export function allowedPlayActions(s: BJState, seat: Seat, handIdx: number): PlayActionName[] {
  if (s.phase !== 'play' || seat !== s.turnSeat || handIdx !== s.turnHand) return [];
  const h = s.hands[seat]?.[handIdx];
  if (!h || h.done) return [];
  const avail = s.shoe.length + s.discard.length;
  const out: PlayActionName[] = avail > 0 ? ['hit', 'stand'] : ['stand'];
  const chips = s.chips[seat]!;
  if (avail > 0 && h.cards.length === 2 && !h.splitAce && chips >= h.bet) out.push('double');
  if (avail >= 2 && h.cards.length === 2 && !h.splitAce && s.hands[seat]!.length < MAX_SPLIT_HANDS && chips >= h.bet && isSplittablePair(h.cards[0]!, h.cards[1]!)) {
    out.push('split');
  }
  if (h.cards.length === 2 && !h.fromSplit) out.push('surrender');
  return out;
}

function findNextTurn(hands: BJHand[][], startSeat: Seat, startHand: number): { seat: Seat; hand: number } | null {
  const n = hands.length;
  for (let s = startSeat; s < n; s++) {
    const list = hands[s]!;
    const h0 = s === startSeat ? startHand : 0;
    for (let h = h0; h < list.length; h++) {
      if (!list[h]!.done) return { seat: s, hand: h };
    }
  }
  return null;
}

function hasLivePlayerHand(hands: BJHand[][]): boolean {
  for (const list of hands) {
    for (const h of list) {
      if (!h.surrendered && !handTotal(h.cards).bust && !isNaturalBlackjack(h.cards, h.fromSplit)) return true;
    }
  }
  return false;
}

function settleAllHands(s: BJState, now: number): BJState {
  const dealerBJ = isNaturalBlackjack(s.dealer, false);
  const dInfo = handTotal(s.dealer);
  const chips = s.chips.slice();
  const hands = s.hands.map((list, seat) =>
    list.map((h) => {
      if (h.surrendered) return h;
      const pInfo = handTotal(h.cards);
      if (pInfo.bust) {
        return { ...h, done: true, result: 'bust' as const, net: -h.bet };
      }
      const playerBJ = isNaturalBlackjack(h.cards, h.fromSplit);
      if (dealerBJ) {
        if (playerBJ) {
          chips[seat]! += h.bet;
          return { ...h, done: true, result: 'push' as const, net: 0 };
        }
        return { ...h, done: true, result: 'lose' as const, net: -h.bet };
      }
      if (playerBJ) {
        const win = Math.floor((h.bet * 3) / 2);
        chips[seat]! += h.bet + win;
        return { ...h, done: true, result: 'blackjack' as const, net: win };
      }
      if (dInfo.bust || pInfo.total > dInfo.total) {
        chips[seat]! += h.bet * 2;
        return { ...h, done: true, result: 'win' as const, net: h.bet };
      }
      if (pInfo.total === dInfo.total) {
        chips[seat]! += h.bet;
        return { ...h, done: true, result: 'push' as const, net: 0 };
      }
      return { ...h, done: true, result: 'lose' as const, net: -h.bet };
    }),
  );

  const st = s.stats;
  const nets = hands.map((list, i) => roundNet({ hands: list, insuranceNet: s.insuranceNet[i]! }));
  const streak = nets.map((v, i) => (v > 0 ? s.streak[i]! + 1 : v < 0 ? 0 : s.streak[i]!));
  let biggestWin = st.biggestWin;
  nets.forEach((amount, seat) => {
    if (amount > 0 && amount > (biggestWin?.amount ?? 0)) biggestWin = { seat, amount, round: s.round };
  });
  const stats: BJStats = {
    history: [...(st.history.length >= HISTORY_MAX ? st.history.filter((_, i) => i % 2 === 0) : st.history), chips.slice()],
    blackjacks: st.blackjacks.map((b, i) => b + (hands[i]!.some((h) => isNaturalBlackjack(h.cards, h.fromSplit)) ? 1 : 0)),
    bestStreak: st.bestStreak.map((b, i) => Math.max(b, streak[i]!)),
    biggestWin,
  };
  const dLabel = dealerBJ ? 'Dealer Blackjack!' : dInfo.bust ? `Dealer busts with ${dInfo.total}` : `Dealer has ${dInfo.total}`;
  return {
    ...s,
    phase: 'roundOver',
    dealerRevealed: true,
    chips,
    hands,
    stats,
    streak,
    phaseAt: now,
    last: dLabel,
  };
}

function advancePlayOrDealer(s: BJState, now: number): BJState {
  const next = findNextTurn(s.hands, s.turnSeat, s.turnHand);
  if (next) return { ...s, phase: 'play', turnSeat: next.seat, turnHand: next.hand };
  return {
    ...s,
    phase: 'dealer',
    dealerRevealed: true,
    turnSeat: 0,
    turnHand: 0,
    phaseAt: now,
    last: `Dealer shows ${formatHandTotal(s.dealer)}`,
  };
}

function resolvePeekOrPlay(s: BJState, now: number): BJState {
  const up = s.dealer[0]!;
  const showsAce = up[0] === 'A';
  const showsTen = isTenValue(up);
  const dealerBJ = isNaturalBlackjack(s.dealer, false);

  // Insurance settlement if any was offered.
  const chips = s.chips.slice();
  const insuranceNet = s.insuranceNet.slice();
  for (let i = 0; i < chips.length; i++) {
    const ins = s.insuranceBet[i]!;
    if (ins > 0) {
      if (dealerBJ) {
        chips[i]! += ins * 3;
        insuranceNet[i] = ins * 2;
      } else {
        insuranceNet[i] = -ins;
      }
    }
  }

  const withIns = { ...s, chips, insuranceNet };
  if ((showsAce || showsTen) && dealerBJ) {
    return settleAllHands({ ...withIns, dealerRevealed: true }, now);
  }
  return advancePlayOrDealer(withIns, now);
}

function dealInitialCards(s: BJState, now: number): BJState {
  const n = s.names.length;
  let shoe = s.shoe;
  let discard = s.discard;
  let rng = s.rng;
  let shoeSeq = s.shoeSeq;
  let shuffling = false;

  const takeCard = (): Card => {
    const r = drawOne(shoe, discard, rng, shoeSeq, shuffling);
    shoe = r.shoe;
    discard = r.discard;
    rng = r.rng;
    shoeSeq = r.shoeSeq;
    shuffling = r.shuffling;
    if (!r.card) throw new Error('Shoe exhausted');
    return r.card;
  };

  const pCards: Card[][] = Array.from({ length: n }, () => []);
  const dealer: Card[] = [];

  for (let pass = 0; pass < 2; pass++) {
    for (let i = 0; i < n; i++) {
      if (!s.out[i]) pCards[i]!.push(takeCard());
    }
    dealer.push(takeCard());
  }

  const hands: BJHand[][] = pCards.map((cards, i) => (s.out[i] ? [] : [makeHand(cards, s.bets[i]!)]));
  const insurance: (boolean | null)[] = s.out.map((isOut, i) => {
    if (isOut) return false;
    const cost = Math.floor(s.bets[i]! / 2);
    return cost > 0 && s.chips[i]! >= cost ? null : false;
  });

  const dealt: BJState = {
    ...s,
    shoe,
    discard,
    rng,
    shoeSeq,
    shuffling,
    dealer,
    dealerRevealed: false,
    hands,
    insurance,
    insuranceBet: s.names.map(() => 0),
    insuranceNet: s.names.map(() => 0),
    turnSeat: 0,
    turnHand: 0,
    phaseAt: now,
  };

  if (dealer[0]![0] === 'A' && insurance.some((v) => v === null)) {
    return { ...dealt, phase: 'insurance', last: 'Dealer shows an Ace — Insurance?' };
  }
  return resolvePeekOrPlay(dealt, now);
}

function finishRound(s: BJState, now: number): BJState {
  const n = s.names.length;
  const tableCards: Card[] = [...s.dealer];
  for (const list of s.hands) for (const h of list) tableCards.push(...h.cards);
  let discard = [...s.discard, ...tableCards];
  let shoe = s.shoe;
  let rng = s.rng;
  let shoeSeq = s.shoeSeq;
  let shuffling = false;

  const rising = s.settings.rounds === 'broke';
  const minBet = rising ? s.settings.minBet * 2 ** Math.floor(s.round / RISE_EVERY) : s.minBet;
  const left = s.chips.filter((c) => c >= minBet).length;
  const finished =
    left === 0 ||
    (n > 1 && left === 1) || // nobody left to play against
    (rising ? n === 1 && s.chips[0]! >= s.settings.startingChips * BANK_GOAL : s.round >= Number(s.settings.rounds));
  if (finished) {
    return { ...s, phase: 'over', phaseAt: now };
  }

  const totalCards = s.settings.decks * 52;
  if (shoe.length <= totalCards * 0.25) {
    const r = makeRng(rng);
    shoe = shuffle([...shoe, ...discard], r);
    discard = [];
    rng = r.state();
    shoeSeq++;
    shuffling = true;
  }

  const out = s.chips.map((c) => c < minBet);
  const news = `${shuffling ? 'New shoe. ' : ''}${minBet > s.minBet ? `Minimum bet is now ${minBet}. ` : ''}Place your bets`;
  return {
    ...s,
    phase: 'bet',
    round: s.round + 1,
    minBet,
    shoe,
    discard,
    shoeSeq,
    shuffling,
    dealer: [],
    dealerRevealed: false,
    bets: Array.from({ length: n }, () => 0),
    out,
    insurance: Array.from({ length: n }, () => null),
    insuranceBet: Array.from({ length: n }, () => 0),
    insuranceNet: Array.from({ length: n }, () => 0),
    hands: Array.from({ length: n }, () => []),
    turnSeat: 0,
    turnHand: 0,
    phaseAt: now,
    rng,
    last: news,
  };
}

// ---------------------------------------------------------------- engine API

export function init(players: PlayerInfo[], settings: BJSettings, seed: number, now = 0): BJState {
  const st = parseSettings(settings);
  const rng = makeRng(seed);
  const shoe = shuffledDeck(rng, { decks: st.decks });
  const n = players.length;
  return {
    settings: st,
    minBet: st.minBet,
    humans: players.map((p) => p.kind === 'human'),
    stats: { history: [players.map(() => st.startingChips)], blackjacks: players.map(() => 0), bestStreak: players.map(() => 0), biggestWin: null },
    streak: players.map(() => 0),
    names: players.map((p) => p.name),
    phase: 'bet',
    round: 1,
    shoe,
    discard: [],
    shoeSeq: 1,
    shuffling: false,
    dealer: [],
    dealerRevealed: false,
    chips: Array.from({ length: n }, () => st.startingChips),
    bets: Array.from({ length: n }, () => 0),
    lastBet: Array.from({ length: n }, () => st.minBet),
    out: Array.from({ length: n }, () => false),
    insurance: Array.from({ length: n }, () => null),
    insuranceBet: Array.from({ length: n }, () => 0),
    insuranceNet: Array.from({ length: n }, () => 0),
    hands: Array.from({ length: n }, () => []),
    turnSeat: 0,
    turnHand: 0,
    phaseAt: now,
    moves: 0,
    last: 'Place your bets',
    rng: rng.state(),
  };
}

export function apply(s: BJState, seat: Seat, a: BJAction, now: number): BJState | null {
  const n = s.names.length;
  if (seat < 0 || seat >= n || s.phase === 'over') return null;

  if (a.t === 'bet') {
    if (s.phase !== 'bet' || s.out[seat] || s.bets[seat]! > 0) return null;
    const maxAllowed = Math.min(maxBetFor(s), s.chips[seat]!);
    if (a.amount < s.minBet || a.amount > maxAllowed) return null;
    const chips = s.chips.slice();
    const bets = s.bets.slice();
    const lastBet = s.lastBet.slice();
    chips[seat]! -= a.amount;
    bets[seat] = a.amount;
    lastBet[seat] = a.amount;
    const next: BJState = {
      ...s,
      chips,
      bets,
      lastBet,
      moves: s.moves + 1,
      last: `${s.names[seat]} bet ${a.amount}`,
    };
    const allBet = bets.every((b, i) => s.out[i] || b > 0);
    return allBet ? dealInitialCards(next, now) : next;
  }

  if (a.t === 'insurance') {
    if (s.phase !== 'insurance' || s.out[seat] || s.insurance[seat] !== null) return null;
    const cost = Math.floor(s.bets[seat]! / 2);
    if (a.take && (cost <= 0 || s.chips[seat]! < cost)) return null;
    const chips = s.chips.slice();
    const insurance = s.insurance.slice();
    const insuranceBet = s.insuranceBet.slice();
    insurance[seat] = a.take;
    if (a.take) {
      chips[seat]! -= cost;
      insuranceBet[seat] = cost;
    }
    const next: BJState = {
      ...s,
      chips,
      insurance,
      insuranceBet,
      moves: s.moves + 1,
      last: a.take ? `${s.names[seat]} took insurance` : `${s.names[seat]} declined insurance`,
    };
    const allDecided = insurance.every((v, i) => s.out[i] || v !== null);
    return allDecided ? resolvePeekOrPlay(next, now) : next;
  }

  if (a.t === 'next') {
    if (s.phase !== 'roundOver') return null;
    return finishRound({ ...s, moves: s.moves + 1 }, now);
  }

  // Play phase actions
  if (s.phase !== 'play' || seat !== s.turnSeat) return null;
  const allowed = allowedPlayActions(s, seat, s.turnHand);
  if (!allowed.includes(a.t)) return null;

  const h = s.hands[seat]![s.turnHand]!;
  const hands = s.hands.map((list, i) => (i === seat ? list.slice() : list));
  const chips = s.chips.slice();

  if (a.t === 'stand') {
    hands[seat]![s.turnHand] = { ...h, done: true };
    return advancePlayOrDealer({ ...s, hands, moves: s.moves + 1, last: `${s.names[seat]} stands on ${handTotal(h.cards).total}` }, now);
  }

  if (a.t === 'surrender') {
    const lost = Math.floor(h.bet / 2);
    chips[seat]! += h.bet - lost;
    hands[seat]![s.turnHand] = { ...h, surrendered: true, done: true, result: 'surrender', net: -lost };
    return advancePlayOrDealer({ ...s, chips, hands, moves: s.moves + 1, last: `${s.names[seat]} surrenders` }, now);
  }

  if (a.t === 'hit') {
    const d = drawOne(s.shoe, s.discard, s.rng, s.shoeSeq, s.shuffling);
    if (!d.card) return null;
    const cards = [...h.cards, d.card];
    const info = handTotal(cards);
    const done = info.total >= 21;
    hands[seat]![s.turnHand] = { ...h, cards, done };
    const status = info.bust ? `${s.names[seat]} busts (${info.total})` : `${s.names[seat]} hits (${info.total})`;
    return advancePlayOrDealer(
      { ...s, shoe: d.shoe, discard: d.discard, rng: d.rng, shoeSeq: d.shoeSeq, shuffling: d.shuffling, hands, moves: s.moves + 1, last: status },
      now,
    );
  }

  if (a.t === 'double') {
    const d = drawOne(s.shoe, s.discard, s.rng, s.shoeSeq, s.shuffling);
    if (!d.card) return null;
    chips[seat]! -= h.bet;
    const cards = [...h.cards, d.card];
    const info = handTotal(cards);
    hands[seat]![s.turnHand] = { ...h, cards, bet: h.bet * 2, doubled: true, done: true };
    const status = info.bust ? `${s.names[seat]} doubles & busts (${info.total})` : `${s.names[seat]} doubles (${info.total})`;
    return advancePlayOrDealer(
      { ...s, shoe: d.shoe, discard: d.discard, rng: d.rng, shoeSeq: d.shoeSeq, shuffling: d.shuffling, chips, hands, moves: s.moves + 1, last: status },
      now,
    );
  }

  if (a.t === 'split') {
    const d1 = drawOne(s.shoe, s.discard, s.rng, s.shoeSeq, s.shuffling);
    if (!d1.card) return null;
    const d2 = drawOne(d1.shoe, d1.discard, d1.rng, d1.shoeSeq, d1.shuffling);
    if (!d2.card) return null;
    chips[seat]! -= h.bet;
    const splitAce = h.cards[0]![0] === 'A' && h.cards[1]![0] === 'A';
    const hA = makeHand([h.cards[0]!, d1.card], h.bet, { fromSplit: true, splitAce });
    const hB = makeHand([h.cards[1]!, d2.card], h.bet, { fromSplit: true, splitAce });
    hands[seat]!.splice(s.turnHand, 1, hA, hB);
    return advancePlayOrDealer(
      {
        ...s,
        shoe: d2.shoe,
        discard: d2.discard,
        rng: d2.rng,
        shoeSeq: d2.shoeSeq,
        shuffling: d2.shuffling,
        chips,
        hands,
        moves: s.moves + 1,
        last: `${s.names[seat]} splits`,
      },
      now,
    );
  }

  return null;
}

export function tick(s: BJState, now: number): BJState | null {
  if (s.phase === 'dealer') {
    if (now - s.phaseAt < DEALER_TICK_MS * speed(s)) return null;
    if (hasLivePlayerHand(s.hands) && dealerShouldHit(s.dealer, s.settings.hitSoft17)) {
      const d = drawOne(s.shoe, s.discard, s.rng, s.shoeSeq, s.shuffling);
      if (!d.card) return settleAllHands(s, now);
      const dealer = [...s.dealer, d.card];
      return {
        ...s,
        shoe: d.shoe,
        discard: d.discard,
        rng: d.rng,
        shoeSeq: d.shoeSeq,
        shuffling: d.shuffling,
        dealer,
        phaseAt: now,
        moves: s.moves + 1,
        last: handTotal(dealer).bust ? `Dealer busts with ${handTotal(dealer).total}` : `Dealer draws: ${formatHandTotal(dealer)}`,
      };
    }
    return settleAllHands(s, now);
  }
  if (s.phase === 'roundOver') {
    if (now - s.phaseAt < ROUND_OVER_MS * speed(s)) return null;
    return finishRound(s, now);
  }
  return null;
}

export function toActFor(s: BJState): Seat[] {
  const n = s.names.length;
  if (s.phase === 'bet') return Array.from({ length: n }, (_, i) => i).filter((i) => !s.out[i] && s.bets[i]! === 0);
  if (s.phase === 'insurance') return Array.from({ length: n }, (_, i) => i).filter((i) => !s.out[i] && s.insurance[i] === null);
  if (s.phase === 'play') return [s.turnSeat];
  if (s.phase === 'roundOver') return Array.from({ length: n }, (_, i) => i);
  return [];
}

export function view(s: BJState, _seat: Seat | null): BJView {
  const showHole = s.dealerRevealed || s.phase === 'over';
  const dealer: (Card | null)[] = s.dealer.map((c, i) => (i === 1 && !showHole ? null : c));
  return {
    phase: s.phase,
    round: s.round,
    maxRounds: s.settings.rounds,
    minBet: s.minBet,
    maxBet: maxBetFor(s),
    startingChips: s.settings.startingChips,
    hitSoft17: s.settings.hitSoft17,
    decks: s.settings.decks,
    shoe: s.shoe.length,
    discard: s.discard.length,
    shoeSeq: s.shoeSeq,
    shuffling: s.shuffling,
    dealer,
    dealerRevealed: s.dealerRevealed,
    seats: s.names.map((name, i) => ({
      name,
      chips: s.chips[i]!,
      bet: s.bets[i]!,
      lastBet: s.lastBet[i]!,
      out: s.out[i]!,
      insurance: s.insurance[i]!,
      insuranceBet: s.insuranceBet[i]!,
      insuranceNet: s.insuranceNet[i]!,
      hands: s.hands[i]!.map((h) => ({
        cards: h.cards.slice(),
        bet: h.bet,
        doubled: h.doubled,
        surrendered: h.surrendered,
        fromSplit: h.fromSplit,
        done: h.done,
        result: h.result,
        net: h.net,
      })),
    })),
    turnSeat: s.turnSeat,
    turnHand: s.turnHand,
    allowed: s.phase === 'play' ? allowedPlayActions(s, s.turnSeat, s.turnHand) : [],
    toAct: toActFor(s),
    moves: s.moves,
    last: s.last,
    stats: s.phase === 'over' ? s.stats : null,
  };
}

const PHASES: readonly BJPhase[] = ['bet', 'insurance', 'play', 'dealer', 'roundOver', 'over'];
const PLAY_ACTIONS: readonly PlayActionName[] = ['hit', 'stand', 'double', 'split', 'surrender'];
const HAND_RESULTS: readonly HandResult[] = ['win', 'lose', 'push', 'blackjack', 'bust', 'surrender'];

function isValidStats(x: unknown, n: number): x is BJStats {
  if (!isObj(x) || !Array.isArray(x.history) || x.history.length > 1000 || !x.history.every((r) => isIntArray(r, n, 0, 1e9))) return false;
  if (!isIntArray(x.blackjacks, n, 0, 1e5) || !isIntArray(x.bestStreak, n, 0, 1e5)) return false;
  const b = x.biggestWin;
  return b === null || (isObj(b) && isInt(b.seat, 0, n - 1) && isInt(b.amount, 0, 1e9) && isInt(b.round, 1, 10000));
}

export function parseView(x: unknown): BJView | null {
  if (!isObj(x)) return null;
  const {
    phase,
    round,
    maxRounds,
    minBet,
    maxBet,
    startingChips,
    hitSoft17,
    decks,
    shoe,
    discard,
    shoeSeq,
    shuffling,
    dealer,
    dealerRevealed,
    seats,
    turnSeat,
    turnHand,
    allowed,
    toAct,
    moves,
    last,
  } = x;

  if (typeof phase !== 'string' || !PHASES.includes(phase as BJPhase)) return null;
  if (!isInt(round, 1, 10000)) return null;
  if (maxRounds !== 'broke' && maxRounds !== 10 && maxRounds !== 20) return null;
  if (!isInt(minBet, 1, 1e8) || !isInt(maxBet, 1, 1e10) || !isInt(startingChips, 1, 100000)) return null;
  if (typeof hitSoft17 !== 'boolean' || (decks !== 1 && decks !== 6)) return null;
  if (!isInt(shoe, 0, 12 * 52) || !isInt(discard, 0, 12 * 52) || !isInt(shoeSeq, 1, 100000) || typeof shuffling !== 'boolean') return null;
  if (!Array.isArray(dealer) || dealer.length > 21 || !dealer.every((c, idx) => (c === null && idx === 1) || isCard(c))) return null;
  if (typeof dealerRevealed !== 'boolean') return null;
  if (!Array.isArray(seats) || seats.length < 1 || seats.length > 6) return null;
  const n = seats.length;

  for (const rawSeat of seats) {
    if (!isObj(rawSeat)) return null;
    if (typeof rawSeat.name !== 'string' || rawSeat.name.length > 40) return null;
    if (!isInt(rawSeat.chips, 0, 1e9) || !isInt(rawSeat.bet, 0, 1e9) || !isInt(rawSeat.lastBet, 0, 1e9)) return null;
    if (typeof rawSeat.out !== 'boolean') return null;
    if (rawSeat.insurance !== null && typeof rawSeat.insurance !== 'boolean') return null;
    if (!isInt(rawSeat.insuranceBet, 0, 1e9) || !isInt(rawSeat.insuranceNet, -1e9, 1e9)) return null;
    if (!Array.isArray(rawSeat.hands) || rawSeat.hands.length > MAX_SPLIT_HANDS) return null;
    for (const h of rawSeat.hands) {
      if (!isObj(h)) return null;
      if (parseCards(h.cards, 21) === null) return null;
      if (!isInt(h.bet, 1, 1e9)) return null;
      if (typeof h.doubled !== 'boolean' || typeof h.surrendered !== 'boolean' || typeof h.fromSplit !== 'boolean' || typeof h.done !== 'boolean') return null;
      if (h.result !== null && (typeof h.result !== 'string' || !HAND_RESULTS.includes(h.result as HandResult))) return null;
      if (!isInt(h.net, -1e9, 1e9)) return null;
    }
  }

  if (!isInt(turnSeat, 0, n - 1) || !isInt(turnHand, 0, MAX_SPLIT_HANDS - 1)) return null;
  if (!Array.isArray(allowed) || allowed.length > 5 || !allowed.every((a) => typeof a === 'string' && PLAY_ACTIONS.includes(a as PlayActionName))) return null;
  if (!Array.isArray(toAct) || toAct.length > n || !toAct.every((t) => isInt(t, 0, n - 1))) return null;
  if (!isInt(moves, 0, 1e7) || typeof last !== 'string' || last.length > 160) return null;

  if (x.stats !== null && !isValidStats(x.stats, n)) return null;

  return x as unknown as BJView;
}

export function summary(v: BJView): ViewSummary {
  const scores = v.seats.map((s) => s.chips);
  const status = v.last || `Round ${v.round}`;
  if (v.phase !== 'over') return { toAct: v.toAct, scores, status, outcome: null, quiet: v.phase === 'roundOver' || v.seats.length === 1 };

  if (v.seats.length === 1) {
    const chips = v.seats[0]!.chips;
    const net = chips - v.startingChips;
    const sign = net > 0 ? `+${net}` : String(net);
    return {
      toAct: [],
      scores,
      status,
      outcome: {
        winners: net > 0 ? [0] : [],
        title: v.maxRounds === 'broke' && chips >= v.startingChips * BANK_GOAL ? 'You broke the bank!' : net > 0 ? 'You beat the house!' : net === 0 ? 'You broke even' : chips > 0 ? 'The house wins' : 'Out of chips',
        text: `Finished with ${chips} chips (${sign})`,
      },
    };
  }

  const best = Math.max(...scores);
  if (best <= 0) {
    return { toAct: [], scores, status, outcome: { winners: [], title: 'The house wins', text: 'Everyone ran out of chips' } };
  }
  const winners = scores.map((c, i) => (c === best ? i : -1)).filter((i) => i >= 0);
  return {
    toAct: [],
    scores,
    status,
    outcome: {
      winners,
      text: `${winners.map((w) => v.seats[w]!.name).join(' & ')} ${winners.length > 1 ? 'tie' : 'wins'} with ${best} chips`,
    },
  };
}

export function parseAction(x: unknown): BJAction | null {
  if (!isObj(x) || typeof x.t !== 'string') return null;
  switch (x.t) {
    case 'bet':
      return isInt(x.amount, 1, 1_000_000) ? { t: 'bet', amount: x.amount } : null;
    case 'insurance':
      return typeof x.take === 'boolean' ? { t: 'insurance', take: x.take } : null;
    case 'hit':
    case 'stand':
    case 'double':
    case 'split':
    case 'surrender':
    case 'next':
      return { t: x.t };
    default:
      return null;
  }
}

export const engine: GameEngine<BJState, BJAction, BJView, BJSettings> = {
  init,
  parseAction,
  apply,
  tick,
  view,
  parseView,
  summary,
  bot: (s, seat, level, rng) => botMove(s, seat, level, rng),
  botDelayMs: 550,
};
