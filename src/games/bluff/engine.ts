/**
 * Bluff (Cheat / I Doubt It) — pure, deterministic engine.
 * Players take turns placing 1–4 (or 1–8 with 2 decks) cards face down and claiming a rank.
 * Anyone else can call "Bluff!" during the challenge window until the next player acts or time runs out.
 */
import { RANKS, cardLabel, isJoker, parseCards, removeCards, shuffledDeck, type Card } from '../../cards/deck';
import { makeRng } from '../rng';
import type { GameEngine, PlayerInfo, Seat, ViewSummary } from '../types';
import { clampInt, isInt, isObj, pick } from '../util';
import { botMove } from './bot';

export interface BluffSettings {
  /** 'auto' = 1 deck for 3–4 players, 2 decks for 5–6 players. */
  decks: 'auto' | 1 | 2;
  /** Challenge window duration in seconds. */
  challengeWindow: 5 | 6 | 8;
}

export const DEFAULT_SETTINGS: BluffSettings = {
  decks: 'auto',
  challengeWindow: 6,
};

export function parseSettings(x: unknown): BluffSettings {
  const o = isObj(x) ? x : {};
  const decks: 'auto' | 1 | 2 = o.decks === 1 || o.decks === 2 ? o.decks : 'auto';
  const cw = o.challengeWindow === 5 || o.challengeWindow === 6 || o.challengeWindow === 8
    ? o.challengeWindow
    : clampInt(o.challengeWindow, 5, 8, 6) === 5
      ? 5
      : clampInt(o.challengeWindow, 5, 8, 6) === 8
        ? 8
        : 6;
  return { decks, challengeWindow: cw };
}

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
  | { t: 'call' };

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
    limitMs: number;
    seq: number;
  };
  finished: Seat[];
  maxPlay: 4 | 8;
  decks: 1 | 2;
  moves: number;
  lastEvent: BluffEvent | null;
  over: boolean;
}

export const isRank = (x: unknown): x is string => typeof x === 'string' && x.length === 1 && RANKS.includes(x);

const RANK_WORD: Record<string, string> = {
  A: 'Ace', '2': '2', '3': '3', '4': '4', '5': '5', '6': '6', '7': '7', '8': '8', '9': '9', T: '10', J: 'Jack', Q: 'Queen', K: 'King',
};

export function rankWord(rank: string, count = 1): string {
  const w = RANK_WORD[rank] ?? cardLabel(rank + 'S').slice(0, -1);
  if (count === 1) return w;
  return `${w}s`;
}

export function ordinal(place: number): string {
  if (place === 1) return '1st';
  if (place === 2) return '2nd';
  if (place === 3) return '3rd';
  return `${place}th`;
}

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
  if (s.over || seat !== s.turn || s.finished.includes(seat)) return null;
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
      // Edge case: previous player was 2nd-to-last and won, making `seat` the last player — cannot happen before `seat` acts since `seat` is only 1 remaining? Wait: if 2 active players were left, `lastPlay.seat` + `seat`, `seat` acting settles `lastPlay.seat` finishing and `seat` loses before `seat`'s play!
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
    finished,
    ownPileCards,
    publicKnown,
    lastEvent: { t: 'play', seat },
    moves: s.moves + 1,
  };
}

export function passTurn(s: BluffState, seat: Seat): BluffState | null {
  if (s.over || seat !== s.turn || s.finished.includes(seat)) return null;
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

export function callBluff(s: BluffState, caller: Seat): BluffState | null {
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
    lastEvent: { t: 'call', seat: caller, took: pileSize, finishedSeat: res.finishedSeat },
    moves: s.moves + 1,
    over,
  };
}

