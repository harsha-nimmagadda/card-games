/**
 * Go Fish: the REFERENCE card game. Pure, deterministic engine (see src/games/types.ts and PLAN.md).
 * Ask another player for a rank you hold; they hand over every card of it and you go again. If they have none,
 * "Go fish": draw one; drawing the rank you asked for also lets you go again. Four of a kind is a book.
 */
import { RANKS, cardLabel, draw, parseCards, shuffledDeck, type Card } from '../../cards/deck';
import { makeRng } from '../rng';
import type { GameEngine, PlayerInfo, Seat, ViewSummary } from '../types';
import { isInt, isObj } from '../util';
import { botMove } from './bot';

export interface GFSettings {
  /** Cards dealt: 'auto' = 7 for 2–3 players, 5 for 4+. */
  deal: 'auto' | 5 | 7;
}
export const DEFAULT_SETTINGS: GFSettings = { deal: 'auto' };
export function parseSettings(x: unknown): GFSettings {
  const o = isObj(x) ? x : {};
  return { deal: o.deal === 5 || o.deal === 7 ? o.deal : 'auto' };
}

/** The last thing that happened (drives the status line and the UI animation). */
export interface GFEvent {
  asker: Seat;
  target: Seat;
  rank: string;
  /** Cards handed over (0 = go fish). */
  got: number;
  /** Go fish drew the asked rank: the asker goes again. */
  lucky: boolean;
  /** Book(s) completed by this move, as ranks. */
  books: string[];
}

export interface GFState {
  names: string[];
  hands: Card[][];
  deck: Card[];
  /** Completed books per seat (ranks). */
  books: string[][];
  /** Public memory: ranks each seat has asked for and still holds (what a sharp player remembers). */
  known: string[][];
  turn: Seat;
  last: GFEvent | null;
  /** Increments on every action (UI uses it to notice changes). */
  moves: number;
  over: boolean;
  rng: number;
}

export type GFAction = { t: 'ask'; target: Seat; rank: string };

export interface GFView {
  /** For each seat: its cards if the viewer may see them, else the number of cards. */
  hands: (Card[] | number)[];
  deck: number;
  books: string[][];
  known: string[][];
  turn: Seat;
  last: GFEvent | null;
  moves: number;
  over: boolean;
  names: string[];
}

const rankOfCard = (c: Card) => c[0]!;

/** Lay down any complete books from seat's hand. Mutates the given copies. */
function takeBooks(hands: Card[][], books: string[][], seat: Seat): string[] {
  const made: string[] = [];
  for (const r of RANKS) {
    if (hands[seat]!.filter((c) => rankOfCard(c) === r).length === 4) {
      hands[seat] = hands[seat]!.filter((c) => rankOfCard(c) !== r);
      books[seat] = [...books[seat]!, r];
      made.push(r);
    }
  }
  return made;
}

export function init(players: PlayerInfo[], st: GFSettings, seed: number): GFState {
  const rng = makeRng(seed);
  const n = players.length;
  const per = st.deal === 'auto' ? (n <= 3 ? 7 : 5) : st.deal;
  let deck = shuffledDeck(rng);
  const hands: Card[][] = [];
  for (let i = 0; i < n; i++) {
    const [h, rest] = draw(deck, per);
    hands.push(h);
    deck = rest;
  }
  const books: string[][] = players.map(() => []);
  for (let i = 0; i < n; i++) takeBooks(hands, books, i);
  const s: GFState = { names: players.map((p) => p.name), hands, deck, books, known: players.map(() => []), turn: rng.int(n), last: null, moves: 0, over: false, rng: rng.state() };
  return settle(s);
}

/** After a move: refill empty hands of the player to act, skip players who are out, detect the end. */
function settle(s: GFState): GFState {
  const n = s.hands.length;
  const totalBooks = s.books.reduce((a, b) => a + b.length, 0);
  if (totalBooks === 13) return { ...s, over: true };
  let { hands, deck, books, turn } = s;
  // Anyone left empty-handed (e.g. they just gave their last cards away) draws a card from the pond straight away,
  // so the player to move always has someone to ask while the pond lasts.
  for (let k = 0; k < n && deck.length > 0; k++) {
    const p = (turn + k) % n;
    if (hands[p]!.length > 0) continue;
    hands = hands.slice();
    books = books.slice();
    const [d, rest] = draw(deck, 1);
    hands[p] = d;
    deck = rest;
  }
  for (let guard = 0; guard < n * 2; guard++) {
    if (hands[turn]!.length > 0) return { ...s, hands, deck, books, turn };
    if (deck.length > 0) {
      // Empty hand on your turn: draw one card.
      hands = hands.slice();
      books = books.slice();
      const [d, rest] = draw(deck, 1);
      hands[turn] = [...hands[turn]!, ...d];
      deck = rest;
      takeBooks(hands, books, turn);
      if (books.reduce((a, b) => a + b.length, 0) === 13) return { ...s, hands, deck, books, turn, over: true };
      continue;
    }
    turn = (turn + 1) % n;
  }
  return { ...s, hands, deck, books, turn, over: true };
}

