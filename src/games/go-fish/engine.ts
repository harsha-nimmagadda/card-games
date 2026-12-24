/**
 * Go Fish: the REFERENCE card game. Pure, deterministic engine (see src/games/types.ts and PLAN.md).
 * Ask another player for a rank you hold; they hand over every card of it and you go again. If they have none,
 * "Go fish": draw one; drawing the rank you asked for also lets you go again. Four of a kind is a book.
 *
 * After every ask the table rests (`restUntil`, nobody can act) for as long as the picture needs: question, answer,
 * line in the pond, card in the hand. `beats()` is that timetable, shared by the engine and the UI.
 */
import { RANKS, draw, isCard, parseCards, shuffledDeck, type Card } from '../../cards/deck';
import { makeRng } from '../rng';
import type { GameEngine, PlayerInfo, Seat, ViewSummary } from '../types';
import { bool, isInt, isIntArray, isObj, pick } from '../util';
import { botMove } from './bot';

export interface GFSettings {
  /** Cards dealt: 'auto' = 7 for 2–3 players, 5 for 4+. */
  deal: 'auto' | 5 | 7;
  /** Show who asked for what (off = remember it yourself). */
  memory: boolean;
  pace: 'calm' | 'quick';
}
export const DEFAULT_SETTINGS: GFSettings = { deal: 'auto', memory: true, pace: 'calm' };
export function parseSettings(x: unknown): GFSettings {
  const o = isObj(x) ? x : {};
  return { deal: o.deal === 5 || o.deal === 7 ? o.deal : 'auto', memory: bool(o.memory, true), pace: pick(o.pace, ['calm', 'quick'] as const, 'calm') };
}

/** One ask and what came of it. Everything here is public. */
export interface GFEvent {
  asker: Seat;
  target: Seat;
  rank: string;
  /** Cards handed over (0 = go fish). */
  got: number;
  /** A card came out of the pond (false when it is empty). */
  fished: boolean;
  /** Go fish drew the asked rank: the asker goes again. */
  lucky: boolean;
  /** Book(s) completed by this move, as ranks. */
  books: string[];
  /** Seats that ran out of cards and took one from the pond. */
  refills: Seat[];
}

/** The latest ask, with what the picture needs. */
export interface GFLast extends GFEvent {
  /** The fished card: only the asker may know it. */
  drew: Card | null;
  /** Length of the picture in percent. */
  tempo: number;
  /** A person asked and goes on: the turn was never over, so there is no second "Your turn!" after the picture. */
  again: boolean;
}

export interface GFStats {
  /** Wished-for cards fished from the pond. */
  lucky: number[];
  /** Asks that worked because the other player had asked for that rank before. */
  remembered: number[];
  /** Cards taken from other players. */
  taken: number[];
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
  last: GFLast | null;
  /** Every ask so far (public facts only; the bots remember from here). */
  log: GFEvent[];
  /** Cards dealt to each seat. */
  dealt: number;
  /** Nobody may act before this moment (0 = go ahead). */
  restUntil: number;
  /** Bot seats, whose moves are shown faster. No person at the table: no waiting at all. */
  bots: boolean[];
  settings: GFSettings;
  stats: GFStats;
  /** Increments on every ask (UI uses it to notice changes). */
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
  /** Ranks each seat has asked for and still holds; null when the memory strip is switched off. */
  known: string[][] | null;
  /** The latest asks, oldest first (empty when the memory strip is switched off). */
  recent: GFEvent[];
  turn: Seat;
  last: GFLast | null;
  resting: boolean;
  moves: number;
  over: boolean;
  names: string[];
  /** Only once the match is over. */
  stats: GFStats | null;
}

/** Asks kept in the view for the memory strip. */
export const RECENT = 12;
/** The results wait this long after the last fish is on its string. */
export const END_MS = 1500;
/** Pass & play: extra time to look at your cards before the device is handed on. */
export const LINGER_MS = 700;

const rankOfCard = (c: Card) => c[0]!;
const ONE: Record<string, string> = { A: 'ace', T: '10', J: 'jack', Q: 'queen', K: 'king' };
/** 'ace', '7', 'king'. */
export const rankWord = (r: string): string => ONE[r] ?? r;
/** 'aces', '7s', 'kings'. */
export const rankWords = (r: string): string => `${rankWord(r)}s`;
/** 'A', '10', 'K'. */
export const rankText = (r: string): string => (r === 'T' ? '10' : r);

