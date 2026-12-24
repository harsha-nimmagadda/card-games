/**
 * Bluff (Cheat / I Doubt It) — pure, deterministic engine.
 * Players take turns placing 1–4 (or 1–8 with 2 decks) cards face down and claiming a rank.
 * Anyone else can call "Bluff!" during the challenge window until the next player acts or time runs out.
 */
import { RANKS, isJoker, parseCards, removeCards, shuffledDeck, type Card } from '../../cards/deck';
import { makeRng } from '../rng';
import type { GameEngine, PlayerInfo, Seat, ViewSummary } from '../types';
import { clampInt, isInt, isObj, pick } from '../util';
import { botMove } from './bot';

export interface BluffSettings {
  /** 'auto' = 1 deck for 3–4 players, 2 decks for 5–6 players. */
  decks: 'auto' | 1 | 2;
  /** Challenge window duration in seconds. */
  challengeWindow: 5 | 6 | 8 | 12;
}

export const DEFAULT_SETTINGS: BluffSettings = {
  decks: 'auto',
  challengeWindow: 6,
};

export function parseSettings(x: unknown): BluffSettings {
  const o = isObj(x) ? x : {};
  const decks: 'auto' | 1 | 2 = o.decks === 1 || o.decks === 2 ? o.decks : 'auto';
  const n = clampInt(o.challengeWindow, 5, 12, 6);
  const cw = n <= 5 ? 5 : n < 8 ? 6 : n < 12 ? 8 : 12;
  return { decks, challengeWindow: cw };
}

/** The revealed cards lie open this long before the next round starts. */
export const REVEAL_MS = 2900;
export const REVEAL_CARD_MS = 260;

/** Facts for the results screen, one number per seat. */
export interface BluffStats {
  /** Plays, and how many of them were not what was said. */
  plays: number[];
  lies: number[];
  /** Lies that were caught. */
  caught: number[];
  /** Calls made, and how many of them were right. */
  calls: number[];
  right: number[];
}

/** One line of the case log: what everybody at the table has seen. */
export interface BluffClaim {
  seat: Seat;
  count: number;
  rank: string;
  /** null = nobody called it. */
  caller: Seat | null;
  wasBluff: boolean | null;
}
/** The log only goes back this far. */
export const LOG_MAX = 8;

export interface BluffPlay {
  seat: Seat;
  cards: Card[];
  rank: string;
}

export interface BluffLastPlay {
  seat: Seat;
  count: number;
  rank: string;
}

export interface BluffReveal {
  caller: Seat;
  accused: Seat;
  rank: string;
  cards: Card[];
  wasBluff: boolean;
  loser: Seat;
  pileSize: number;
}

export interface BluffEvent {
  t: 'play' | 'pass' | 'call' | 'discard' | 'timeout';
  seat: Seat;
  took?: number;
  finishedSeat?: Seat;
}

/** Publicly observable card memory used by hard bots (never exposes unrevealed hands/pile). */
export interface KnownHandMemory {
  /** Cards publicly revealed and picked up by this seat. */
  cards: Card[];
  /** Number of cards this seat has played face-down since the last reveal pickup. */
  playedSince: number;
}

export interface BluffState {
  names: string[];
  hasHuman: boolean[];
  decks: 1 | 2;
  maxPlay: 4 | 8;
  windowMs: number;
  hands: Card[][];
  pile: Card[];
  discarded: number;
  declaredRank: string | null;
  lastPlay: BluffPlay | null;
  reveal: BluffReveal | null;
  turn: Seat;
  passed: Seat[];
  windowOpen: boolean;
  windowStart: number;
  windowUntil: number;
  windowSeq: number;
  /** After a call: everybody looks at the cards until then. 0 = no pause. */
  restUntil: number;
  /** Seats that let the open claim pass. */
  accepted: Seat[];
  stats: BluffStats;
  log: BluffClaim[];
  finished: Seat[];
  /** Per-seat memory of cards that seat itself played into the current pile (disjoint from its hand). */
  ownPileCards: Card[][];
  /** Public memory of revealed cards picked up by each seat (safe for all seats to know). */
  publicKnown: KnownHandMemory[];
  lastEvent: BluffEvent | null;
  moves: number;
  over: boolean;
  rng: number;
}

