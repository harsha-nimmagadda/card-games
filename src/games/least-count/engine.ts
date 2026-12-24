/**
 * Least Count: pure, deterministic game engine.
 * Try to hold the lowest hand total. Call Show (from your 2nd turn) when your count <= the show limit,
 * or discard one card / a same-rank set and pick one card from the deck or the previous player's discard.
 */
import { cardLabel, draw, isCard, isJoker, parseCards, rankOf, removeCards, shuffledDeck, type Card } from '../../cards/deck';
import { makeRng } from '../rng';
import type { BotLevel, GameEngine, PlayerInfo, Seat, ViewSummary } from '../types';
import { isInt, isIntArray, isObj } from '../util';
import { botMove } from './bot';

/** Long enough to weigh six hands one after the other and read the result. */
export const ROUND_OVER_MS = 9000;
/** Only bots are left: just time for the weigh-in. */
const FAST_ROUND_OVER_MS = 4500;

export interface LCSettings {
  deal: 5 | 7;
  showLimit: 5 | 10 | 15 | 20;
  penalty: 25 | 40 | 50 | 60;
  elim: 100 | 200 | 'off';
  rounds: 5 | 10;
  face: '11-13' | '10';
  printedJokers: boolean;
  cutJoker: boolean;
  wrongShowOthersScore: boolean;
}

export const DEFAULT_SETTINGS: LCSettings = {
  deal: 7,
  showLimit: 10,
  penalty: 40,
  elim: 100,
  rounds: 5,
  face: '11-13',
  printedJokers: true,
  cutJoker: true,
  wrongShowOthersScore: false,
};

export function parseSettings(x: unknown): LCSettings {
  const o = isObj(x) ? x : {};
  return {
    deal: o.deal === 5 || o.deal === 7 ? o.deal : DEFAULT_SETTINGS.deal,
    showLimit: o.showLimit === 5 || o.showLimit === 10 || o.showLimit === 15 || o.showLimit === 20 ? o.showLimit : DEFAULT_SETTINGS.showLimit,
    penalty: o.penalty === 25 || o.penalty === 40 || o.penalty === 50 || o.penalty === 60 ? o.penalty : DEFAULT_SETTINGS.penalty,
    elim: o.elim === 100 || o.elim === 200 || o.elim === 'off' ? o.elim : DEFAULT_SETTINGS.elim,
    rounds: o.rounds === 5 || o.rounds === 10 ? o.rounds : DEFAULT_SETTINGS.rounds,
    face: o.face === '10' || o.face === '11-13' ? o.face : DEFAULT_SETTINGS.face,
    printedJokers: typeof o.printedJokers === 'boolean' ? o.printedJokers : DEFAULT_SETTINGS.printedJokers,
    cutJoker: typeof o.cutJoker === 'boolean' ? o.cutJoker : DEFAULT_SETTINGS.cutJoker,
    wrongShowOthersScore: typeof o.wrongShowOthersScore === 'boolean' ? o.wrongShowOthersScore : DEFAULT_SETTINGS.wrongShowOthersScore,
  };
}

function isExactSettings(x: unknown): x is LCSettings {
  if (!isObj(x)) return false;
  return (
    (x.deal === 5 || x.deal === 7) &&
    (x.showLimit === 5 || x.showLimit === 10 || x.showLimit === 15 || x.showLimit === 20) &&
    (x.penalty === 25 || x.penalty === 40 || x.penalty === 50 || x.penalty === 60) &&
    (x.elim === 100 || x.elim === 200 || x.elim === 'off') &&
    (x.rounds === 5 || x.rounds === 10) &&
    (x.face === '10' || x.face === '11-13') &&
    typeof x.printedJokers === 'boolean' &&
    typeof x.cutJoker === 'boolean' &&
    typeof x.wrongShowOthersScore === 'boolean'
  );
}

export type LCEvent =
  | {
      type: 'turn';
      seat: Seat;
      discarded: Card[];
      pickedFrom: 'deck' | 'discard';
      /** Only set when pickedFrom === 'discard' (face-up public card). Never leaks closed deck cards. */
      pickedCard: Card | null;
    }
  | {
      type: 'show';
      seat: Seat;
      wrongShow: boolean;
      callerTotal: number;
    };