/** When each part of an ask is shown, in ms after the ask. */
export interface Beats {
  answer: number;
  /** Cards start to swim across, or the line is cast. */
  go: number;
  /** The float dips (fishing only). */
  bite: number;
  /** The card is out of the water (fishing only). */
  up: number;
  /** Everything has reached the asker's hand. */
  land: number;
  /** The big fish jumps (only with a book). */
  book: number;
  end: number;
}
export function beats(e: Pick<GFLast, 'got' | 'fished' | 'books' | 'tempo'>): Beats {
  const b: Beats = { answer: 550, go: 1000, bite: 1000, up: 1000, land: 1000, book: 0, end: 0 };
  if (e.got > 0) b.land = 1750;
  else if (e.fished) {
    b.bite = 2000;
    b.up = 2350;
    b.land = 3350;
  } else b.land = 1500;
  b.book = b.land + 100;
  b.end = e.books.length ? b.book + 1350 : b.land + 350;
  const k = e.tempo / 100;
  for (const x of Object.keys(b) as (keyof Beats)[]) b[x] = Math.round(b[x] * k);
  return b;
}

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
  const zero = () => players.map(() => 0);
  const s: GFState = {
    names: players.map((p) => p.name),
    hands,
    deck,
    books,
    known: players.map(() => []),
    turn: rng.int(n),
    last: null,
    log: [],
    dealt: per,
    restUntil: 0,
    bots: players.map((p) => p.kind === 'bot'),
    settings: st,
    stats: { lucky: zero(), remembered: zero(), taken: zero() },
    moves: 0,
    over: false,
    rng: rng.state(),
  };
  return settle(s).s;
}

/** After a move: whoever has no cards takes one from the pond, players who are out are skipped, the end is noticed. */
function settle(s: GFState): { s: GFState; refills: Seat[] } {
  const n = s.hands.length;
  const refills: Seat[] = [];
  if (s.books.reduce((a, b) => a + b.length, 0) === 13) return { s: { ...s, over: true }, refills };
  const hands = s.hands.slice();
  let { deck, turn } = s;
  // Straight away, so the player to move always has someone to ask while the pond lasts.
  for (let k = 0; k < n && deck.length > 0; k++) {
    const p = (turn + k) % n;
    if (hands[p]!.length > 0) continue;
    [hands[p], deck] = draw(deck, 1);
    refills.push(p);
  }
  // Fewer than 13 books: somebody still holds cards.
  while (hands[turn]!.length === 0) turn = (turn + 1) % n;
  return { s: { ...s, hands, deck, turn }, refills };
}

export function ask(s: GFState, seat: Seat, target: Seat, rank: string, now = 0): GFState | null {
  const n = s.hands.length;
  if (s.over || s.restUntil > 0 || seat !== s.turn || target === seat || target < 0 || target >= n) return null;
  if (!s.hands[seat]!.some((c) => rankOfCard(c) === rank)) return null; // must hold the rank you ask for
  if (s.hands[target]!.length === 0) return null; // can't ask someone with no cards
  const hands = s.hands.slice();
  const books = s.books.slice();
  const known = s.known.map((k) => k.slice());
  const stats: GFStats = { lucky: s.stats.lucky.slice(), remembered: s.stats.remembered.slice(), taken: s.stats.taken.slice() };
  const given = hands[target]!.filter((c) => rankOfCard(c) === rank);
  let deck = s.deck;
  let drew: Card | null = null;
  let turn = seat;
  if (given.length > 0 && known[target]!.includes(rank)) stats.remembered[seat]!++;
  known[target] = known[target]!.filter((r) => r !== rank);
  if (!known[seat]!.includes(rank)) known[seat]!.push(rank);
  if (given.length > 0) {
    hands[target] = hands[target]!.filter((c) => rankOfCard(c) !== rank);
    hands[seat] = [...hands[seat]!, ...given];
    stats.taken[seat]! += given.length;
  } else {
    const [d, rest] = draw(deck, 1);
    deck = rest;
    drew = d[0] ?? null;
    hands[seat] = [...hands[seat]!, ...d];
  }
  const lucky = drew !== null && rankOfCard(drew) === rank;
  if (lucky) stats.lucky[seat]!++;
  else if (given.length === 0) turn = (seat + 1) % n;
  const made = takeBooks(hands, books, seat);
  for (const k of known) for (const r of made) if (k.includes(r)) k.splice(k.indexOf(r), 1);
  const done = settle({ ...s, hands, deck, books, known, turn, stats, moves: s.moves + 1 });
  const e: GFEvent = { asker: seat, target, rank, got: given.length, fished: drew !== null, lucky, books: made, refills: done.refills };
  const last: GFLast = { ...e, drew, tempo: Math.round((s.bots[seat] ? 75 : 100) * (s.settings.pace === 'quick' ? 0.6 : 1)), again: !s.bots[seat] && !done.s.over && done.s.turn === seat };
  // The end, too, waits until the last fish has jumped.
  const wait = !s.bots.every(Boolean);
  return { ...done.s, last, log: [...s.log, e], over: done.s.over && !wait, restUntil: wait ? now + beats(last).end : 0 };
}