export type BluffAction =
  | { t: 'play'; cards: Card[]; rank?: string }
  | { t: 'pass' }
  | { t: 'call' }
  /** Let the open claim pass. */
  | { t: 'accept' };

export interface BluffView {
  names: string[];
  hands: (Card[] | number)[];
  pile: number;
  discarded: number;
  declaredRank: string | null;
  lastPlay: BluffLastPlay | null;
  reveal: BluffReveal | null;
  turn: Seat;
  passed: Seat[];
  window: {
    open: boolean;
    callers: Seat[];
    /** Of those, who let the claim pass. */
    accepted: Seat[];
    limitMs: number;
    seq: number;
  };
  finished: Seat[];
  maxPlay: 4 | 8;
  decks: 1 | 2;
  moves: number;
  lastEvent: BluffEvent | null;
  over: boolean;
  /** The revealed cards are being looked at: nobody can act. */
  resting: boolean;
  log: BluffClaim[];
  /** Only once the match is over. */
  stats: BluffStats | null;
}

export const isRank = (x: unknown): x is string => typeof x === 'string' && x.length === 1 && RANKS.includes(x);

const RANK_WORD: Record<string, string> = {
  A: 'Ace', '2': '2', '3': '3', '4': '4', '5': '5', '6': '6', '7': '7', '8': '8', '9': '9', T: '10', J: 'Jack', Q: 'Queen', K: 'King',
};

export function rankWord(rank: string, count = 1): string {
  const w = RANK_WORD[rank] ?? rank;
  if (count === 1) return w;
  return `${w}s`;
}

export function ordinal(place: number): string {
  if (place === 1) return '1st';
  if (place === 2) return '2nd';
  if (place === 3) return '3rd';
  return `${place}th`;
}

const zeros = (n: number): number[] => Array.from({ length: n }, () => 0);
const plus = (xs: number[], seat: Seat, by = 1): number[] => xs.map((x, i) => (i === seat ? x + by : x));

function nextActiveSeat(n: number, finished: readonly Seat[], hands: readonly Card[][], after: Seat, requireCards = true): Seat {
  for (let offset = 1; offset <= n; offset++) {
    const s = (after + offset) % n;
    if (!finished.includes(s) && (!requireCards || hands[s]!.length > 0)) return s;
  }
  return after;
}

function eligibleCallers(s: Pick<BluffState, 'names' | 'finished' | 'lastPlay' | 'turn' | 'windowOpen'>): Seat[] {
  if (!s.windowOpen || !s.lastPlay) return [];
  const n = s.names.length;
  const out: Seat[] = [];
  // Order starting from `turn` clockwise so pass-and-play picks the next player in turn first.
  for (let offset = 0; offset < n; offset++) {
    const seat = (s.turn + offset) % n;
    if (seat !== s.lastPlay.seat && !s.finished.includes(seat)) out.push(seat);
  }
  return out;
}

function activeSeats(n: number, finished: readonly Seat[]): Seat[] {
  const out: Seat[] = [];
  for (let i = 0; i < n; i++) if (!finished.includes(i)) out.push(i);
  return out;
}

/** Settle a pending finish if `seat` has 0 cards left; also end the match if <= 1 active player remains. */
function settleFinish(
  hands: readonly Card[][],
  finished: Seat[],
  candidate: Seat | null,
): { finished: Seat[]; finishedSeat?: Seat; over: boolean } {
  let finishedSeat: Seat | undefined;
  const n = hands.length;
  if (candidate !== null && !finished.includes(candidate) && hands[candidate]!.length === 0) {
    finished = [...finished, candidate];
    finishedSeat = candidate;
  }
  const remaining = activeSeats(n, finished);
  if (remaining.length <= 1) {
    if (remaining.length === 1) finished = [...finished, remaining[0]!];
    return { finished, finishedSeat, over: true };
  }
  return { finished, finishedSeat, over: false };
}