export function ask(s: GFState, seat: Seat, target: Seat, rank: string): GFState | null {
  const n = s.hands.length;
  if (s.over || seat !== s.turn || target === seat || target < 0 || target >= n) return null;
  if (!s.hands[seat]!.some((c) => rankOfCard(c) === rank)) return null; // must hold the rank you ask for
  if (s.hands[target]!.length === 0) return null; // can't ask someone with no cards
  const hands = s.hands.slice();
  const books = s.books.slice();
  const known = s.known.map((k) => k.slice());
  const given = hands[target]!.filter((c) => rankOfCard(c) === rank);
  let deck = s.deck;
  let lucky = false;
  let turn = seat;
  known[target] = known[target]!.filter((r) => r !== rank);
  if (!known[seat]!.includes(rank)) known[seat]!.push(rank);
  if (given.length > 0) {
    hands[target] = hands[target]!.filter((c) => rankOfCard(c) !== rank);
    hands[seat] = [...hands[seat]!, ...given];
  } else {
    const [d, rest] = draw(deck, 1);
    deck = rest;
    hands[seat] = [...hands[seat]!, ...d];
    lucky = d.length === 1 && rankOfCard(d[0]!) === rank;
    if (!lucky) turn = (seat + 1) % n;
  }
  const made = takeBooks(hands, books, seat);
  for (const r of made) for (const k of known) k.splice(0, k.length, ...k.filter((x) => x !== r));
  return settle({ ...s, hands, deck, books, known, turn, last: { asker: seat, target, rank, got: given.length, lucky, books: made }, moves: s.moves + 1 });
}

export function view(s: GFState, seat: Seat | null): GFView {
  return {
    hands: s.hands.map((h, i) => (seat === null || seat === i || s.over ? h.slice() : h.length)),
    deck: s.deck.length,
    books: s.books,
    known: s.known,
    turn: s.turn,
    last: s.last,
    moves: s.moves,
    over: s.over,
    names: s.names,
  };
}

const isRank = (x: unknown): x is string => typeof x === 'string' && x.length === 1 && RANKS.includes(x);
const isRankList = (x: unknown): x is string[] => Array.isArray(x) && x.length <= 13 && x.every(isRank);

export function parseView(x: unknown): GFView | null {
  if (!isObj(x)) return null;
  const { hands, deck, books, known, turn, last, moves, over, names } = x;
  if (!Array.isArray(hands) || hands.length < 2 || hands.length > 6) return null;
  const n = hands.length;
  if (!hands.every((h) => isInt(h, 0, 52) || parseCards(h, 52) !== null)) return null;
  if (!isInt(deck, 0, 52) || !isInt(turn, 0, n - 1) || !isInt(moves, 0, 1e6) || typeof over !== 'boolean') return null;
  if (!Array.isArray(books) || books.length !== n || !books.every(isRankList)) return null;
  if (!Array.isArray(known) || known.length !== n || !known.every(isRankList)) return null;
  if (!Array.isArray(names) || names.length !== n || !names.every((s) => typeof s === 'string' && s.length <= 40)) return null;
  if (last !== null) {
    if (!isObj(last)) return null;
    if (!isInt(last.asker, 0, n - 1) || !isInt(last.target, 0, n - 1) || !isRank(last.rank) || !isInt(last.got, 0, 4)) return null;
    if (typeof last.lucky !== 'boolean' || !isRankList(last.books)) return null;
  }
  return x as unknown as GFView;
}

export function summary(v: GFView): ViewSummary {
  const scores = v.books.map((b) => b.length);
  let status: string | undefined;
  const e = v.last;
  if (e) {
    const who = v.names[e.asker] ?? '?';
    const from = v.names[e.target] ?? '?';
    const r = cardLabel(e.rank + 'S').slice(0, -1);
    status = e.got > 0 ? `${from} gave ${who} ${e.got}× ${r}` : e.lucky ? `${who} fished the ${r} they wanted!` : `${from}: "Go fish!" (${who} asked for ${r}s)`;
    if (e.books.length) status += ` · book of ${e.books.map((b) => cardLabel(b + 'S').slice(0, -1)).join(', ')}`;
  }
  if (!v.over) return { toAct: [v.turn], scores, status, outcome: null, lingerMs: e ? 2000 : undefined }; // see what you fished
  const best = Math.max(...scores);
  const winners = scores.map((x, i) => (x === best ? i : -1)).filter((i) => i >= 0);
  return { toAct: [], scores, status, outcome: { winners, text: `${winners.map((w) => v.names[w]).join(' & ')} ${winners.length > 1 ? 'tie' : 'wins'} with ${best} books` } };
}

export const engine: GameEngine<GFState, GFAction, GFView, GFSettings> = {
  init: (players, st, seed) => init(players, st, seed),
  parseAction(x) {
    if (!isObj(x) || x.t !== 'ask' || !isInt(x.target, 0, 5) || !isRank(x.rank)) return null;
    return { t: 'ask', target: x.target, rank: x.rank };
  },
  apply: (s, seat, a) => ask(s, seat, a.target, a.rank),
  view,
  parseView,
  summary,
  bot: botMove,
  botDelayMs: 900,
};
