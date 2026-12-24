/**
 * Spades: 4-player partnership trick-taking game (seats 0 & 2 vs 1 & 3).
 * Pure, deterministic engine (no DOM, no Math.random, no Date.now).
 */
import { cardLabel, isCard, parseCards, rankHigh, shuffledDeck, suitOf, SUITS, type Card, type Suit } from '../../cards/deck';
import { makeRng } from '../rng';
import type { GameEngine, PlayerInfo, Seat, ViewSummary } from '../types';
import { bool, isInt, isObj } from '../util';
import { botMove } from './bot';

export const TRICK_DONE_MS = 1500;
export const HAND_OVER_MS = 11000;
export const LOSE_FLOOR = -200;

export type SpadesPhase = 'bid' | 'play' | 'trickDone' | 'handOver' | 'over';

export interface SpadesSettings {
  target: 300 | 500;
  nil: boolean;
  bagsPenalty: boolean;
}

export const DEFAULT_SETTINGS: SpadesSettings = {
  target: 500,
  nil: true,
  bagsPenalty: true,
};

export function parseSettings(x: unknown): SpadesSettings {
  const o = isObj(x) ? x : {};
  return {
    target: o.target === 300 || o.target === 500 ? o.target : 500,
    nil: bool(o.nil, true),
    bagsPenalty: bool(o.bagsPenalty, true),
  };
}

export interface TrickCard {
  seat: Seat;
  card: Card;
}

export interface LastTrick {
  cards: TrickCard[];
  winner: Seat;
}

export interface NilResult {
  seat: Seat;
  made: boolean;
  tricks: number;
}

export interface TeamHandBreakdown {
  contract: number;
  tricks: number;
  overtricks: number;
  failedNilTricks: number;
  contractPoints: number;
  nilPoints: number;
  bagPenalty: number;
  delta: number;
  bagsAfter: number;
  scoreAfter: number;
  nils: NilResult[];
}

/** Facts for the results screen, by team. */
export interface SpadesStats {
  /** Team scores at the start and after every hand. */
  history: [number, number][];
  /** Hands with a contract that was kept, and all hands with one. */
  made: [number, number];
  bid: [number, number];
  nilsMade: [number, number];
  nils: [number, number];
  /** Extra tricks over the whole match. */
  bags: [number, number];
}

export interface SpadesState {
  stats: SpadesStats;
  names: string[];
  settings: SpadesSettings;
  phase: SpadesPhase;
  handNumber: number;
  dealer: Seat;
  turn: Seat;
  hands: Card[][];
  bids: (number | null)[];
  tricksWon: number[];
  trick: TrickCard[];
  trickWinner: Seat | null;
  lastTrick: LastTrick | null;
  spadesBroken: boolean;
  playedCards: Card[];
  /** Publicly observed voids: voids[seat][suitIndex], using SUITS order ['S','H','D','C']. */
  voids: boolean[][];
  teamScores: [number, number];
  teamBags: [number, number];
  handBreakdown: [TeamHandBreakdown, TeamHandBreakdown] | null;
  phaseAt: number;
  moves: number;
  lastEvent: string | null;
  rng: number;
}

export type SpadesAction =
  | { t: 'bid'; n: number }
  | { t: 'play'; card: Card }
  | { t: 'next' };

export interface SpadesView {
  names: string[];
  settings: SpadesSettings;
  phase: SpadesPhase;
  handNumber: number;
  dealer: Seat;
  turn: Seat;
  hands: (Card[] | number)[];
  bids: (number | null)[];
  tricksWon: number[];
  trick: TrickCard[];
  trickWinner: Seat | null;
  lastTrick: LastTrick | null;
  spadesBroken: boolean;
  playedCards: Card[];
  voids: boolean[][];
  teamScores: [number, number];
  teamBags: [number, number];
  handBreakdown: [TeamHandBreakdown, TeamHandBreakdown] | null;
  moves: number;
  timerMs: number;
  lastEvent: string | null;
  /** Only once the match is over. */
  stats: SpadesStats | null;
}

export const teamOf = (seat: Seat): 0 | 1 => (seat % 2 === 0 ? 0 : 1);
export const partnerOf = (seat: Seat): Seat => (seat + 2) % 4;
export const suitIndex = (s: Suit): number => SUITS.indexOf(s);