export function init(players: PlayerInfo[], st: BluffSettings, seed: number, _now = 0): BluffState {
  const rng = makeRng(seed);
  const n = players.length;
  const decks: 1 | 2 = st.decks === 'auto' ? (n <= 4 ? 1 : 2) : st.decks;
  const deck = shuffledDeck(rng, { decks });
  const hands: Card[][] = Array.from({ length: n }, () => []);
  const start = rng.int(n);
  // Deal all cards round-robin as evenly as possible.
  for (let i = 0; i < deck.length; i++) {
    hands[(start + i) % n]!.push(deck[i]!);
  }
  return {
    names: players.map((p) => p.name),
    hasHuman: players.map((p) => p.kind === 'human'),
    decks,
    maxPlay: decks === 2 ? 8 : 4,
    windowMs: st.challengeWindow * 1000,
    hands,
    pile: [],
    discarded: 0,
    declaredRank: null,
    lastPlay: null,
    reveal: null,
    turn: start,
    passed: [],
    windowOpen: false,
    windowStart: 0,
    windowUntil: 0,
    windowSeq: 0,
    restUntil: 0,
    accepted: [],
    stats: { plays: zeros(n), lies: zeros(n), caught: zeros(n), calls: zeros(n), right: zeros(n) },
    log: [],
    finished: [],
    ownPileCards: Array.from({ length: n }, () => []),
    publicKnown: Array.from({ length: n }, () => ({ cards: [], playedSince: 0 })),
    lastEvent: null,
    moves: 0,
    over: false,
    rng: rng.state(),
  };
}

export function playCards(s: BluffState, seat: Seat, cards: Card[], rank: string | undefined, now: number): BluffState | null {
  if (s.over || s.restUntil > 0 || seat !== s.turn || s.finished.includes(seat)) return null;
  if (cards.length < 1 || cards.length > s.maxPlay || cards.some(isJoker)) return null;

  const declared = s.declaredRank === null ? rank : s.declaredRank;
  if (!isRank(declared)) return null;
  if (s.declaredRank !== null && rank !== undefined && rank !== s.declaredRank) return null;

  const newHand = removeCards(s.hands[seat]!, cards);
  if (newHand === null) return null;

  // If a previous play's challenge window was open, `turn` acting means that previous play survived!
  let finished = s.finished.slice();
  if (s.windowOpen && s.lastPlay) {
    const res = settleFinish(s.hands, finished, s.lastPlay.seat);
    finished = res.finished;
    if (res.over) {
      // Only two were left and the other one's last cards stood: `seat` is last, and its own play does not count any more.
      return {
        ...s,
        finished,
        windowOpen: false,
        lastEvent: { t: 'timeout', seat: s.lastPlay.seat, finishedSeat: res.finishedSeat },
        moves: s.moves + 1,
        over: true,
      };
    }
  }

  const hands = s.hands.slice();
  hands[seat] = newHand;

  const ownPileCards = s.ownPileCards.map((c) => c.slice());
  ownPileCards[seat]!.push(...cards);

  const publicKnown = s.publicKnown.map((m) => ({ cards: m.cards.slice(), playedSince: m.playedSince }));
  if (publicKnown[seat]!.cards.length > 0) {
    publicKnown[seat]!.playedSince += cards.length;
    if (publicKnown[seat]!.playedSince >= publicKnown[seat]!.cards.length) {
      publicKnown[seat] = { cards: [], playedSince: 0 };
    }
  }

  const pile = [...s.pile, ...cards];
  const n = s.names.length;
  const nextTurn = nextActiveSeat(n, finished, hands, seat, true);

  return {
    ...s,
    hands,
    pile,
    declaredRank: declared,
    lastPlay: { seat, cards: cards.slice(), rank: declared },
    reveal: null,
    turn: nextTurn,
    passed: [],
    windowOpen: true,
    windowStart: now,
    windowUntil: now + s.windowMs,
    windowSeq: s.windowSeq + 1,
    accepted: [],
    finished,
    ownPileCards,
    publicKnown,
    stats: { ...s.stats, plays: plus(s.stats.plays, seat), lies: plus(s.stats.lies, seat, cards.some((c) => c[0] !== declared) ? 1 : 0) },
    log: [...s.log, { seat, count: cards.length, rank: declared, caller: null, wasBluff: null }].slice(-LOG_MAX),
    lastEvent: { t: 'play', seat },
    moves: s.moves + 1,
  };
}

