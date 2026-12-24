/**
 * Hearts: pure, deterministic 4-player trick-taking engine (see src/games/types.ts and PLAN.md).
 * Deal 13 each; pass 3 left/right/across/none; 2C leads; follow suit; hearts broken on heart or QS;
 * 1 pt per heart, 13 for QS; shoot the moon = 0 for shooter and +26 to others; game ends at target (50/100).
 */
import {
  SUITS,
  cardLabel,
  draw,
  hasCards,
  isCard,
  isJoker,
  parseCards,
  rankHigh,
  removeCards,
  shuffledDeck,
  sortHand,
  suitOf,
  type Card,
  type Suit,
} from '../../cards/deck';
import { makeRng } from '../rng';
import type { GameEngine, PlayerInfo, Seat, ViewSummary } from '../types';
import { bool, isInt, isIntArray, isObj } from '../util';
import { botMove } from './bot';

export const TRICK_DONE_MS = 1500;
export const HAND_OVER_MS = 9000;

export type PassDir = 'left' | 'right' | 'across' | 'none';
export type HeartsPhase = 'pass' | 'play' | 'trickDone' | 'handOver' | 'over';

export interface HeartsSettings {
  target: 50 | 100;
  noPointsFirstTrick: boolean;
}

export const DEFAULT_SETTINGS: HeartsSettings = {
  target: 100,
  noPointsFirstTrick: true,
};

export function parseSettings(x: unknown): HeartsSettings {
  const o = isObj(x) ? x : {};
  return {
    target: o.target === 50 || o.target === 100 ? o.target : 100,
    noPointsFirstTrick: bool(o.noPointsFirstTrick, true),
  };
}

export interface TrickPlay {
  seat: Seat;
  card: Card;
}

export interface TrickRecord {
  plays: TrickPlay[];
  winner: Seat;
}

/** Facts for the results screen. */
export interface HeartsStats {
  /** Points per seat, at the start and after every hand. */
  history: number[][];
  queens: number[];
  /** Hands without a single point. */
  clean: number[];
  moons: number[];
}

export interface HeartsState {
  stats: HeartsStats;
  names: string[];
  settings: HeartsSettings;
  phase: HeartsPhase;
  handNum: number;
  passDir: PassDir;
  hands: Card[][];
  passed: (Card[] | null)[];
  received: (Card[] | null)[];
  turn: Seat;
  leader: Seat;
  trickNum: number;
  trick: TrickPlay[];
  lastTrick: TrickRecord | null;
  played: Card[];
  voids: Suit[][];
  heartsBroken: boolean;
  heartsTaken: number[];
  qsTakenBy: Seat | null;
  scores: number[];
  handDelta: number[] | null;
  moonShooter: Seat | null;
  phaseUntil: number;
  moves: number;
  rng: number;
}

export type HeartsAction =
  | { t: 'pass'; cards: Card[] }
  | { t: 'play'; card: Card }
  | { t: 'next' };

export interface HeartsView {
  names: string[];
  settings: HeartsSettings;
  phase: HeartsPhase;
  handNum: number;
  passDir: PassDir;
  hands: (Card[] | number)[];
  passReady: boolean[];
  myPassed: Card[] | null;
  myReceived: Card[] | null;
  turn: Seat;
  leader: Seat;
  trickNum: number;
  trick: TrickPlay[];
  lastTrick: TrickRecord | null;
  played: Card[];
  voids: Suit[][];
  heartsBroken: boolean;
  heartsTaken: number[];
  qsTakenBy: Seat | null;
  scores: number[];
  handDelta: number[] | null;
  moonShooter: Seat | null;
  moves: number;
  /** Only once the match is over. */
  stats: HeartsStats | null;
}

const PASS_ROTATION: readonly PassDir[] = ['left', 'right', 'across', 'none'];
const PHASES: readonly HeartsPhase[] = ['pass', 'play', 'trickDone', 'handOver', 'over'];

export const passDirection = (handNum: number): PassDir => PASS_ROTATION[handNum % 4]!;