/** True if `challenger` beats `currentBest` given `leadSuit`. */
export function beats(challenger: Card, currentBest: Card, leadSuit: Suit): boolean {
  const sA = suitOf(challenger);
  const sB = suitOf(currentBest);
  if (sA === 'S' && sB !== 'S') return true;
  if (sA !== 'S' && sB === 'S') return false;
  if (sA === sB) return rankHigh(challenger) > rankHigh(currentBest);
  return sA === leadSuit && sB !== leadSuit;
}

/** Winning seat of a non-empty trick. */
export function trickWinner(trick: readonly TrickCard[]): Seat {
  const leadSuit = suitOf(trick[0]!.card)!;
  let best = trick[0]!;
  for (let i = 1; i < trick.length; i++) {
    const tc = trick[i]!;
    if (beats(tc.card, best.card, leadSuit)) best = tc;
  }
  return best.seat;
}

/** Cards from `hand` that are legal to play right now. */
export function legalCards(hand: readonly Card[], trick: readonly TrickCard[], spadesBroken: boolean): Card[] {
  if (trick.length === 0) {
    if (spadesBroken || hand.every((c) => suitOf(c) === 'S')) return hand.slice();
    return hand.filter((c) => suitOf(c) !== 'S');
  }
  const leadSuit = suitOf(trick[0]!.card)!;
  const follow = hand.filter((c) => suitOf(c) === leadSuit);
  return follow.length > 0 ? follow : hand.slice();
}

const SUIT_WORD: Record<Suit, string> = { S: 'spades', H: 'hearts', D: 'diamonds', C: 'clubs' };

/** Why a card may not be played now, in words for the player. Null if it may. */
export function whyNot(hand: readonly Card[], card: Card, trick: readonly TrickCard[], spadesBroken: boolean): string | null {
  if (legalCards(hand, trick, spadesBroken).includes(card)) return null;
  if (trick.length === 0) return 'Spades can only be led once one has been played';
  return `You still have ${SUIT_WORD[suitOf(trick[0]!.card)!]}, so you must play one`;
}

/** How a team stands in the hand being played: tricks that count for its bid, and whether the bid is settled. */
export function contractOf(v: Pick<SpadesView, 'bids' | 'tricksWon'>, team: 0 | 1): { bid: number; won: number; state: 'open' | 'made' | 'set' | 'none' } {
  const seats = [team, team + 2];
  const bidders = seats.filter((s) => (v.bids[s] ?? 0) > 0);
  const bid = bidders.reduce((a, s) => a + v.bids[s]!, 0);
  const won = bidders.reduce((a, s) => a + v.tricksWon[s]!, 0);
  const left = 13 - v.tricksWon.reduce((a, b) => a + b, 0);
  return { bid, won, state: bid === 0 ? 'none' : won >= bid ? 'made' : won + left < bid ? 'set' : 'open' };
}

function dealHand(seed: number, dealer: Seat): { hands: Card[][]; rng: number } {
  const rng = makeRng(seed);
  const deck = shuffledDeck(rng);
  const hands: Card[][] = [[], [], [], []];
  for (let i = 0; i < 52; i++) {
    hands[(dealer + 1 + i) % 4]!.push(deck[i]!);
  }
  return { hands, rng: rng.state() };
}

export function init(players: PlayerInfo[], settings: SpadesSettings, seed: number, now = 0): SpadesState {
  if (players.length !== 4) throw new Error('Spades requires exactly 4 players');
  const st = parseSettings(settings);
  const rng = makeRng(seed);
  const dealer = rng.int(4);
  const dealt = dealHand(rng.state(), dealer);
  return {
    stats: { history: [[0, 0]], made: [0, 0], bid: [0, 0], nilsMade: [0, 0], nils: [0, 0], bags: [0, 0] },
    names: players.map((p) => p.name),
    settings: st,
    phase: 'bid',
    handNumber: 1,
    dealer,
    turn: (dealer + 1) % 4,
    hands: dealt.hands,
    bids: [null, null, null, null],
    tricksWon: [0, 0, 0, 0],
    trick: [],
    trickWinner: null,
    lastTrick: null,
    spadesBroken: false,
    playedCards: [],
    voids: [0, 1, 2, 3].map(() => [false, false, false, false]),
    teamScores: [0, 0],
    teamBags: [0, 0],
    handBreakdown: null,
    phaseAt: now,
    moves: 0,
    lastEvent: null,
    rng: dealt.rng,
  };
}