export function passTurn(s: BluffState, seat: Seat): BluffState | null {
  if (s.over || s.restUntil > 0 || seat !== s.turn || s.finished.includes(seat)) return null;
  if (s.declaredRank === null || !s.lastPlay) return null; // cannot pass when starting a round

  const n = s.names.length;
  let finished = s.finished.slice();
  let finishedSeat: Seat | undefined;

  // Acting as `turn` closes any open challenge window: the last play survived.
  if (s.windowOpen) {
    const res = settleFinish(s.hands, finished, s.lastPlay.seat);
    finished = res.finished;
    finishedSeat = res.finishedSeat;
    if (res.over) {
      return {
        ...s,
        finished,
        windowOpen: false,
        lastEvent: { t: 'pass', seat, finishedSeat },
        moves: s.moves + 1,
        over: true,
      };
    }
  }

  const passed = s.passed.includes(seat) ? s.passed.slice() : [...s.passed, seat];
  // Check if all other active players (excluding lastPlay.seat) have passed in a row.
  const others = activeSeats(n, finished).filter((i) => i !== s.lastPlay!.seat);
  const allPassed = others.every((i) => passed.includes(i));

  if (allPassed) {
    const starter = !finished.includes(s.lastPlay.seat)
      ? s.lastPlay.seat
      : nextActiveSeat(n, finished, s.hands, s.lastPlay.seat, true);
    return {
      ...s,
      pile: [],
      discarded: s.discarded + s.pile.length,
      declaredRank: null,
      lastPlay: null,
      turn: starter,
      passed: [],
      windowOpen: false,
      finished,
      ownPileCards: Array.from({ length: n }, () => []),
      lastEvent: { t: 'discard', seat, finishedSeat },
      moves: s.moves + 1,
    };
  }

  const nextTurn = nextActiveSeat(n, finished, s.hands, seat, true);
  return {
    ...s,
    turn: nextTurn,
    passed,
    windowOpen: false,
    finished,
    lastEvent: { t: 'pass', seat, finishedSeat },
    moves: s.moves + 1,
  };
}

export function callBluff(s: BluffState, caller: Seat, now = 0): BluffState | null {
  if (s.over || !s.windowOpen || !s.lastPlay) return null;
  if (s.finished.includes(caller) || caller === s.lastPlay.seat) return null;

  const n = s.names.length;
  const accused = s.lastPlay.seat;
  const rank = s.lastPlay.rank;
  const revealed = s.lastPlay.cards.slice();
  const wasBluff = revealed.some((c) => c[0] !== rank);
  const loser = wasBluff ? accused : caller;
  const winner = wasBluff ? caller : accused;
  const pileSize = s.pile.length;

  const hands = s.hands.map((h) => h.slice());
  hands[loser]!.push(...s.pile);

  // Update public memory: loser picked up `revealed` cards (other pile cards remain unrevealed).
  const publicKnown = s.publicKnown.map((m) => ({ cards: m.cards.slice(), playedSince: m.playedSince }));
  // Only add revealed cards that match or don't match — caller & everyone saw them go into loser's hand.
  publicKnown[loser] = {
    cards: publicKnown[loser]!.playedSince === 0 ? [...publicKnown[loser]!.cards, ...revealed] : [...revealed],
    playedSince: 0,
  };

  // If `!wasBluff`, `accused` might have 0 cards left and now officially finishes!
  const res = settleFinish(hands, s.finished.slice(), !wasBluff ? accused : null);
  const finished = res.finished;
  const over = res.over;
  const nextStarter = over
    ? winner
    : !finished.includes(winner)
      ? winner
      : nextActiveSeat(n, finished, hands, winner, true);

  return {
    ...s,
    hands,
    pile: [],
    declaredRank: null,
    lastPlay: null,
    reveal: {
      caller,
      accused,
      rank,
      cards: revealed,
      wasBluff,
      loser,
      pileSize,
    },
    turn: nextStarter,
    passed: [],
    windowOpen: false,
    finished,
    ownPileCards: Array.from({ length: n }, () => []),
    publicKnown,
    restUntil: over ? 0 : now + REVEAL_MS + REVEAL_CARD_MS * revealed.length,
    stats: {
      ...s.stats,
      caught: plus(s.stats.caught, accused, wasBluff ? 1 : 0),
      calls: plus(s.stats.calls, caller),
      right: plus(s.stats.right, caller, wasBluff ? 1 : 0),
    },
    log: [...s.log.slice(0, -1), { seat: accused, count: revealed.length, rank, caller, wasBluff }],
    lastEvent: { t: 'call', seat: caller, took: pileSize, finishedSeat: res.finishedSeat },
    moves: s.moves + 1,
    over,
  };
}