export interface LCRoundResult {
  caller: Seat;
  wrongShow: boolean;
  handTotals: number[];
  roundPoints: number[];
}

/** Facts for the results screen. */
export interface LCStats {
  /** Penalty points per seat, at the start and after every round. */
  history: number[][];
  roundsWon: number[];
  wrongShows: number[];
  lightest: { seat: Seat; total: number; round: number } | null;
}

export type LCPhase = 'play' | 'roundOver' | 'over';
export type LCSubPhase = 'discard' | 'pick';

export interface LCState {
  names: string[];
  /** Bot level per seat, null for a person. */
  bots: (BotLevel | null)[];
  stats: LCStats;
  /** This round was dealt again because nobody could show for too long. */
  redealt: boolean;
  settings: LCSettings;
  hands: Card[][];
  deck: Card[];
  /** Cards discarded by the previous player; current player may pick one of these. */
  prevDiscard: Card[];
  /** Cards just discarded by the current player while in 'pick' sub-phase. */
  currentDiscard: Card[];
  /** Buried discard history; reshuffled into deck when deck runs out. */
  discardPile: Card[];
  /** Face-up cut joker card for this round (null if cutJoker setting is off). */
  cutJoker: Card | null;
  /** Public memory: cards each seat visibly picked from prevDiscard and still holds. */
  knownInHand: Card[][];
  scores: number[];
  eliminated: boolean[];
  turnsPlayed: number[];
  round: number;
  dealer: Seat;
  turn: Seat;
  phase: LCPhase;
  subPhase: LCSubPhase;
  last: LCEvent | null;
  roundResult: LCRoundResult | null;
  roundEndsAt: number;
  moves: number;
  rng: number;
}

export type LCAction =
  | { t: 'discard'; cards: Card[] }
  | { t: 'pickDeck' }
  | { t: 'pickDiscard'; card: Card }
  | { t: 'show' }
  | { t: 'next' }
  /** A knocked-out person, once only bots are left: play the match out at once. */
  | { t: 'skip' };

export interface LCView {
  names: string[];
  settings: LCSettings;
  hands: (Card[] | number)[];
  myTotal: number | null;
  deck: number;
  prevDiscard: Card[];
  currentDiscard: Card[];
  discardCount: number;
  cutJoker: Card | null;
  knownInHand: Card[][];
  scores: number[];
  eliminated: boolean[];
  turnsPlayed: number[];
  round: number;
  dealer: Seat;
  turn: Seat;
  phase: LCPhase;
  subPhase: LCSubPhase;
  last: LCEvent | null;
  roundResult: LCRoundResult | null;
  moves: number;
  redealt: boolean;
  /** Only bots are left in the match. */
  canSkip: boolean;
  /** Only once the match is over. */
  stats: LCStats | null;
}

export function cutRankOf(cutJoker: Card | null): string | null {
  return cutJoker && !isJoker(cutJoker) ? cutJoker[0]! : null;
}

export function isActiveJoker(card: Card, cutJoker: Card | null): boolean {
  if (isJoker(card)) return true;
  const r = cutRankOf(cutJoker);
  return r !== null && card[0] === r;
}

export function cardValue(card: Card, settings: LCSettings, cutJoker: Card | null): number {
  if (isActiveJoker(card, cutJoker)) return 0;
  const r = rankOf(card);
  if (r >= 11) return settings.face === '10' ? 10 : r;
  return r;
}

export function handValue(hand: readonly Card[], settings: LCSettings, cutJoker: Card | null): number {
  let sum = 0;
  for (const c of hand) sum += cardValue(c, settings, cutJoker);
  return sum;
}

/** Rank key for set matching: 'X' for printed jokers, else 'A'..'K'. */
export function rankKey(c: Card): string {
  return isJoker(c) ? 'X' : c[0]!;
}

export interface CanShowInput {
  phase: LCPhase;
  subPhase: LCSubPhase;
  turn: Seat;
  eliminated: readonly boolean[];
  turnsPlayed: readonly number[];
  hands: readonly (readonly Card[] | number)[];
  settings: LCSettings;
  cutJoker: Card | null;
}