function scoreTeam(
  team: 0 | 1,
  bids: readonly (number | null)[],
  tricksWon: readonly number[],
  prevScore: number,
  prevBags: number,
  bagsPenaltyOn: boolean,
): TeamHandBreakdown {
  const s0 = team;
  const s1 = team + 2;
  const b0 = bids[s0]!;
  const b1 = bids[s1]!;
  const contract = (b0 > 0 ? b0 : 0) + (b1 > 0 ? b1 : 0);

  const nils: NilResult[] = [];
  if (b0 === 0) nils.push({ seat: s0, made: tricksWon[s0]! === 0, tricks: tricksWon[s0]! });
  if (b1 === 0) nils.push({ seat: s1, made: tricksWon[s1]! === 0, tricks: tricksWon[s1]! });

  const tricks = (b0 > 0 ? tricksWon[s0]! : 0) + (b1 > 0 ? tricksWon[s1]! : 0);
  const failedNilTricks = nils.reduce((acc, n) => acc + (n.made ? 0 : n.tricks), 0);
  const overtricks = contract > 0 && tricks >= contract ? tricks - contract : 0;
  const contractPoints = contract === 0 ? 0 : tricks >= contract ? contract * 10 + overtricks : -contract * 10;
  const nilPoints = nils.reduce((acc, n) => acc + (n.made ? 100 : -100), 0);

  let bags = prevBags + overtricks + failedNilTricks;
  let bagPenalty = 0;
  if (bagsPenaltyOn) {
    while (bags >= 10) {
      bagPenalty -= 100;
      bags -= 10;
    }
  }
  const delta = contractPoints + nilPoints + bagPenalty;
  return {
    contract,
    tricks,
    overtricks,
    failedNilTricks,
    contractPoints,
    nilPoints,
    bagPenalty,
    delta,
    bagsAfter: bags,
    scoreAfter: prevScore + delta,
    nils,
  };
}

export function isGameOver(scores: readonly [number, number], target: number): boolean {
  const reached = scores[0] >= target || scores[1] >= target || scores[0] <= LOSE_FLOOR || scores[1] <= LOSE_FLOOR;
  return reached && scores[0] !== scores[1];
}

function advanceFromHandOver(s: SpadesState, now: number): SpadesState {
  if (isGameOver(s.teamScores, s.settings.target)) {
    return {
      ...s,
      phase: 'over',
      phaseAt: now,
      moves: s.moves + 1,
      lastEvent: null,
    };
  }
  const dealer = (s.dealer + 1) % 4;
  const dealt = dealHand(s.rng, dealer);
  return {
    ...s,
    phase: 'bid',
    handNumber: s.handNumber + 1,
    dealer,
    turn: (dealer + 1) % 4,
    hands: dealt.hands,
    bids: [null, null, null, null],
    tricksWon: [0, 0, 0, 0],
    trick: [],
    trickWinner: null,
    lastTrick: null,
    spadesBroken: false,
    playedCards: [],
    voids: [0, 1, 2, 3].map(() => [false, false, false, false]),
    handBreakdown: null,
    phaseAt: now,
    moves: s.moves + 1,
    lastEvent: `Hand ${s.handNumber + 1} dealt`,
    rng: dealt.rng,
  };
}