export function passTarget(seat: Seat, dir: PassDir): Seat {
  if (dir === 'left') return (seat + 1) % 4;
  if (dir === 'right') return (seat + 3) % 4;
  if (dir === 'across') return (seat + 2) % 4;
  return seat;
}

export const isPointCard = (c: Card): boolean => suitOf(c) === 'H' || c === 'QS';

function findLeadSeat(hands: readonly (readonly Card[])[]): Seat {
  const idx = hands.findIndex((h) => h.includes('2C'));
  return idx >= 0 ? idx : 0;
}

function dealHand(
  names: string[],
  settings: HeartsSettings,
  scores: number[],
  handNum: number,
  rngSeed: number,
  moves: number,
  stats: HeartsStats,
): HeartsState {
  const rng = makeRng(rngSeed);
  let deck = shuffledDeck(rng);
  const hands: Card[][] = [];
  for (let i = 0; i < 4; i++) {
    const [h, rest] = draw(deck, 13);
    hands.push(sortHand(h));
    deck = rest;
  }
  const passDir = passDirection(handNum);
  const phase: HeartsPhase = passDir === 'none' ? 'play' : 'pass';
  const lead = findLeadSeat(hands);
  return {
    stats,
    names,
    settings,
    phase,
    handNum,
    passDir,
    hands,
    passed: [null, null, null, null],
    received: [null, null, null, null],
    turn: lead,
    leader: lead,
    trickNum: 0,
    trick: [],
    lastTrick: null,
    played: [],
    voids: [[], [], [], []],
    heartsBroken: false,
    heartsTaken: [0, 0, 0, 0],
    qsTakenBy: null,
    scores,
    handDelta: null,
    moonShooter: null,
    phaseUntil: 0,
    moves,
    rng: rng.state(),
  };
}

export function init(players: PlayerInfo[], settings: HeartsSettings, seed: number): HeartsState {
  if (players.length !== 4) throw new Error('Hearts requires exactly 4 players');
  return dealHand(
    players.map((p) => p.name),
    settings,
    [0, 0, 0, 0],
    0,
    seed,
    0,
    { history: [[0, 0, 0, 0]], queens: [0, 0, 0, 0], clean: [0, 0, 0, 0], moons: [0, 0, 0, 0] },
  );
}

export function legalPlays(
  hand: readonly Card[],
  trick: readonly TrickPlay[],
  trickNum: number,
  heartsBroken: boolean,
  settings: HeartsSettings,
): Card[] {
  if (hand.length === 0) return [];
  if (trickNum === 0 && trick.length === 0 && hand.includes('2C')) {
    return ['2C'];
  }
  if (trick.length > 0) {
    const leadSuit = suitOf(trick[0]!.card)!;
    const following = hand.filter((c) => suitOf(c) === leadSuit);
    const pool = following.length > 0 ? following : hand.slice();
    if (trickNum === 0 && settings.noPointsFirstTrick) {
      const safe = pool.filter((c) => !isPointCard(c));
      if (safe.length > 0) return safe;
    }
    return pool;
  }
  // Leading (trick.length === 0)
  let pool = hand.slice();
  if (trickNum === 0 && settings.noPointsFirstTrick) {
    const safe = pool.filter((c) => !isPointCard(c));
    if (safe.length > 0) pool = safe;
  }
  if (!heartsBroken) {
    const nonHearts = pool.filter((c) => suitOf(c) !== 'H');
    if (nonHearts.length > 0) return nonHearts;
  }
  return pool;
}

const SUIT_WORD: Record<Suit, string> = { S: 'spades', H: 'hearts', D: 'diamonds', C: 'clubs' };