export function canShow(s: CanShowInput, seat: Seat): boolean {
  if (s.phase !== 'play' || s.subPhase !== 'discard' || s.turn !== seat) return false;
  if (s.eliminated[seat]) return false;
  if ((s.turnsPlayed[seat] ?? 0) < 1) return false;
  const hand = s.hands[seat];
  if (!Array.isArray(hand)) return false;
  return handValue(hand, s.settings, s.cutJoker) <= s.settings.showLimit;
}

function nextActive(from: Seat, eliminated: readonly boolean[]): Seat {
  const n = eliminated.length;
  for (let off = 1; off <= n; off++) {
    const s = (from + off) % n;
    if (!eliminated[s]) return s;
  }
  return from;
}

type Match = Pick<LCState, 'names' | 'bots' | 'settings' | 'scores' | 'eliminated' | 'stats'>;

function dealRound(m: Match, dealer: Seat, round: number, moves: number, seed: number, redealt = false): LCState {
  const { names, bots, settings, scores, eliminated, stats } = m;
  const rng = makeRng(seed);
  const n = names.length;
  const decks = n >= 5 ? 2 : 1;
  const jokers = settings.printedJokers ? decks * 2 : 0;
  let deck = shuffledDeck(rng, { decks, jokers });
  const hands: Card[][] = Array.from({ length: n }, () => []);
  for (let i = 0; i < n; i++) {
    if (eliminated[i]) continue;
    const [dealt, rest] = draw(deck, settings.deal);
    hands[i] = dealt;
    deck = rest;
  }
  let cutJoker: Card | null = null;
  if (settings.cutJoker) {
    // Pick the topmost non-joker card so the cut joker rank is always a real rank A..K.
    for (let i = deck.length - 1; i >= 0; i--) {
      if (!isJoker(deck[i]!)) {
        cutJoker = deck[i]!;
        deck = [...deck.slice(0, i), ...deck.slice(i + 1)];
        break;
      }
    }
  }
  const turn = nextActive(dealer, eliminated);
  return {
    names,
    bots,
    stats,
    redealt,
    settings,
    hands,
    deck,
    prevDiscard: [],
    currentDiscard: [],
    discardPile: [],
    cutJoker,
    knownInHand: Array.from({ length: n }, () => []),
    scores: scores.slice(),
    eliminated: eliminated.slice(),
    turnsPlayed: Array.from({ length: n }, () => 0),
    round,
    dealer,
    turn,
    phase: 'play',
    subPhase: 'discard',
    last: null,
    roundResult: null,
    roundEndsAt: 0,
    moves,
    rng: rng.state(),
  };
}

export function init(players: PlayerInfo[], settings: LCSettings, seed: number): LCState {
  const rng = makeRng(seed);
  const n = players.length;
  const dealer = rng.int(n);
  const zeros = () => Array.from({ length: n }, () => 0);
  return dealRound(
    {
      names: players.map((p) => p.name),
      bots: players.map((p) => (p.kind === 'bot' ? (p.botLevel ?? 'normal') : null)),
      settings,
      scores: zeros(),
      eliminated: zeros().map(() => false),
      stats: { history: [zeros()], roundsWon: zeros(), wrongShows: zeros(), lightest: null },
    },
    dealer,
    1,
    0,
    rng.state(),
  );
}

export function discardCards(s: LCState, seat: Seat, cards: readonly Card[]): LCState | null {
  if (s.phase !== 'play' || s.subPhase !== 'discard' || s.turn !== seat || s.eliminated[seat]) return null;
  if (cards.length < 1) return null;
  const r = rankKey(cards[0]!);
  if (!cards.every((c) => rankKey(c) === r)) return null;
  const nextHand = removeCards(s.hands[seat]!, cards);
  if (nextHand === null) return null;

  const hands = s.hands.slice();
  hands[seat] = nextHand;

  // Remove any discarded cards from public memory of this seat's hand.
  const knownInHand = s.knownInHand.map((k) => k.slice());
  for (const c of cards) {
    const idx = knownInHand[seat]!.indexOf(c);
    if (idx >= 0) knownInHand[seat]!.splice(idx, 1);
  }

  return {
    ...s,
    hands,
    knownInHand,
    currentDiscard: cards.slice(),
    subPhase: 'pick',
    moves: s.moves + 1,
  };
}

/** Turns (all players together) after which a round is redealt without scoring. */
export const MAX_ROUND_TURNS = 150;