export function apply(s: SpadesState, seat: Seat, a: SpadesAction, now = 0): SpadesState | null {
  if (seat < 0 || seat >= 4) return null;

  if (a.t === 'bid') {
    if (s.phase !== 'bid' || seat !== s.turn || s.bids[seat] !== null) return null;
    const minBid = s.settings.nil ? 0 : 1;
    if (!isInt(a.n, minBid, 13)) return null;
    const bids = s.bids.slice();
    bids[seat] = a.n;
    const allBid = bids.every((b) => b !== null);
    const nextTurn = (seat + 1) % 4;
    return {
      ...s,
      bids,
      phase: allBid ? 'play' : 'bid',
      turn: allBid ? (s.dealer + 1) % 4 : nextTurn,
      phaseAt: now,
      moves: s.moves + 1,
      lastEvent: `${s.names[seat]} bids ${a.n === 0 ? 'Nil' : a.n}`,
    };
  }

  if (a.t === 'play') {
    if (s.phase !== 'play' || seat !== s.turn) return null;
    const hand = s.hands[seat]!;
    const legal = legalCards(hand, s.trick, s.spadesBroken);
    if (!legal.includes(a.card)) return null;

    const hands = s.hands.map((h, i) => (i === seat ? h.filter((c) => c !== a.card) : h));
    const voids = s.voids.map((row) => row.slice());
    if (s.trick.length > 0) {
      const leadSuit = suitOf(s.trick[0]!.card)!;
      if (suitOf(a.card) !== leadSuit) {
        voids[seat]![suitIndex(leadSuit)] = true;
      }
    }

    const trick: TrickCard[] = [...s.trick, { seat, card: a.card }];
    const playedCards = [...s.playedCards, a.card];
    const spadesBroken = s.spadesBroken || suitOf(a.card) === 'S';

    if (trick.length < 4) {
      return {
        ...s,
        hands,
        voids,
        trick,
        playedCards,
        spadesBroken,
        turn: (seat + 1) % 4,
        phaseAt: now,
        moves: s.moves + 1,
        lastEvent: `${s.names[seat]} played ${cardLabel(a.card)}`,
      };
    }

    const winner = trickWinner(trick);
    const tricksWon = s.tricksWon.slice();
    tricksWon[winner] = tricksWon[winner]! + 1;
    return {
      ...s,
      hands,
      voids,
      trick,
      playedCards,
      spadesBroken,
      tricksWon,
      trickWinner: winner,
      lastTrick: { cards: trick, winner },
      phase: 'trickDone',
      turn: winner,
      phaseAt: now,
      moves: s.moves + 1,
      lastEvent: `${s.names[winner]} takes the trick`,
    };
  }

  if (a.t === 'next') {
    if (s.phase !== 'handOver') return null;
    return advanceFromHandOver(s, now);
  }

  return null;
}

export function tick(s: SpadesState, now: number): SpadesState | null {
  if (s.phase === 'trickDone' && now - s.phaseAt >= TRICK_DONE_MS) {
    const totalTricks = s.tricksWon.reduce((a, b) => a + b, 0);
    if (totalTricks === 13) {
      const t0 = scoreTeam(0, s.bids, s.tricksWon, s.teamScores[0], s.teamBags[0], s.settings.bagsPenalty);
      const t1 = scoreTeam(1, s.bids, s.tricksWon, s.teamScores[1], s.teamBags[1], s.settings.bagsPenalty);
      const add = (old: [number, number], f: (t: TeamHandBreakdown) => number): [number, number] => [old[0] + f(t0), old[1] + f(t1)];
      const st = s.stats;
      return {
        ...s,
        stats: {
          history: [...st.history, [t0.scoreAfter, t1.scoreAfter]],
          made: add(st.made, (t) => (t.contract > 0 && t.tricks >= t.contract ? 1 : 0)),
          bid: add(st.bid, (t) => (t.contract > 0 ? 1 : 0)),
          nilsMade: add(st.nilsMade, (t) => t.nils.filter((n) => n.made).length),
          nils: add(st.nils, (t) => t.nils.length),
          bags: add(st.bags, (t) => t.overtricks + t.failedNilTricks),
        },
        phase: 'handOver',
        trick: [],
        trickWinner: null,
        teamScores: [t0.scoreAfter, t1.scoreAfter],
        teamBags: [t0.bagsAfter, t1.bagsAfter],
        handBreakdown: [t0, t1],
        phaseAt: now,
        moves: s.moves + 1,
        lastEvent: `Hand ${s.handNumber} is over`,
      };
    }
    return {
      ...s,
      phase: 'play',
      trick: [],
      turn: s.trickWinner!,
      trickWinner: null,
      phaseAt: now,
      moves: s.moves + 1,
    };
  }
  if (s.phase === 'handOver' && now - s.phaseAt >= HAND_OVER_MS) {
    return advanceFromHandOver(s, now);
  }
  return null;
}