/** Why a card may not be played now, in words for the player. Null if it may. */
export function whyNot(hand: readonly Card[], card: Card, trick: readonly TrickPlay[], trickNum: number, heartsBroken: boolean, settings: HeartsSettings): string | null {
  if (legalPlays(hand, trick, trickNum, heartsBroken, settings).includes(card)) return null;
  if (trick.length === 0) {
    if (trickNum === 0 && hand.includes('2C')) return `${cardLabel('2C')} always opens the hand`;
    if (suitOf(card) === 'H' && !heartsBroken) return 'You can only lead a heart once one has been played';
    return 'No points in the first trick';
  }
  const led = suitOf(trick[0]!.card)!;
  if (suitOf(card) !== led && hand.some((c) => suitOf(c) === led)) return `You still have ${SUIT_WORD[led]}, so you must play one`;
  return 'No points in the first trick';
}

export function isLegalPlay(
  hand: readonly Card[],
  card: Card,
  trick: readonly TrickPlay[],
  trickNum: number,
  heartsBroken: boolean,
  settings: HeartsSettings,
): boolean {
  return legalPlays(hand, trick, trickNum, heartsBroken, settings).includes(card);
}

export function trickWinner(trick: readonly TrickPlay[]): Seat {
  const leadSuit = suitOf(trick[0]!.card);
  let best = trick[0]!;
  for (let i = 1; i < trick.length; i++) {
    const p = trick[i]!;
    if (suitOf(p.card) === leadSuit && rankHigh(p.card) > rankHigh(best.card)) {
      best = p;
    }
  }
  return best.seat;
}

function clearTrickDone(s: HeartsState, now: number): HeartsState {
  if (s.hands.every((h) => h.length === 0)) {
    const raw = s.heartsTaken.map((h, i) => h + (s.qsTakenBy === i ? 13 : 0));
    const shooter = raw.findIndex((p) => p === 26);
    const moonShooter = shooter >= 0 ? shooter : null;
    const handDelta =
      moonShooter !== null ? [0, 1, 2, 3].map((i) => (i === moonShooter ? 0 : 26)) : raw;
    const scores = s.scores.map((sc, i) => sc + handDelta[i]!);
    const add = (list: number[], hit: (seat: Seat) => boolean) => list.map((n, i) => n + (hit(i) ? 1 : 0));
    const stats: HeartsStats = {
      history: [...s.stats.history, scores],
      queens: add(s.stats.queens, (i) => s.qsTakenBy === i),
      clean: add(s.stats.clean, (i) => raw[i] === 0),
      moons: add(s.stats.moons, (i) => moonShooter === i),
    };
    return {
      ...s,
      stats,
      phase: 'handOver',
      trick: [],
      handDelta,
      moonShooter,
      phaseUntil: now + HAND_OVER_MS,
      moves: s.moves + 1,
      scores,
    };
  }
  return {
    ...s,
    phase: 'play',
    trick: [],
    leader: s.turn,
    trickNum: s.trickNum + 1,
    moves: s.moves + 1,
  };
}

function finishHandOver(s: HeartsState): HeartsState {
  if (Math.max(...s.scores) >= s.settings.target) {
    return {
      ...s,
      phase: 'over',
      moves: s.moves + 1,
    };
  }
  return dealHand(s.names, s.settings, s.scores, s.handNum + 1, s.rng, s.moves + 1, s.stats);
}