function finishPick(
  s: LCState,
  seat: Seat,
  picked: Card,
  pickedFrom: 'deck' | 'discard',
  deck: Card[],
  discardPile: Card[],
  remainingPrev: Card[],
  rngState: number,
): LCState {
  const hands = s.hands.slice();
  hands[seat] = [...hands[seat]!, picked];

  const knownInHand = s.knownInHand.map((k) => k.slice());
  if (pickedFrom === 'discard') knownInHand[seat]!.push(picked);

  const nextDiscardPile = [...discardPile, ...remainingPrev];
  const turnsPlayed = s.turnsPlayed.slice();
  turnsPlayed[seat] = (turnsPlayed[seat] ?? 0) + 1;

  // Safety valve: a round that drags on (players trading the same cards) is redealt by the same dealer, no points.
  if (turnsPlayed.reduce((a, b) => a + b, 0) > MAX_ROUND_TURNS) {
    return dealRound(s, s.dealer, s.round, s.moves + 1, rngState, true);
  }
  const nextTurn = nextActive(seat, s.eliminated);
  return {
    ...s,
    hands,
    deck,
    prevDiscard: s.currentDiscard.slice(),
    currentDiscard: [],
    discardPile: nextDiscardPile,
    knownInHand,
    turnsPlayed,
    turn: nextTurn,
    subPhase: 'discard',
    last: {
      type: 'turn',
      seat,
      discarded: s.currentDiscard.slice(),
      pickedFrom,
      pickedCard: pickedFrom === 'discard' ? picked : null,
    },
    moves: s.moves + 1,
    rng: rngState,
  };
}

export function pickFromDeck(s: LCState, seat: Seat): LCState | null {
  if (s.phase !== 'play' || s.subPhase !== 'pick' || s.turn !== seat || s.eliminated[seat]) return null;
  let deck = s.deck;
  let discardPile = s.discardPile;
  let rngState = s.rng;

  if (deck.length === 0) {
    if (discardPile.length === 0) return null;
    const rng = makeRng(s.rng);
    deck = shuffledDeckFrom(discardPile, rng);
    discardPile = [];
    rngState = rng.state();
  }

  const [drawn, rest] = draw(deck, 1);
  if (drawn.length !== 1) return null;
  return finishPick(s, seat, drawn[0]!, 'deck', rest, discardPile, s.prevDiscard, rngState);
}

function shuffledDeckFrom(cards: readonly Card[], rng: ReturnType<typeof makeRng>): Card[] {
  const out = cards.slice();
  for (let i = out.length - 1; i > 0; i--) {
    const j = rng.int(i + 1);
    [out[i], out[j]] = [out[j]!, out[i]!];
  }
  return out;
}

export function pickFromDiscard(s: LCState, seat: Seat, card: Card): LCState | null {
  if (s.phase !== 'play' || s.subPhase !== 'pick' || s.turn !== seat || s.eliminated[seat]) return null;
  const remainingPrev = removeCards(s.prevDiscard, [card]);
  if (remainingPrev === null) return null;
  return finishPick(s, seat, card, 'discard', s.deck, s.discardPile, remainingPrev, s.rng);
}