export function view(s: SpadesState, seat: Seat | null): SpadesView {
  const revealAll = seat === null || s.phase === 'handOver' || s.phase === 'over';
  return {
    names: s.names.slice(),
    settings: { ...s.settings },
    phase: s.phase,
    handNumber: s.handNumber,
    dealer: s.dealer,
    turn: s.turn,
    hands: s.hands.map((h, i) => (revealAll || seat === i ? h.slice() : h.length)),
    bids: s.bids.slice(),
    tricksWon: s.tricksWon.slice(),
    trick: s.trick.map((tc) => ({ ...tc })),
    trickWinner: s.trickWinner,
    lastTrick: s.lastTrick ? { cards: s.lastTrick.cards.map((tc) => ({ ...tc })), winner: s.lastTrick.winner } : null,
    spadesBroken: s.spadesBroken,
    playedCards: s.playedCards.slice(),
    voids: s.voids.map((r) => r.slice()),
    teamScores: [s.teamScores[0], s.teamScores[1]],
    teamBags: [s.teamBags[0], s.teamBags[1]],
    handBreakdown: s.handBreakdown
      ? [
          { ...s.handBreakdown[0], nils: s.handBreakdown[0].nils.map((n) => ({ ...n })) },
          { ...s.handBreakdown[1], nils: s.handBreakdown[1].nils.map((n) => ({ ...n })) },
        ]
      : null,
    moves: s.moves,
    timerMs: s.phase === 'trickDone' ? TRICK_DONE_MS : s.phase === 'handOver' ? HAND_OVER_MS : 0,
    lastEvent: s.lastEvent,
    stats: s.phase === 'over' ? s.stats : null,
  };
}

const PHASES: readonly SpadesPhase[] = ['bid', 'play', 'trickDone', 'handOver', 'over'];

function isTrickCard(x: unknown): x is TrickCard {
  return isObj(x) && isInt(x.seat, 0, 3) && isCard(x.card);
}

function isTeamBreakdown(x: unknown): x is TeamHandBreakdown {
  if (!isObj(x)) return false;
  if (
    !isInt(x.contract, 0, 26) ||
    !isInt(x.tricks, 0, 13) ||
    !isInt(x.overtricks, 0, 13) ||
    !isInt(x.failedNilTricks, 0, 13) ||
    !isInt(x.contractPoints, -260, 260) ||
    !isInt(x.nilPoints, -200, 200) ||
    !isInt(x.bagPenalty, -500, 0) ||
    !isInt(x.delta, -1000, 1000) ||
    !isInt(x.bagsAfter, 0, 999) ||
    !isInt(x.scoreAfter, -10000, 10000)
  ) {
    return false;
  }
  if (!Array.isArray(x.nils) || x.nils.length > 2) return false;
  return x.nils.every((n) => isObj(n) && isInt(n.seat, 0, 3) && typeof n.made === 'boolean' && isInt(n.tricks, 0, 13));
}

export function parseView(x: unknown): SpadesView | null {
  if (!isObj(x)) return null;
  const {
    names,
    settings,
    phase,
    handNumber,
    dealer,
    turn,
    hands,
    bids,
    tricksWon,
    trick,
    trickWinner: tw,
    lastTrick,
    spadesBroken,
    playedCards,
    voids,
    teamScores,
    teamBags,
    handBreakdown,
    moves,
    timerMs,
    lastEvent,
  } = x;

  if (!Array.isArray(names) || names.length !== 4 || !names.every((s) => typeof s === 'string' && s.length <= 40)) return null;
  if (!isObj(settings) || (settings.target !== 300 && settings.target !== 500) || typeof settings.nil !== 'boolean' || typeof settings.bagsPenalty !== 'boolean') {
    return null;
  }
  if (typeof phase !== 'string' || !PHASES.includes(phase as SpadesPhase)) return null;
  if (!isInt(handNumber, 1, 1000) || !isInt(dealer, 0, 3) || !isInt(turn, 0, 3)) return null;
  if (!Array.isArray(hands) || hands.length !== 4 || !hands.every((h) => isInt(h, 0, 13) || parseCards(h, 13) !== null)) return null;
  if (!Array.isArray(bids) || bids.length !== 4 || !bids.every((b) => b === null || isInt(b, 0, 13))) return null;
  if (!Array.isArray(tricksWon) || tricksWon.length !== 4 || !tricksWon.every((w) => isInt(w, 0, 13))) return null;
  if (!Array.isArray(trick) || trick.length > 4 || !trick.every(isTrickCard)) return null;
  if (tw !== null && !isInt(tw, 0, 3)) return null;
  if (lastTrick !== null) {
    if (!isObj(lastTrick) || !Array.isArray(lastTrick.cards) || lastTrick.cards.length !== 4 || !lastTrick.cards.every(isTrickCard) || !isInt(lastTrick.winner, 0, 3)) {
      return null;
    }
  }
  if (typeof spadesBroken !== 'boolean') return null;
  if (parseCards(playedCards, 52) === null) return null;
  if (!Array.isArray(voids) || voids.length !== 4 || !voids.every((r) => Array.isArray(r) && r.length === 4 && r.every((b) => typeof b === 'boolean'))) {
    return null;
  }
  if (!Array.isArray(teamScores) || teamScores.length !== 2 || !teamScores.every((n) => isInt(n, -10000, 10000))) return null;
  if (!Array.isArray(teamBags) || teamBags.length !== 2 || !teamBags.every((n) => isInt(n, 0, 999))) return null;
  if (handBreakdown !== null) {
    if (!Array.isArray(handBreakdown) || handBreakdown.length !== 2 || !isTeamBreakdown(handBreakdown[0]) || !isTeamBreakdown(handBreakdown[1])) return null;
  }
  if (!isInt(moves, 0, 1e7) || !isInt(timerMs, 0, 60000)) return null;
  if (lastEvent !== null && (typeof lastEvent !== 'string' || lastEvent.length > 160)) return null;

  const st = x.stats;
  if (st !== null) {
    const pair = (p: unknown, lo: number, hi: number): boolean => Array.isArray(p) && p.length === 2 && p.every((n) => isInt(n, lo, hi));
    if (!isObj(st) || !Array.isArray(st.history) || st.history.length > 1001 || !st.history.every((r) => pair(r, -10000, 10000))) return null;
    if (![st.made, st.bid, st.nilsMade, st.nils, st.bags].every((p) => pair(p, 0, 13000))) return null;
  }

  return x as unknown as SpadesView;
}