export function apply(s: HeartsState, seat: Seat, a: HeartsAction, now: number): HeartsState | null {
  if (!isInt(seat, 0, 3)) return null;

  if (a.t === 'pass') {
    if (s.phase !== 'pass' || s.passed[seat] !== null) return null;
    if (a.cards.length !== 3 || new Set(a.cards).size !== 3) return null;
    if (!hasCards(s.hands[seat]!, a.cards)) return null;

    const passed = s.passed.slice();
    passed[seat] = a.cards.slice();
    if (passed.some((p) => p === null)) {
      return { ...s, passed, moves: s.moves + 1 };
    }

    const hands = s.hands.map((h) => h.slice());
    const received: (Card[] | null)[] = [null, null, null, null];
    for (let from = 0; from < 4; from++) {
      const cards = passed[from]!;
      const rem = removeCards(hands[from]!, cards);
      if (!rem) return null;
      hands[from] = rem;
    }
    for (let from = 0; from < 4; from++) {
      const to = passTarget(from, s.passDir);
      const cards = passed[from]!;
      hands[to] = sortHand([...hands[to]!, ...cards]);
      received[to] = cards.slice();
    }
    const lead = findLeadSeat(hands);
    return {
      ...s,
      phase: 'play',
      hands,
      passed,
      received,
      turn: lead,
      leader: lead,
      trickNum: 0,
      trick: [],
      moves: s.moves + 1,
    };
  }

  if (a.t === 'play') {
    let cur = s;
    if (cur.phase === 'trickDone') {
      if (seat !== cur.turn || cur.hands[seat]!.length === 0) return null;
      cur = clearTrickDone(cur, now);
    }
    if (cur.phase !== 'play' || seat !== cur.turn) return null;
    const hand = cur.hands[seat]!;
    if (!isLegalPlay(hand, a.card, cur.trick, cur.trickNum, cur.heartsBroken, cur.settings)) {
      return null;
    }
    const nextHand = removeCards(hand, [a.card]);
    if (!nextHand) return null;

    const hands = cur.hands.slice();
    hands[seat] = nextHand;
    const trick = [...cur.trick, { seat, card: a.card }];
    const played = [...cur.played, a.card];
    const voids = cur.voids.map((v) => v.slice());
    if (trick.length > 1) {
      const leadSuit = suitOf(trick[0]!.card)!;
      const playSuit = suitOf(a.card);
      if (playSuit && playSuit !== leadSuit && !voids[seat]!.includes(leadSuit)) {
        voids[seat]!.push(leadSuit);
      }
    }
    const heartsBroken = cur.heartsBroken || suitOf(a.card) === 'H' || a.card === 'QS';

    if (trick.length < 4) {
      return {
        ...cur,
        hands,
        trick,
        played,
        voids,
        heartsBroken,
        turn: (seat + 1) % 4,
        moves: cur.moves + 1,
      };
    }

    const winner = trickWinner(trick);
    const heartsTaken = cur.heartsTaken.slice();
    let qsTakenBy = cur.qsTakenBy;
    for (const p of trick) {
      if (suitOf(p.card) === 'H') heartsTaken[winner]! += 1;
      if (p.card === 'QS') qsTakenBy = winner;
    }

    return {
      ...cur,
      phase: 'trickDone',
      hands,
      trick,
      lastTrick: { plays: trick.slice(), winner },
      played,
      voids,
      heartsBroken,
      heartsTaken,
      qsTakenBy,
      turn: winner,
      phaseUntil: now + TRICK_DONE_MS,
      moves: cur.moves + 1,
    };
  }

  if (a.t === 'next') {
    if (s.phase !== 'handOver') return null;
    return finishHandOver(s);
  }

  return null;
}

export function tick(s: HeartsState, now: number): HeartsState | null {
  if (s.phase === 'trickDone' && now >= s.phaseUntil) {
    return clearTrickDone(s, now);
  }
  if (s.phase === 'handOver' && now >= s.phaseUntil) {
    return finishHandOver(s);
  }
  return null;
}

export function view(s: HeartsState, seat: Seat | null): HeartsView {
  const revealAll = seat === null || s.phase === 'over';
  return {
    names: s.names,
    settings: s.settings,
    phase: s.phase,
    handNum: s.handNum,
    passDir: s.passDir,
    hands: s.hands.map((h, i) => (revealAll || i === seat ? h.slice() : h.length)),
    passReady: s.passed.map((p) => p !== null),
    myPassed: seat !== null && s.passed[seat] ? s.passed[seat]!.slice() : null,
    myReceived: seat !== null && s.received[seat] ? s.received[seat]!.slice() : null,
    turn: s.turn,
    leader: s.leader,
    trickNum: s.trickNum,
    trick: s.trick.map((p) => ({ ...p })),
    lastTrick: s.lastTrick ? { plays: s.lastTrick.plays.map((p) => ({ ...p })), winner: s.lastTrick.winner } : null,
    played: s.played.slice(),
    voids: s.voids.map((v) => v.slice()),
    heartsBroken: s.heartsBroken,
    heartsTaken: s.heartsTaken.slice(),
    qsTakenBy: s.qsTakenBy,
    scores: s.scores.slice(),
    handDelta: s.handDelta ? s.handDelta.slice() : null,
    moonShooter: s.moonShooter,
    moves: s.moves,
    stats: s.phase === 'over' ? s.stats : null,
  };
}