export function callShow(s: LCState, seat: Seat, now: number): LCState | null {
  if (!canShow(s, seat)) return null;
  const n = s.hands.length;
  const handTotals = s.hands.map((h, i) => (s.eliminated[i] ? 0 : handValue(h, s.settings, s.cutJoker)));
  const callerTotal = handTotals[seat]!;
  let wrongShow = false;
  for (let i = 0; i < n; i++) {
    if (i !== seat && !s.eliminated[i] && handTotals[i]! <= callerTotal) {
      wrongShow = true;
      break;
    }
  }

  const roundPoints = Array.from({ length: n }, () => 0);
  if (wrongShow) {
    roundPoints[seat] = s.settings.penalty;
    if (s.settings.wrongShowOthersScore) {
      for (let i = 0; i < n; i++) {
        if (i !== seat && !s.eliminated[i]) roundPoints[i] = handTotals[i]!;
      }
    }
  } else {
    for (let i = 0; i < n; i++) {
      if (i !== seat && !s.eliminated[i]) roundPoints[i] = handTotals[i]!;
    }
  }

  const scores = s.scores.map((sc, i) => sc + roundPoints[i]!);
  const elimLimit = s.settings.elim;
  const eliminated = s.eliminated.map((e, i) => e || (elimLimit !== 'off' && scores[i]! >= elimLimit));

  const alive = eliminated.filter((e) => !e).length;
  const over = elimLimit !== 'off' ? alive <= 1 : s.round >= s.settings.rounds;

  const bump = (list: number[], yes: boolean) => list.map((c, i) => c + (yes && i === seat ? 1 : 0));
  const st = s.stats;
  const stats: LCStats = {
    history: [...(st.history.length >= 400 ? st.history.filter((_, i) => i % 2 === 0) : st.history), scores],
    roundsWon: bump(st.roundsWon, !wrongShow),
    wrongShows: bump(st.wrongShows, wrongShow),
    lightest: !wrongShow && (!st.lightest || callerTotal < st.lightest.total) ? { seat, total: callerTotal, round: s.round } : st.lightest,
  };

  return {
    ...s,
    stats,
    scores,
    eliminated,
    phase: over ? 'over' : 'roundOver',
    last: { type: 'show', seat, wrongShow, callerTotal },
    roundResult: { caller: seat, wrongShow, handTotals, roundPoints },
    roundEndsAt: over ? 0 : now + (onlyBotsLeft(s) ? FAST_ROUND_OVER_MS : ROUND_OVER_MS),
    moves: s.moves + 1,
  };
}

/** People took part, but all of them are out. */
function onlyBotsLeft(s: Pick<LCState, 'bots' | 'eliminated'>): boolean {
  return s.bots.some((b) => b === null) && s.bots.every((b, i) => b !== null || s.eliminated[i]!);
}

/** The bots play the rest of the match among themselves. */
function playOut(s: LCState, now: number): LCState | null {
  if (s.phase === 'over' || !onlyBotsLeft(s)) return null;
  const rng = makeRng(s.rng);
  let cur = s;
  for (let i = 0; i < 20000 && cur.phase !== 'over'; i++) {
    const a = cur.phase === 'roundOver' ? null : botMove(cur, cur.turn, cur.bots[cur.turn] ?? 'normal', rng);
    const next = cur.phase === 'roundOver' ? nextRound(cur) : a && apply(cur, cur.turn, a, now);
    if (!next) return null;
    cur = next;
  }
  return cur.phase === 'over' ? cur : null;
}

export function nextRound(s: LCState): LCState | null {
  if (s.phase !== 'roundOver') return null;
  const nextDealer = nextActive(s.dealer, s.eliminated);
  return dealRound(s, nextDealer, s.round + 1, s.moves + 1, s.rng);
}

export function apply(s: LCState, seat: Seat, a: LCAction, now: number): LCState | null {
  if (seat < 0 || seat >= s.hands.length) return null;
  switch (a.t) {
    case 'discard':
      return discardCards(s, seat, a.cards);
    case 'pickDeck':
      return pickFromDeck(s, seat);
    case 'pickDiscard':
      return pickFromDiscard(s, seat, a.card);
    case 'show':
      return callShow(s, seat, now);
    case 'next':
      return nextRound(s);
    case 'skip':
      return playOut(s, now);
  }
}

export function tick(s: LCState, now: number): LCState | null {
  if (s.phase === 'roundOver' && now >= s.roundEndsAt) return nextRound(s);
  return null;
}

export function view(s: LCState, seat: Seat | null): LCView {
  const revealAll = seat === null || s.phase === 'roundOver' || s.phase === 'over';
  const myHand = seat !== null && seat >= 0 && seat < s.hands.length ? s.hands[seat]! : null;
  const myTotal = myHand && !s.eliminated[seat!] ? handValue(myHand, s.settings, s.cutJoker) : null;
  return {
    names: s.names.slice(),
    settings: { ...s.settings },
    hands: s.hands.map((h, i) => (revealAll || i === seat ? h.slice() : h.length)),
    myTotal,
    deck: s.deck.length,
    prevDiscard: s.prevDiscard.slice(),
    currentDiscard: s.currentDiscard.slice(),
    discardCount: s.discardPile.length,
    cutJoker: s.cutJoker,
    knownInHand: s.knownInHand.map((k) => k.slice()),
    scores: s.scores.slice(),
    eliminated: s.eliminated.slice(),
    turnsPlayed: s.turnsPlayed.slice(),
    round: s.round,
    dealer: s.dealer,
    turn: s.turn,
    phase: s.phase,
    subPhase: s.subPhase,
    last: s.last,
    roundResult: s.roundResult,
    moves: s.moves,
    redealt: s.redealt,
    canSkip: s.phase !== 'over' && onlyBotsLeft(s),
    stats: s.phase === 'over' ? s.stats : null,
  };
}