export function summary(v: SpadesView): ViewSummary {
  const scores = [v.teamScores[0], v.teamScores[1], v.teamScores[0], v.teamScores[1]];
  const status = v.phase === 'over' ? 'Final score' : (v.lastEvent ?? (v.phase === 'bid' ? `${v.names[v.turn]} bids first` : `${v.names[v.turn]} leads`));

  if (v.phase !== 'over') {
    const toAct = v.phase === 'bid' || v.phase === 'play' ? [v.turn] : v.phase === 'handOver' ? [0, 1, 2, 3] : [];
    return { toAct, scores, status, outcome: null, quiet: v.phase === 'handOver', lingerMs: v.phase === 'play' && v.trick.length > 0 ? 700 : v.phase === 'bid' && v.bids.some((b) => b !== null) ? 500 : undefined };
  }

  const [s0, s1] = v.teamScores;
  const winners = s0 > s1 ? [0, 2] : s1 > s0 ? [1, 3] : [];
  const target = v.settings.target;
  const score = `${Math.max(s0, s1)} to ${Math.min(s0, s1)}`;
  const fell = ([0, 1] as const).find((t) => v.teamScores[t] <= LOSE_FLOOR);
  const text = !winners.length
    ? `Both sides have ${s0}`
    : Math.max(s0, s1) < target && fell !== undefined
      ? `${v.names[fell]} & ${v.names[fell + 2]} fell to ${LOSE_FLOOR}: ${score}`.replace(/-/g, '−')
      : Math.min(s0, s1) >= target
        ? `Both sides passed ${target}: ${score}`
        : `First to ${target}: ${score}`.replace(/-/g, '−');
  const title = winners.length ? `${winners.map((s) => v.names[s]).join(' & ')} win` : undefined;

  return {
    toAct: [],
    scores,
    status,
    outcome: { winners, text, title },
  };
}

export const engine: GameEngine<SpadesState, SpadesAction, SpadesView, SpadesSettings> = {
  init: (players, st, seed, now) => init(players, st, seed, now),
  parseAction(x) {
    if (!isObj(x)) return null;
    if (x.t === 'bid' && isInt(x.n, 0, 13)) return { t: 'bid', n: x.n };
    if (x.t === 'play' && isCard(x.card)) return { t: 'play', card: x.card };
    if (x.t === 'next') return { t: 'next' };
    return null;
  },
  apply,
  tick,
  view,
  parseView,
  summary,
  bot: (s, seat, level, rng) => botMove(view(s, seat), seat, level, rng),
  botDelayMs: 650,
};