/** The claim stands: whoever made it may be out of cards, and the next player goes on. */
function closeWindow(s: BluffState): BluffState | null {
  if (s.over || !s.windowOpen || !s.lastPlay) return null;
  const { finished, finishedSeat, over } = settleFinish(s.hands, s.finished.slice(), s.lastPlay.seat);
  const turn = over || !finished.includes(s.turn) ? s.turn : nextActiveSeat(s.names.length, finished, s.hands, s.turn, true);
  return { ...s, turn, windowOpen: false, finished, lastEvent: { t: 'timeout', seat: s.lastPlay.seat, finishedSeat }, moves: s.moves + 1, over };
}

/** `seat` lets the claim pass. Once everybody who could call has done so, it stands at once. */
export function acceptClaim(s: BluffState, seat: Seat): BluffState | null {
  const callers = eligibleCallers(s);
  if (!callers.includes(seat) || s.accepted.includes(seat)) return null;
  const accepted = [...s.accepted, seat];
  return callers.every((c) => accepted.includes(c)) ? closeWindow(s) : { ...s, accepted, moves: s.moves + 1 };
}

export function tick(s: BluffState, now: number): BluffState | null {
  if (s.restUntil > 0) return now < s.restUntil ? null : { ...s, restUntil: 0, moves: s.moves + 1 };
  return now < s.windowUntil ? null : closeWindow(s);
}

/** Once every person is out of cards, nobody has to watch the bots play for the last places: fewest cards goes first. */
export function stopWithoutPeople(s: BluffState | null): BluffState | null {
  if (!s || s.over || !s.hasHuman.some((h, i) => h && s.finished.includes(i)) || s.hasHuman.some((h, i) => h && !s.finished.includes(i))) return s;
  const rest = activeSeats(s.names.length, s.finished).sort((a, b) => s.hands[a]!.length - s.hands[b]!.length);
  return { ...s, finished: [...s.finished, ...rest], windowOpen: false, restUntil: 0, over: true };
}

export function view(s: BluffState, seat: Seat | null): BluffView {
  return {
    names: s.names,
    hands: s.hands.map((h, i) => (seat === null || seat === i || s.over ? h.slice() : h.length)),
    pile: s.pile.length,
    discarded: s.discarded,
    declaredRank: s.declaredRank,
    lastPlay: s.lastPlay ? { seat: s.lastPlay.seat, count: s.lastPlay.cards.length, rank: s.lastPlay.rank } : null,
    reveal: s.reveal ? { ...s.reveal, cards: s.reveal.cards.slice() } : null,
    turn: s.turn,
    passed: s.passed.slice(),
    window: {
      open: s.windowOpen,
      callers: eligibleCallers(s),
      accepted: s.windowOpen ? s.accepted : [],
      limitMs: s.windowMs,
      seq: s.windowSeq,
    },
    finished: s.finished.slice(),
    maxPlay: s.maxPlay,
    decks: s.decks,
    moves: s.moves,
    lastEvent: s.lastEvent ? { ...s.lastEvent } : null,
    over: s.over,
    resting: s.restUntil > 0,
    log: s.log,
    stats: s.over ? s.stats : null,
  };
}