export function parseAction(x: unknown): LCAction | null {
  if (!isObj(x) || typeof x.t !== 'string') return null;
  switch (x.t) {
    case 'discard': {
      const cards = parseCards(x.cards, 12);
      if (!cards || cards.length < 1) return null;
      return { t: 'discard', cards };
    }
    case 'pickDeck':
      return { t: 'pickDeck' };
    case 'pickDiscard':
      if (!isCard(x.card)) return null;
      return { t: 'pickDiscard', card: x.card };
    case 'show':
      return { t: 'show' };
    case 'next':
      return { t: 'next' };
    case 'skip':
      return { t: 'skip' };
    default:
      return null;
  }
}

function isValidStats(x: unknown, n: number): x is LCStats {
  if (!isObj(x) || !Array.isArray(x.history) || x.history.length > 1000 || !x.history.every((r) => isIntArray(r, n, 0, 1e6))) return false;
  if (!isIntArray(x.roundsWon, n, 0, 1e5) || !isIntArray(x.wrongShows, n, 0, 1e5)) return false;
  const l = x.lightest;
  return l === null || (isObj(l) && isInt(l.seat, 0, n - 1) && isInt(l.total, 0, 1e4) && isInt(l.round, 1, 1e6));
}

export function parseView(x: unknown): LCView | null {
  if (!isObj(x)) return null;
  const {
    names,
    settings,
    hands,
    myTotal,
    deck,
    prevDiscard,
    currentDiscard,
    discardCount,
    cutJoker,
    knownInHand,
    scores,
    eliminated,
    turnsPlayed,
    round,
    dealer,
    turn,
    phase,
    subPhase,
    last,
    roundResult,
    moves,
  } = x;

  if (!Array.isArray(hands) || hands.length < 2 || hands.length > 6) return null;
  const n = hands.length;
  const maxCards = (n >= 5 ? 2 : 1) * 54;

  if (!isExactSettings(settings)) return null;
  if (!Array.isArray(names) || names.length !== n || !names.every((s) => typeof s === 'string' && s.length <= 40)) return null;
  if (!hands.every((h) => isInt(h, 0, maxCards) || parseCards(h, maxCards) !== null)) return null;
  if (myTotal !== null && !isInt(myTotal, 0, maxCards * 13)) return null;
  if (!isInt(deck, 0, maxCards) || !isInt(discardCount, 0, maxCards)) return null;
  if (parseCards(prevDiscard, maxCards) === null || parseCards(currentDiscard, maxCards) === null) return null;
  if (cutJoker !== null && !isCard(cutJoker)) return null;
  if (!Array.isArray(knownInHand) || knownInHand.length !== n || !knownInHand.every((k) => parseCards(k, maxCards) !== null)) return null;
  if (!Array.isArray(scores) || scores.length !== n || !scores.every((sc) => isInt(sc, 0, 1e6))) return null;
  if (!Array.isArray(eliminated) || eliminated.length !== n || !eliminated.every((e) => typeof e === 'boolean')) return null;
  if (!Array.isArray(turnsPlayed) || turnsPlayed.length !== n || !turnsPlayed.every((tp) => isInt(tp, 0, 1e6))) return null;
  if (!isInt(round, 1, 1e6) || !isInt(dealer, 0, n - 1) || !isInt(turn, 0, n - 1) || !isInt(moves, 0, 1e6)) return null;
  if (phase !== 'play' && phase !== 'roundOver' && phase !== 'over') return null;
  if (subPhase !== 'discard' && subPhase !== 'pick') return null;

  if (last !== null) {
    if (!isObj(last)) return null;
    if (last.type === 'turn') {
      if (!isInt(last.seat, 0, n - 1)) return null;
      if (parseCards(last.discarded, maxCards) === null) return null;
      if (last.pickedFrom !== 'deck' && last.pickedFrom !== 'discard') return null;
      if (last.pickedCard !== null && !isCard(last.pickedCard)) return null;
    } else if (last.type === 'show') {
      if (!isInt(last.seat, 0, n - 1) || typeof last.wrongShow !== 'boolean' || !isInt(last.callerTotal, 0, maxCards * 13)) return null;
    } else {
      return null;
    }
  }

  if (roundResult !== null) {
    if (!isObj(roundResult)) return null;
    if (!isInt(roundResult.caller, 0, n - 1) || typeof roundResult.wrongShow !== 'boolean') return null;
    if (!Array.isArray(roundResult.handTotals) || roundResult.handTotals.length !== n || !roundResult.handTotals.every((t) => isInt(t, 0, maxCards * 13)))
      return null;
    if (!Array.isArray(roundResult.roundPoints) || roundResult.roundPoints.length !== n || !roundResult.roundPoints.every((p) => isInt(p, 0, 1e6)))
      return null;
  }

  if (typeof x.redealt !== 'boolean' || typeof x.canSkip !== 'boolean') return null;
  if (x.stats !== null && !isValidStats(x.stats, n)) return null;

  return x as unknown as LCView;
}