const allCaught = (s: GFState) => s.books.reduce((a, b) => a + b.length, 0) === 13;

export function tick(s: GFState, now: number): GFState | null {
  if (s.restUntil === 0 || now < s.restUntil) return null;
  return { ...s, restUntil: 0, over: allCaught(s) };
}

export function view(s: GFState, seat: Seat | null): GFView {
  const memory = s.settings.memory;
  const l = s.last;
  return {
    hands: s.hands.map((h, i) => (seat === null || seat === i || s.over ? h.slice() : h.length)),
    deck: s.deck.length,
    books: s.books,
    known: memory ? s.known : null,
    recent: memory ? s.log.slice(-RECENT) : [],
    turn: s.turn,
    last: l && { ...l, drew: seat === null || seat === l.asker ? l.drew : null },
    resting: s.restUntil > 0,
    moves: s.moves,
    over: s.over,
    names: s.names,
    stats: s.over ? s.stats : null,
  };
}

const isRank = (x: unknown): x is string => typeof x === 'string' && x.length === 1 && RANKS.includes(x);
const isRankList = (x: unknown): x is string[] => Array.isArray(x) && x.length <= 13 && x.every(isRank);
const isEvent = (x: unknown, n: number): boolean =>
  isObj(x) &&
  isInt(x.asker, 0, n - 1) &&
  isInt(x.target, 0, n - 1) &&
  isRank(x.rank) &&
  isInt(x.got, 0, 3) &&
  typeof x.fished === 'boolean' &&
  typeof x.lucky === 'boolean' &&
  isRankList(x.books) &&
  Array.isArray(x.refills) &&
  x.refills.length <= n &&
  isIntArray(x.refills, null, 0, n - 1);

export function parseView(x: unknown): GFView | null {
  if (!isObj(x)) return null;
  const { hands, deck, books, known, recent, turn, last, resting, moves, over, names, stats } = x;
  if (!Array.isArray(hands) || hands.length < 2 || hands.length > 6) return null;
  const n = hands.length;
  const perSeat = (l: unknown) => Array.isArray(l) && l.length === n && l.every(isRankList);
  if (!hands.every((h) => isInt(h, 0, 52) || parseCards(h, 52) !== null)) return null;
  if (!isInt(deck, 0, 52) || !isInt(turn, 0, n - 1) || !isInt(moves, 0, 1e6) || typeof over !== 'boolean' || typeof resting !== 'boolean') return null;
  if (!perSeat(books) || (known !== null && !perSeat(known))) return null;
  if (!Array.isArray(names) || names.length !== n || !names.every((s) => typeof s === 'string' && s.length <= 40)) return null;
  if (!Array.isArray(recent) || recent.length > RECENT || !recent.every((e) => isEvent(e, n))) return null;
  if (last !== null) {
    if (!isEvent(last, n) || !isObj(last)) return null;
    if ((last.drew !== null && !isCard(last.drew)) || !isInt(last.tempo, 10, 100) || typeof last.again !== 'boolean') return null;
  }
  if (stats !== null && !(isObj(stats) && [stats.lucky, stats.remembered, stats.taken].every((l) => isIntArray(l, n, 0, 999)))) return null;
  return x as unknown as GFView;
}

export function summary(v: GFView): ViewSummary {
  const scores = v.books.map((b) => b.length);
  const e = v.last;
  // Only the question while the picture is running: the answer must not stand in the title bar before it is given.
  if (!v.over) return { toAct: v.resting && !e?.again ? [] : [v.turn], scores, status: v.resting && e ? `${v.names[e.asker]} asks ${v.names[e.target]} for ${rankWords(e.rank)}` : undefined, outcome: null, lingerMs: e ? LINGER_MS : undefined };
  const best = Math.max(...scores);
  const winners = scores.flatMap((x, i) => (x === best ? [i] : []));
  const who = winners.map((w) => v.names[w]).join(' & ');
  return { toAct: [], scores, status: 'The pond is empty', outcome: { winners, text: `${who} ${winners.length > 1 ? 'share first place' : 'wins'} with ${best} fish on ${winners.length > 1 ? 'each' : 'the'} string` }, lingerMs: END_MS };
}

export const engine: GameEngine<GFState, GFAction, GFView, GFSettings> = {
  init: (players, st, seed) => init(players, st, seed),
  parseAction(x) {
    if (!isObj(x) || x.t !== 'ask' || !isInt(x.target, 0, 5) || !isRank(x.rank)) return null;
    return { t: 'ask', target: x.target, rank: x.rank };
  },
  apply: (s, seat, a, now) => ask(s, seat, a.target, a.rank, now),
  tick,
  view,
  parseView,
  summary,
  bot: botMove,
  botDelayMs: 700,
};