export function parseView(x: unknown): BluffView | null {
  if (!isObj(x)) return null;
  const {
    names, hands, pile, discarded, declaredRank, lastPlay, reveal,
    turn, passed, window: win, finished, maxPlay, decks, moves, lastEvent, over,
  } = x;

  if (!Array.isArray(names) || names.length < 3 || names.length > 6) return null;
  const n = names.length;
  if (!names.every((s) => typeof s === 'string' && s.length <= 40)) return null;
  if (!Array.isArray(hands) || hands.length !== n) return null;
  if (!hands.every((h) => isInt(h, 0, 104) || (parseCards(h, 104) !== null && !(h as Card[]).some(isJoker)))) return null;
  if (!isInt(pile, 0, 104) || !isInt(discarded, 0, 104)) return null;
  if (declaredRank !== null && !isRank(declaredRank)) return null;
  if (!isInt(turn, 0, n - 1) || (maxPlay !== 4 && maxPlay !== 8) || (decks !== 1 && decks !== 2)) return null;
  if (!isInt(moves, 0, 1e6) || typeof over !== 'boolean') return null;

  if (lastPlay !== null) {
    if (!isObj(lastPlay)) return null;
    if (!isInt(lastPlay.seat, 0, n - 1) || !isInt(lastPlay.count, 1, 8) || !isRank(lastPlay.rank)) return null;
  }

  if (reveal !== null) {
    if (!isObj(reveal)) return null;
    const rc = parseCards(reveal.cards, 8);
    if (!rc || rc.length < 1 || rc.some(isJoker)) return null;
    if (!isInt(reveal.caller, 0, n - 1) || !isInt(reveal.accused, 0, n - 1) || !isInt(reveal.loser, 0, n - 1)) return null;
    if (!isRank(reveal.rank) || typeof reveal.wasBluff !== 'boolean' || !isInt(reveal.pileSize, 1, 104)) return null;
  }

  if (!Array.isArray(passed) || passed.length > n || !passed.every((p) => isInt(p, 0, n - 1)) || new Set(passed).size !== passed.length) return null;
  if (!Array.isArray(finished) || finished.length > n || !finished.every((f) => isInt(f, 0, n - 1)) || new Set(finished).size !== finished.length) return null;

  if (!isObj(win) || typeof win.open !== 'boolean' || !isInt(win.limitMs, 1000, 30000) || !isInt(win.seq, 0, 1e6)) return null;
  if (!Array.isArray(win.callers) || win.callers.length > n || !win.callers.every((c) => isInt(c, 0, n - 1)) || new Set(win.callers).size !== win.callers.length) return null;

  if (!Array.isArray(win.accepted) || win.accepted.length > n || !win.accepted.every((c) => isInt(c, 0, n - 1))) return null;

  if (lastEvent !== null) {
    if (!isObj(lastEvent)) return null;
    const okT = pick(lastEvent.t, ['play', 'pass', 'call', 'discard', 'timeout'] as const, 'play');
    if (okT !== lastEvent.t || !isInt(lastEvent.seat, 0, n - 1)) return null;
    if (lastEvent.took !== undefined && !isInt(lastEvent.took, 0, 104)) return null;
    if (lastEvent.finishedSeat !== undefined && !isInt(lastEvent.finishedSeat, 0, n - 1)) return null;
  }

  if (typeof x.resting !== 'boolean') return null;
  const seatOk = (p: unknown) => isInt(p, 0, n - 1);
  if (!Array.isArray(x.log) || x.log.length > LOG_MAX) return null;
  if (!x.log.every((c) => isObj(c) && seatOk(c.seat) && isInt(c.count, 1, 8) && isRank(c.rank) && (c.caller === null ? c.wasBluff === null : seatOk(c.caller) && typeof c.wasBluff === 'boolean'))) return null;
  const st = x.stats;
  if (st !== null) {
    if (!isObj(st)) return null;
    if (![st.plays, st.lies, st.caught, st.calls, st.right].every((a) => Array.isArray(a) && a.length === n && a.every((k) => isInt(k, 0, 1e6)))) return null;
  }

  return x as unknown as BluffView;
}