export function winnersOf(v: Pick<LCView, 'settings' | 'scores' | 'eliminated'>): Seat[] {
  const n = v.scores.length;
  const seats = Array.from({ length: n }, (_, i) => i);
  if (v.settings.elim !== 'off') {
    const alive = seats.filter((i) => !v.eliminated[i]);
    if (alive.length > 0) {
      const best = Math.min(...alive.map((i) => v.scores[i]!));
      return alive.length === 1 ? alive : alive.filter((i) => v.scores[i] === best);
    }
  }
  const best = Math.min(...v.scores);
  return seats.filter((i) => v.scores[i] === best);
}

export function summary(v: LCView): ViewSummary {
  const n = v.names.length;
  const scores = v.scores.map((sc, i) => (v.eliminated[i] ? `${sc} (out)` : sc));

  let status: string;
  const who = v.names[v.turn] ?? 'Player';
  if (v.roundResult && v.phase !== 'play') {
    // The table weighs the hands one by one: the title bar must not give the result away.
    status = `${v.names[v.roundResult.caller] ?? 'Player'} calls Show`;
  } else if (v.subPhase === 'pick') status = `${who} throws ${v.currentDiscard.map(cardLabel).join(' ')}`;
  else if (v.last?.type === 'turn') status = `${v.names[v.last.seat]} took ${v.last.pickedCard ? cardLabel(v.last.pickedCard) : 'a card from the deck'}`;
  else status = v.redealt ? 'Nobody could show for a long time, so the cards were dealt again' : `Round ${v.round}: ${who} begins`;

  if (v.phase === 'over') {
    const winners = winnersOf(v);
    const wNames = winners.map((w) => v.names[w]).join(' & ');
    const wScore = v.scores[winners[0]!] ?? 0;
    return {
      toAct: [],
      scores,
      status,
      outcome: {
        winners,
        text: `${wNames} ${winners.length > 1 ? 'tie' : 'wins'} with ${wScore} ${wScore === 1 ? 'point' : 'points'}`,
      },
      // Let the last hands be weighed before the results open.
      lingerMs: 1800 + 700 * v.names.length,
    };
  }

  if (v.phase === 'roundOver') {
    return {
      toAct: Array.from({ length: n }, (_, i) => i),
      scores,
      status,
      outcome: null,
      quiet: true,
    };
  }

  if (v.canSkip) {
    // Only bots play on. The people who are out may skip to the result: no turn limit, no "Your turn!".
    return { toAct: [v.turn, ...v.eliminated.flatMap((e, i) => (e ? [i] : []))], turnSeat: v.turn, scores, status, outcome: null, quiet: true };
  }

  return {
    toAct: [v.turn],
    scores,
    status,
    outcome: null,
    lingerMs: 1100, // see the card you picked up
  };
}

export const engine: GameEngine<LCState, LCAction, LCView, LCSettings> = {
  init: (players, settings, seed) => init(players, settings, seed),
  parseAction,
  apply,
  tick,
  view,
  parseView,
  summary,
  bot: botMove,
  botDelayMs: 650,
};