const isStandardCard = (x: unknown): x is Card => isCard(x) && !isJoker(x);
const parseStdCards = (x: unknown, maxLen: number): Card[] | null => {
  const c = parseCards(x, maxLen);
  return c && c.every(isStandardCard) ? c : null;
};

function parseTrickPlay(x: unknown): TrickPlay | null {
  if (!isObj(x)) return null;
  if (!isInt(x.seat, 0, 3) || !isStandardCard(x.card)) return null;
  return { seat: x.seat, card: x.card };
}

export function parseAction(x: unknown): HeartsAction | null {
  if (!isObj(x)) return null;
  if (x.t === 'pass') {
    const cards = parseStdCards(x.cards, 3);
    if (!cards || cards.length !== 3 || new Set(cards).size !== 3) return null;
    return { t: 'pass', cards };
  }
  if (x.t === 'play') {
    if (!isStandardCard(x.card)) return null;
    return { t: 'play', card: x.card };
  }
  if (x.t === 'next') {
    return { t: 'next' };
  }
  return null;
}

export function parseView(x: unknown): HeartsView | null {
  if (!isObj(x)) return null;
  const {
    names,
    settings,
    phase,
    handNum,
    passDir,
    hands,
    passReady,
    myPassed,
    myReceived,
    turn,
    leader,
    trickNum,
    trick,
    lastTrick,
    played,
    voids,
    heartsBroken,
    heartsTaken,
    qsTakenBy,
    scores,
    handDelta,
    moonShooter,
    moves,
  } = x;

  if (!Array.isArray(names) || names.length !== 4 || !names.every((s) => typeof s === 'string' && s.length <= 40)) return null;
  if (!isObj(settings) || (settings.target !== 50 && settings.target !== 100) || typeof settings.noPointsFirstTrick !== 'boolean') {
    return null;
  }
  if (typeof phase !== 'string' || !PHASES.includes(phase as HeartsPhase)) return null;
  if (!isInt(handNum, 0, 1000)) return null;
  if (typeof passDir !== 'string' || !PASS_ROTATION.includes(passDir as PassDir)) return null;
  if (!Array.isArray(hands) || hands.length !== 4) return null;
  if (!hands.every((h) => isInt(h, 0, 13) || parseStdCards(h, 13) !== null)) return null;
  if (!Array.isArray(passReady) || passReady.length !== 4 || !passReady.every((b) => typeof b === 'boolean')) return null;

  if (myPassed !== null) {
    const p = parseStdCards(myPassed, 3);
    if (!p || p.length !== 3 || new Set(p).size !== 3) return null;
  }
  if (myReceived !== null) {
    const r = parseStdCards(myReceived, 3);
    if (!r || r.length !== 3 || new Set(r).size !== 3) return null;
  }

  if (!isInt(turn, 0, 3) || !isInt(leader, 0, 3) || !isInt(trickNum, 0, 12)) return null;
  if (!Array.isArray(trick) || trick.length > 4 || !trick.every((p) => parseTrickPlay(p) !== null)) return null;
  if (lastTrick !== null) {
    if (!isObj(lastTrick)) return null;
    if (!Array.isArray(lastTrick.plays) || lastTrick.plays.length !== 4 || !lastTrick.plays.every((p) => parseTrickPlay(p) !== null)) {
      return null;
    }
    if (!isInt(lastTrick.winner, 0, 3)) return null;
  }
  if (parseStdCards(played, 52) === null) return null;
  if (
    !Array.isArray(voids) ||
    voids.length !== 4 ||
    !voids.every((vs) => Array.isArray(vs) && vs.length <= 4 && vs.every((su) => typeof su === 'string' && SUITS.includes(su as Suit)))
  ) {
    return null;
  }
  if (typeof heartsBroken !== 'boolean') return null;
  if (!isIntArray(heartsTaken, 4, 0, 13)) return null;
  if (qsTakenBy !== null && !isInt(qsTakenBy, 0, 3)) return null;
  if (!isIntArray(scores, 4, 0, 10000)) return null;
  if (handDelta !== null && !isIntArray(handDelta, 4, 0, 26)) return null;
  if (moonShooter !== null && !isInt(moonShooter, 0, 3)) return null;
  if (!isInt(moves, 0, 1e7)) return null;

  const st = x.stats;
  if (st !== null) {
    if (!isObj(st) || !Array.isArray(st.history) || st.history.length > 1001 || !st.history.every((r) => isIntArray(r, 4, 0, 10000))) return null;
    if (![st.queens, st.clean, st.moons].every((l) => isIntArray(l, 4, 0, 1000))) return null;
  }

  return x as unknown as HeartsView;
}