export function tick(s: BluffState, now: number): BluffState | null {
  if (s.over || !s.windowOpen || now < s.windowUntil || !s.lastPlay) return null;
  const res = settleFinish(s.hands, s.finished.slice(), s.lastPlay.seat);
  const finished = res.finished;
  const over = res.over;
  const n = s.names.length;
  const turn = over || !finished.includes(s.turn)
    ? s.turn
    : nextActiveSeat(n, finished, s.hands, s.turn, true);

  return {
    ...s,
    turn,
    windowOpen: false,
    finished,
    lastEvent: { t: 'timeout', seat: s.lastPlay.seat, finishedSeat: res.finishedSeat },
    moves: s.moves + 1,
    over,
  };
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
      limitMs: s.windowMs,
      seq: s.windowSeq,
    },
    finished: s.finished.slice(),
    maxPlay: s.maxPlay,
    decks: s.decks,
    moves: s.moves,
    lastEvent: s.lastEvent ? { ...s.lastEvent } : null,
    over: s.over,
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

  if (lastEvent !== null) {
    if (!isObj(lastEvent)) return null;
    const okT = pick(lastEvent.t, ['play', 'pass', 'call', 'discard', 'timeout'] as const, 'play');
    if (okT !== lastEvent.t || !isInt(lastEvent.seat, 0, n - 1)) return null;
    if (lastEvent.took !== undefined && !isInt(lastEvent.took, 0, 104)) return null;
    if (lastEvent.finishedSeat !== undefined && !isInt(lastEvent.finishedSeat, 0, n - 1)) return null;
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
  if (!v.over) {
    if (v.window.open) {
      const rest = v.window.callers.filter((c) => c !== v.turn);
      toAct = !v.finished.includes(v.turn) ? [v.turn, ...rest] : rest;
    } else {
      toAct = [v.turn];
    }
  }

  let status: string | undefined;
  const who = (s: Seat) => v.names[s] ?? `P${s + 1}`;
  if (v.over) {
    status = v.finished.map((s, idx) => `${ordinal(idx + 1)}: ${who(s)}`).join(' · ');
  } else if (v.reveal) {
    const r = v.reveal;
    const verdict = r.wasBluff ? 'Bluff!' : 'Truth!';
    const fin = v.lastEvent?.finishedSeat !== undefined ? ` · ${who(v.lastEvent.finishedSeat)} finished!` : '';
    status = `${verdict} ${who(r.loser)} took ${r.pileSize} cards · ${who(v.turn)} starts${fin}`;
  } else if (v.lastEvent?.t === 'discard') {
    status = `All passed · pile discarded · ${who(v.turn)} starts`;
  } else if (v.lastPlay) {
    const lp = v.lastPlay;
    const claim = `${lp.count} ${rankWord(lp.rank, lp.count)}`;
    if (v.lastEvent?.t === 'pass') {
      status = `${who(v.lastEvent.seat)} passed · ${who(v.turn)}'s turn (${rankWord(lp.rank, 2)})`;
    } else {
      status = `${who(lp.seat)} claimed ${claim} · ${who(v.turn)}'s turn`;
    }
  } else {
    status = `${who(v.turn)} starts a new round`;
  }

  // Everyone may call while the window is open, but only one seat has the turn.
  if (!v.over) return { toAct, scores, status, outcome: null, turnSeat: v.turn, lingerMs: v.reveal ? 2600 : undefined };
  const winners = v.finished.length > 0 ? [v.finished[0]!] : [];
  const orderText = v.finished.map((s, idx) => `${ordinal(idx + 1)}: ${who(s)}`).join(' · ');
  return {
    toAct: [],
    scores,
    status,
    outcome: { winners, text: orderText },
  };
}

export const engine: GameEngine<BluffState, BluffAction, BluffView, BluffSettings> = {
  init,
  parseAction(x) {
    if (!isObj(x)) return null;
    if (x.t === 'pass') return { t: 'pass' };
    if (x.t === 'call') return { t: 'call' };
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
    if (a.t === 'play') return playCards(s, seat, a.cards, a.rank, now);
    if (a.t === 'pass') return passTurn(s, seat);
    if (a.t === 'call') return callBluff(s, seat);
    return null;
  },
  tick,
  view,
  parseView,
  summary,
  bot: botMove,
  botDelayMs: 750,
};