export function summary(v: BluffView): ViewSummary {
  const scores: (number | string)[] = v.hands.map((h, i) => {
    const place = v.finished.indexOf(i);
    if (place >= 0) return ordinal(place + 1);
    return typeof h === 'number' ? h : h.length;
  });

  let toAct: Seat[] = [];
  if (!v.over && !v.resting) {
    if (v.window.open) {
      const rest = v.window.callers.filter((c) => c !== v.turn && !v.window.accepted.includes(c));
      toAct = !v.finished.includes(v.turn) ? [v.turn, ...rest] : rest;
    } else {
      toAct = [v.turn];
    }
  }

  const who = (s: Seat) => v.names[s] ?? `Player ${s + 1}`;
  const out = v.lastEvent?.finishedSeat;
  const gone = out !== undefined ? `${who(out)} is out of cards. ` : '';
  let status: string;
  if (v.over) status = 'Case closed';
  else if (v.reveal) status = v.resting ? `${who(v.reveal.caller)} calls the bluff` : `${gone}${who(v.turn)} starts`;
  else if (v.lastEvent?.t === 'discard') status = `${who(v.turn)} starts again`;
  else if (v.lastEvent?.t === 'pass') status = `${gone}${who(v.lastEvent.seat)} passes`;
  else if (v.lastPlay) status = v.window.open ? `${who(v.lastPlay.seat)} says: ${claimText(v.lastPlay)}` : `${gone}Nobody doubts it`;
  else status = `${gone}${who(v.turn)} starts`;

  // Everyone may call while the window is open, but only one seat has the turn. On a shared device the screen stays
  // for as long as somebody may call, so that everybody there gets the chance.
  if (!v.over) return { toAct, scores, status, outcome: null, turnSeat: v.turn, lingerMs: v.window.open ? v.window.limitMs + 400 : undefined };
  const last = v.finished[v.finished.length - 1];
  return {
    toAct: [],
    scores,
    status,
    outcome: { winners: v.finished.slice(0, 1), text: last === undefined ? undefined : `First out of cards. ${who(last)} is left holding ${handSize(v, last)}.` },
    lingerMs: v.reveal ? REVEAL_MS + REVEAL_CARD_MS * v.reveal.cards.length : undefined,
  };
}

const handSize = (v: BluffView, s: Seat): string => {
  const h = v.hands[s]!;
  const n = typeof h === 'number' ? h : h.length;
  return n === 1 ? '1 card' : `${n} cards`;
};

export const COUNT_WORD = ['no', 'one', 'two', 'three', 'four', 'five', 'six', 'seven', 'eight'];
/** "two Kings", "three 6s": counts in words, or "3 6s" would be hard to read. */
export const claimText = (c: { count: number; rank: string }): string => `${COUNT_WORD[c.count] ?? c.count} ${rankWord(c.rank, c.count)}`;

export const engine: GameEngine<BluffState, BluffAction, BluffView, BluffSettings> = {
  init,
  parseAction(x) {
    if (!isObj(x)) return null;
    if (x.t === 'pass') return { t: 'pass' };
    if (x.t === 'call') return { t: 'call' };
    if (x.t === 'accept') return { t: 'accept' };
    if (x.t === 'play') {
      const cards = parseCards(x.cards, 8);
      if (!cards || cards.length < 1 || cards.some(isJoker)) return null;
      if (x.rank !== undefined) {
        if (!isRank(x.rank)) return null;
        return { t: 'play', cards, rank: x.rank };
      }
      return { t: 'play', cards };
    }
    return null;
  },
  apply(s, seat, a, now) {
    if (a.t === 'play') return stopWithoutPeople(playCards(s, seat, a.cards, a.rank, now));
    if (a.t === 'pass') return stopWithoutPeople(passTurn(s, seat));
    if (a.t === 'call') return stopWithoutPeople(callBluff(s, seat, now));
    if (a.t === 'accept') return stopWithoutPeople(acceptClaim(s, seat));
    return null;
  },
  tick: (s, now) => stopWithoutPeople(tick(s, now)),
  view,
  parseView,
  summary,
  bot: botMove,
  botDelayMs: 750,
};