export function summary(v: HeartsView): ViewSummary {
  const scores = v.scores;
  if (v.phase === 'over') {
    const best = Math.min(...scores);
    const winners = scores.map((sc, i) => (sc === best ? i : -1)).filter((i) => i >= 0);
    const names = winners.map((w) => v.names[w] ?? `P${w + 1}`).join(' & ');
    return {
      toAct: [],
      scores,
      status: 'Final score',
      outcome: {
        winners,
        text: `${names} ${winners.length > 1 ? 'tie' : 'wins'} with ${best} points`,
      },
    };
  }

  if (v.phase === 'pass') {
    const toAct = v.passReady.map((done, i) => (!done ? i : -1)).filter((i) => i >= 0);
    return {
      toAct,
      scores,
      status: `Hand ${v.handNum + 1}: pass three cards ${v.passDir === 'across' ? 'across' : `to the ${v.passDir}`}`,
      outcome: null,
    };
  }

  if (v.phase === 'handOver') {
    const status =
      v.moonShooter !== null
        ? `${v.names[v.moonShooter]} shot the moon`
        : `Hand ${v.handNum + 1} is over`;
    return {
      toAct: [0, 1, 2, 3],
      scores,
      status,
      outcome: null,
      quiet: true,
    };
  }

  if (v.phase === 'trickDone') {
    const winner = v.names[v.turn] ?? 'Player';
    const pts = v.trick.reduce((acc, p) => acc + (suitOf(p.card) === 'H' ? 1 : p.card === 'QS' ? 13 : 0), 0);
    const handsEmpty = v.hands.every((h) => (typeof h === 'number' ? h === 0 : h.length === 0));
    return {
      toAct: handsEmpty ? [] : [v.turn],
      lingerMs: 1300, // the finished trick
      scores,
      status: `${winner} takes the trick${pts > 0 ? `: ${pts} ${pts === 1 ? 'point' : 'points'}` : ''}`,
      outcome: null,
    };
  }

  // phase === 'play'
  let status = `${v.names[v.turn]}'s turn`;
  if (v.trick.length === 0 && v.trickNum === 0) {
    status = `${v.names[v.turn]} opens with ${cardLabel('2C')}`;
  } else if (v.trick.length > 0) {
    const last = v.trick[v.trick.length - 1]!;
    status = `${v.names[last.seat]} played ${cardLabel(last.card)}`;
  }
  return {
    toAct: [v.turn],
    scores,
    status,
    outcome: null,
    lingerMs: v.trick.length > 0 ? 700 : undefined, // your card landing
  };
}

export const engine: GameEngine<HeartsState, HeartsAction, HeartsView, HeartsSettings> = {
  init: (players, st, seed) => init(players, st, seed),
  parseAction,
  apply,
  tick,
  view,
  parseView,
  summary,
  bot: (s, seat, level, rng) => botMove(view(s, seat), seat, level, rng),
  botDelayMs: 550,
};
