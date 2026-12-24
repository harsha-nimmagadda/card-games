/**
 * Crazy Eights (action-deck shedding game): pure, deterministic engine.
 * No DOM, no Math.random, no Date.now().
 */
import { makeRng, shuffle, type SeededRng } from '../rng';
import type { GameEngine, PlayerInfo, Seat, ViewSummary } from '../types';
import { bool, isInt, isObj, pick } from '../util';
import { botMove } from './bot';
import {
  COLOR_META,
  DECK_SIZE,
  cardColor,
  cardName,
  cardValue,
  handPoints,
  isCard,
  isColor,
  isWild,
  parseCards,
  removeCard,
  shuffledDeck,
  type CECard,
  type CardColor,
  type CardValue,
} from './cards';

export type ScoringMode = 'single' | '500';

export interface CESettings {
  scoring: ScoringMode;
  strictWild4: boolean;
  stacking: boolean;
}

export const DEFAULT_SETTINGS: CESettings = {
  scoring: 'single',
  strictWild4: true,
  stacking: false,
};

export function parseSettings(x: unknown): CESettings {
  const o = isObj(x) ? x : {};
  return {
    scoring: pick(o.scoring, ['single', '500'] as const, 'single'),
    strictWild4: bool(o.strictWild4, true),
    stacking: bool(o.stacking, false),
  };
}

export type CEAction =
  | { t: 'play'; card: CECard; color?: CardColor; call?: boolean }
  | { t: 'draw' }
  | { t: 'pass' }
  | { t: 'catch'; target: Seat }
  | { t: 'next' };

export type CEEvent =
  | { t: 'flip'; card: CECard; affected?: Seat; drew?: number }
  | {
      t: 'play';
      seat: Seat;
      card: CECard;
      color: CardColor;
      calledLast?: boolean;
      skipped?: Seat;
      penalty?: { seat: Seat; count: number };
    }
  /** Whether a drawn card could be played is private: it is never part of the event. */
  | { t: 'draw'; seat: Seat; count: number; stacked?: boolean }
  | { t: 'pass'; seat: Seat }
  | { t: 'catch'; catcher: Seat; target: Seat; count: number }
  | { t: 'stalemate'; winner: Seat };

export type CEPhase = 'play' | 'roundOver' | 'over';

/**
 * What everybody could conclude about a hand: whoever draws had no card of this colour or value and no eight; whoever
 * changes the colour had nothing in the old one. People may hold back, so it is likely rather than certain.
 * `fresh` = cards that joined the hand afterwards, about which nothing is known. Only public facts.
 */
export interface CELack {
  color: CardColor;
  value: CardValue | null;
  /** No eights either. */
  eights: boolean;
  fresh: number;
}

/** Match statistics per seat, for the results. */
export interface CEStats {
  /** Cards others had to draw because of this player's cards. */
  made: number[];
  /** Longest run of cards played without drawing any. */
  streak: number[];
  catches: number[];
  caught: number[];
  eights: number[];
  roundsWon: number[];
  /** Scores after each round. */
  history: number[][];
}

export interface CEState {
  names: string[];
  /** Seats that started as people: bots give them time to catch somebody. */
  people: boolean[];
  hands: CECard[][];
  drawPile: CECard[];
  discard: CECard[];
  currentColor: CardColor | null;
  dir: 1 | -1;
  turn: Seat;
  drawnCard: CECard | null;
  /** When that card was drawn. */
  drawnAt: number;
  pendingDraw: number;
  pendingKind: 'draw2' | 'wild4' | null;
  /** Who made the next player draw (stacking). */
  pendingBy: Seat;
  catchable: Seat | null;
  catchAt: number;
  lacks: CELack[][];
  scores: number[];
  round: number;
  roundWinner: Seat | null;
  roundPoints: number;
  roundOverAt: number;
  phase: CEPhase;
  stalledPasses: number;
  last: CEEvent | null;
  moves: number;
  settings: CESettings;
  stats: CEStats;
  /** Current run of cards per seat (see CEStats.streak). */
  runs: number[];
  rng: number;
}

export interface CEView {
  names: string[];
  hands: (CECard[] | number)[];
  drawCount: number;
  discardTop: CECard;
  /** The played cards, oldest first: everybody saw them. */
  pile: CECard[];
  currentColor: CardColor | null;
  dir: 1 | -1;
  turn: Seat;
  /** The player on turn has drawn a card and may play or keep it. */
  drew: boolean;
  /** That card; null for everybody else. */
  drawnCard: CECard | null;
  pendingDraw: number;
  pendingKind: 'draw2' | 'wild4' | null;
  catchable: Seat | null;
  lacks: CELack[][];
  scores: number[];
  round: number;
  roundWinner: Seat | null;
  roundPoints: number;
  phase: CEPhase;
  last: CEEvent | null;
  moves: number;
  settings: CESettings;
  /** Only once the match is over. */
  stats?: CEStats;
}

export const ROUND_OVER_MS = 9000;
/** A drawn card that cannot be played is kept by itself after this long, so its owner can look at it. */
export const DRAW_REST_MS = 1600;
/** Time people get to notice a missing call before a bot catches, and before the next bot plays on. */
export const CATCH_BOT_MS = 1300;
export const CATCH_WAIT_MS = 2600;
export const TARGET_SCORE = 500;

export function nextSeat(seat: Seat, dir: 1 | -1, n: number): Seat {
  return (seat + dir + n) % n;
}

/** Draw up to `count` cards from `drawPile`, reshuffling `discard` (all except top) as needed. */
function drawFromPiles(
  drawPile: readonly CECard[],
  discard: readonly CECard[],
  count: number,
  rng: SeededRng,
): { drawn: CECard[]; drawPile: CECard[]; discard: CECard[] } {
  let pile = drawPile.slice();
  let disc = discard.slice();
  const drawn: CECard[] = [];
  for (let i = 0; i < count; i++) {
    if (pile.length === 0) {
      if (disc.length <= 1) break;
      const top = disc[disc.length - 1]!;
      const under = disc.slice(0, -1);
      pile = shuffle(under, rng);
      disc = [top];
    }
    const card = pile.pop();
    if (!card) break;
    drawn.push(card);
  }
  return { drawn, drawPile: pile, discard: disc };
}

/** `seat` got `count` cards nobody else has seen. */
const gained = (lacks: CELack[][], seat: Seat, count: number): CELack[][] =>
  lacks.map((l, i) => (i === seat && count > 0 ? l.map((e) => ({ ...e, fresh: e.fresh + count })) : l));

/** `seat` played `card` and has `left` cards now. A card that contradicts what we knew must be one of the fresh ones. */
function played(lacks: CELack[][], seat: Seat, card: CECard, left: number): CELack[][] {
  return lacks.map((l, i) =>
    i !== seat
      ? l
      : l
          .map((e) => ((isWild(card) && e.eights) || cardColor(card) === e.color || cardValue(card) === e.value ? { ...e, fresh: e.fresh - 1 } : e))
          .map((e) => ({ ...e, fresh: Math.min(e.fresh, left) }))
          .filter((e) => e.fresh >= 0 && e.fresh < left),
  );
}

/** `seat` could not (or did not want to) match the top card. */
function lacking(lacks: CELack[][], seat: Seat, color: CardColor | null, value: CardValue | null, eights: boolean): CELack[][] {
  if (!color) return lacks;
  return lacks.map((l, i) => (i === seat ? [...l.filter((e) => e.color !== color || e.value !== value), { color, value, eights, fresh: 0 }].slice(-8) : l));
}

const bump = (a: number[], seat: Seat, by = 1): number[] => a.map((x, i) => (i === seat ? x + by : x));

/** Check if `card` can legally be played on a normal turn (no active draw stack). */
export function isNormalPlayable(
  card: CECard,
  discardTop: CECard,
  currentColor: CardColor | null,
  hand: readonly CECard[],
  strictWild4: boolean,
): boolean {
  if (card === 'W') return true;
  if (card === 'W4') {
    if (!strictWild4 || currentColor === null) return true;
    return !hand.some((c) => cardColor(c) === currentColor);
  }
  if (currentColor === null) return true;
  return cardColor(card) === currentColor || cardValue(card) === cardValue(discardTop);
}

/** Check if `card` is legal for `seat` to play given the current view (used by UI and bots). */
export function canPlayOnView(v: CEView, seat: Seat, card: CECard): boolean {
  if (v.phase !== 'play' || seat !== v.turn) return false;
  const hand = v.hands[seat];
  if (!Array.isArray(hand) || !hand.includes(card)) return false;
  if (v.drew && card !== v.drawnCard) return false;
  if (v.pendingDraw > 0) {
    if (v.pendingKind === 'draw2') return cardValue(card) === 'D';
    if (v.pendingKind === 'wild4') return card === 'W4';
    return false;
  }
  return isNormalPlayable(card, v.discardTop, v.currentColor, hand, v.settings.strictWild4);
}

/** Check if `card` is legal for `seat` to play in state `s`. */
export function canPlayCard(s: CEState, seat: Seat, card: CECard): boolean {
  if (s.phase !== 'play' || seat !== s.turn) return false;
  const hand = s.hands[seat]!;
  if (!hand.includes(card)) return false;
  if (s.drawnCard !== null && card !== s.drawnCard) return false;
  if (s.pendingDraw > 0) {
    if (s.pendingKind === 'draw2') return cardValue(card) === 'D';
    if (s.pendingKind === 'wild4') return card === 'W4';
    return false;
  }
  const top = s.discard[s.discard.length - 1]!;
  return isNormalPlayable(card, top, s.currentColor, hand, s.settings.strictWild4);
}

function startRound(
  names: string[],
  people: boolean[],
  scores: number[],
  round: number,
  settings: CESettings,
  rng: SeededRng,
  moves: number,
  stats: CEStats,
): CEState {
  const n = names.length;
  const deck = shuffledDeck(rng);
  const hands: CECard[][] = Array.from({ length: n }, () => []);
  for (let c = 0; c < 7; c++) {
    for (let i = 0; i < n; i++) {
      hands[i]!.push(deck.pop()!);
    }
  }
  // Flip first discard; if it's W4, put it back, reshuffle, and flip again.
  let top = deck.pop()!;
  while (top === 'W4') {
    deck.unshift(top);
    const reshuffled = shuffle(deck, rng);
    deck.splice(0, deck.length, ...reshuffled);
    top = deck.pop()!;
  }
  let drawPile = deck;
  let discard: CECard[] = [top];
  const first: Seat = (round - 1) % n;
  let dir: 1 | -1 = 1;
  let turn: Seat = first;
  const currentColor = cardColor(top);
  let pendingDraw = 0;
  let pendingKind: 'draw2' | 'wild4' | null = null;
  let last: CEEvent = { t: 'flip', card: top };

  const val = cardValue(top);
  if (val === 'S') {
    turn = nextSeat(first, dir, n);
    last = { t: 'flip', card: top, affected: first };
  } else if (val === 'R') {
    dir = -1;
    turn = nextSeat(first, dir, n);
    last = { t: 'flip', card: top, affected: first };
  } else if (val === 'D') {
    if (settings.stacking) {
      pendingDraw = 2;
      pendingKind = 'draw2';
      turn = first;
      last = { t: 'flip', card: top, affected: first };
    } else {
      const res = drawFromPiles(drawPile, discard, 2, rng);
      drawPile = res.drawPile;
      discard = res.discard;
      hands[first]!.push(...res.drawn);
      turn = nextSeat(first, dir, n);
      last = { t: 'flip', card: top, affected: first, drew: res.drawn.length };
    }
  }

  return {
    names,
    people,
    hands,
    drawPile,
    discard,
    currentColor,
    dir,
    turn,
    drawnCard: null,
    drawnAt: 0,
    pendingDraw,
    pendingKind,
    pendingBy: 0,
    catchable: null,
    catchAt: 0,
    lacks: Array.from({ length: n }, () => []),

    scores: scores.slice(),
    round,
    roundWinner: null,
    roundPoints: 0,
    roundOverAt: 0,
    phase: 'play',
    stalledPasses: 0,
    last,
    moves,
    settings,
    stats,
    runs: names.map(() => 0),
    rng: rng.state(),
  };
}

export function init(players: PlayerInfo[], settings: CESettings, seed: number, _now = 0): CEState {
  const rng = makeRng(seed);
  const names = players.map((p) => p.name);
  const zero = () => players.map(() => 0);
  const stats: CEStats = { made: zero(), streak: zero(), catches: zero(), caught: zero(), eights: zero(), roundsWon: zero(), history: [] };
  return startRound(names, players.map((p) => p.kind === 'human'), zero(), 1, settings, rng, 0, stats);
}

function finishRound(s: CEState, winner: Seat, now: number, patch: Partial<CEState>): CEState {
  const hands = patch.hands ?? s.hands;
  let roundPoints = 0;
  for (let i = 0; i < hands.length; i++) {
    if (i !== winner) roundPoints += handPoints(hands[i]!);
  }
  const scores = s.scores.slice();
  scores[winner] = scores[winner]! + roundPoints;
  const stats = patch.stats ?? s.stats;
  const matchOver = s.settings.scoring === 'single' || scores[winner]! >= TARGET_SCORE;
  return {
    ...s,
    ...patch,
    scores,
    stats: { ...stats, roundsWon: bump(stats.roundsWon, winner), history: [...stats.history, scores] },
    roundWinner: winner,
    roundPoints,
    roundOverAt: now,
    phase: matchOver ? 'over' : 'roundOver',
    drawnCard: null,
    pendingDraw: 0,
    pendingKind: null,
    catchable: null,
    moves: s.moves + 1,
  };
}

const nextRound = (s: CEState): CEState => startRound(s.names, s.people, s.scores, s.round + 1, s.settings, makeRng(s.rng), s.moves + 1, s.stats);

export function apply(s: CEState, seat: Seat, a: CEAction, now: number): CEState | null {
  const n = s.hands.length;
  if (seat < 0 || seat >= n) return null;

  if (a.t === 'next') {
    if (s.phase !== 'roundOver') return null;
    return nextRound(s);
  }

  if (s.phase !== 'play') return null;

  if (a.t === 'catch') {
    if (s.catchable === null || a.target !== s.catchable || seat === a.target) return null;
    const rng = makeRng(s.rng);
    const res = drawFromPiles(s.drawPile, s.discard, 2, rng);
    const hands = s.hands.map((h) => h.slice());
    hands[a.target]!.push(...res.drawn);
    return {
      ...s,
      hands,
      drawPile: res.drawPile,
      discard: res.discard,
      catchable: null,
      lacks: gained(s.lacks, a.target, res.drawn.length),
      runs: s.runs.map((x, i) => (i === a.target ? 0 : x)),
      stats: { ...s.stats, catches: bump(s.stats.catches, seat), caught: bump(s.stats.caught, a.target) },
      last: { t: 'catch', catcher: seat, target: a.target, count: res.drawn.length },
      moves: s.moves + 1,
      rng: rng.state(),
    };
  }

  if (seat !== s.turn) return null;

  if (a.t === 'pass') {
    if (s.drawnCard === null) return null;
    return {
      ...s,
      drawnCard: null,
      // Whoever keeps the card most likely could not play it either.
      lacks: s.lacks.map((l, i) => (i === seat && s.currentColor ? l.map((e, k) => (k === l.length - 1 ? { ...e, fresh: 0 } : e)) : l)),
      turn: nextSeat(seat, s.dir, n),
      last: { t: 'pass', seat },
      moves: s.moves + 1,
    };
  }

  if (a.t === 'draw') {
    if (s.drawnCard !== null) return null;
    const rng = makeRng(s.rng);
    const hands = s.hands.map((h) => h.slice());

    if (s.pendingDraw > 0) {
      const res = drawFromPiles(s.drawPile, s.discard, s.pendingDraw, rng);
      hands[seat]!.push(...res.drawn);
      return {
        ...s,
        hands,
        drawPile: res.drawPile,
        discard: res.discard,
        pendingDraw: 0,
        pendingKind: null,
        catchable: null,
        stalledPasses: 0,
        lacks: gained(s.lacks, seat, res.drawn.length),
        runs: s.runs.map((x, i) => (i === seat ? 0 : x)),
        stats: { ...s.stats, made: bump(s.stats.made, s.pendingBy, res.drawn.length) },
        turn: nextSeat(seat, s.dir, n),
        last: { t: 'draw', seat, count: res.drawn.length, stacked: true },
        moves: s.moves + 1,
        rng: rng.state(),
      };
    }

    const top = s.discard[s.discard.length - 1]!;
    const topValue = isWild(top) ? null : cardValue(top);
    const res = drawFromPiles(s.drawPile, s.discard, 1, rng);
    if (res.drawn.length === 0) {
      const stalled = s.stalledPasses + 1;
      if (stalled >= n) {
        // Complete stalemate: award round to player with lowest hand points (tie-break: fewest cards, seat order).
        let best = 0;
        let bestPts = handPoints(hands[0]!);
        for (let i = 1; i < n; i++) {
          const pts = handPoints(hands[i]!);
          if (pts < bestPts || (pts === bestPts && hands[i]!.length < hands[best]!.length)) {
            best = i;
            bestPts = pts;
          }
        }
        return finishRound(s, best, now, {
          hands,
          drawPile: res.drawPile,
          discard: res.discard,
          last: { t: 'stalemate', winner: best },
          rng: rng.state(),
        });
      }
      return {
        ...s,
        drawPile: res.drawPile,
        discard: res.discard,
        catchable: null,
        lacks: lacking(s.lacks, seat, s.currentColor, topValue, true),
        runs: s.runs.map((x, i) => (i === seat ? 0 : x)),
        stalledPasses: stalled,
        turn: nextSeat(seat, s.dir, n),
        last: { t: 'draw', seat, count: 0 },
        moves: s.moves + 1,
        rng: rng.state(),
      };
    }

    const card = res.drawn[0]!;
    hands[seat]!.push(card);
    // The turn stays here whether or not the card can be played: moving on at once would tell everybody.
    return {
      ...s,
      hands,
      drawPile: res.drawPile,
      discard: res.discard,
      drawnCard: card,
      drawnAt: now,
      catchable: null,
      lacks: gained(lacking(s.lacks, seat, s.currentColor, topValue, true), seat, 1),
      runs: s.runs.map((x, i) => (i === seat ? 0 : x)),
      stalledPasses: 0,
      last: { t: 'draw', seat, count: 1 },
      moves: s.moves + 1,
      rng: rng.state(),
    };
  }

  // a.t === 'play'
  if (!canPlayCard(s, seat, a.card)) return null;
  const wild = isWild(a.card);
  if (wild && !isColor(a.color)) return null;
  const nextColor: CardColor = wild ? a.color! : cardColor(a.card)!;
  const nextHand = removeCard(s.hands[seat]!, a.card);
  if (!nextHand) return null;

  const hands = s.hands.map((h, i) => (i === seat ? nextHand : h.slice()));
  let drawPile = s.drawPile;
  let discard = [...s.discard, a.card];
  const rng = makeRng(s.rng);
  const val = cardValue(a.card);
  let lacks = played(s.lacks, seat, a.card, nextHand.length);
  // Changing the colour gives away that nothing of the old one was left; an eight, that nothing else fitted.
  const top = s.discard[s.discard.length - 1]!;
  if (s.pendingDraw === 0 && s.drawnCard === null) {
    if (wild) lacks = lacking(lacks, seat, s.currentColor, val === 'W' && !isWild(top) ? cardValue(top) : null, false);
    else if (nextColor !== s.currentColor) lacks = lacking(lacks, seat, s.currentColor, null, false);
  }
  const runs = bump(s.runs, seat);
  let stats: CEStats = {
    ...s.stats,
    streak: s.stats.streak.map((x, i) => (i === seat ? Math.max(x, runs[seat]!) : x)),
    eights: wild ? bump(s.stats.eights, seat) : s.stats.eights,
  };
  const force = (victim: Seat, count: number): { seat: Seat; count: number } => {
    const res = drawFromPiles(drawPile, discard, count, rng);
    drawPile = res.drawPile;
    discard = res.discard;
    hands[victim]!.push(...res.drawn);
    lacks = gained(lacks, victim, res.drawn.length);
    runs[victim] = 0;
    stats = { ...stats, made: bump(stats.made, seat, res.drawn.length) };
    return { seat: victim, count: res.drawn.length };
  };

  // Winning play!
  if (nextHand.length === 0) {
    let penalty: { seat: Seat; count: number } | undefined;
    if (val === 'D' || val === 'W4') {
      penalty = force(nextSeat(seat, s.dir, n), s.pendingDraw + (val === 'W4' ? 4 : 2));
    }
    return finishRound(s, seat, now, {
      hands,
      drawPile,
      discard,
      currentColor: nextColor,
      lacks,
      runs,
      stats,
      stalledPasses: 0,
      last: { t: 'play', seat, card: a.card, color: nextColor, penalty },
      rng: rng.state(),
    });
  }

  // Last card call / catch window
  let catchable: Seat | null = null;
  let calledLast: boolean | undefined;
  if (nextHand.length === 1) {
    if (a.call) calledLast = true;
    else catchable = seat;
  }

  let dir = s.dir;
  let turn = nextSeat(seat, dir, n);
  let pendingDraw = s.pendingDraw;
  let pendingKind = s.pendingKind;
  let skipped: Seat | undefined;
  let penalty: { seat: Seat; count: number } | undefined;

  if (val === 'S') {
    skipped = turn;
    turn = nextSeat(turn, dir, n);
  } else if (val === 'R') {
    dir = dir === 1 ? -1 : 1;
    if (n === 2) {
      skipped = nextSeat(seat, dir, n);
      turn = seat;
    } else {
      turn = nextSeat(seat, dir, n);
    }
  } else if (val === 'D') {
    if (s.settings.stacking) {
      pendingDraw += 2;
      pendingKind = 'draw2';
    } else {
      penalty = force(turn, 2);
      turn = nextSeat(turn, dir, n);
    }
  } else if (val === 'W4') {
    if (s.settings.stacking) {
      pendingDraw += 4;
      pendingKind = 'wild4';
    } else {
      penalty = force(turn, 4);
      turn = nextSeat(turn, dir, n);
    }
  }

  return {
    ...s,
    hands,
    drawPile,
    discard,
    currentColor: nextColor,
    dir,
    turn,
    drawnCard: null,
    pendingDraw,
    pendingKind,
    pendingBy: seat,
    catchable,
    catchAt: now,
    lacks,
    runs,
    stats,
    stalledPasses: 0,
    last: {
      t: 'play',
      seat,
      card: a.card,
      color: nextColor,
      ...(calledLast ? { calledLast: true } : {}),
      ...(skipped !== undefined ? { skipped } : {}),
      ...(penalty ? { penalty } : {}),
    },
    moves: s.moves + 1,
    rng: rng.state(),
  };
}

export function tick(s: CEState, now: number): CEState | null {
  if (s.phase === 'roundOver' && now - s.roundOverAt >= ROUND_OVER_MS) {
    return nextRound(s);
  }
  if (s.phase === 'play' && s.drawnCard !== null && now - s.drawnAt >= DRAW_REST_MS && !canPlayCard(s, s.turn, s.drawnCard)) return apply(s, s.turn, { t: 'pass' }, now);
  return null;
}

export function view(s: CEState, seat: Seat | null): CEView {
  const revealAll = seat === null || s.phase !== 'play';
  const showDrawn = revealAll || seat === s.turn;
  return {
    names: s.names,
    hands: s.hands.map((h, i) => (revealAll || seat === i ? h.slice() : h.length)),
    drawCount: s.drawPile.length,
    discardTop: s.discard[s.discard.length - 1]!,
    pile: s.discard.slice(),
    currentColor: s.currentColor,
    dir: s.dir,
    turn: s.turn,
    drew: s.drawnCard !== null,
    drawnCard: showDrawn ? s.drawnCard : null,
    pendingDraw: s.pendingDraw,
    pendingKind: s.pendingKind,
    catchable: s.catchable,
    lacks: s.lacks.map((l) => l.map((e) => ({ ...e }))),

    scores: s.scores.slice(),
    round: s.round,
    roundWinner: s.roundWinner,
    roundPoints: s.roundPoints,
    phase: s.phase,
    last: s.last,
    moves: s.moves,
    settings: s.settings,
    ...(s.phase === 'over' ? { stats: s.stats } : {}),
  };
}

function parseEvent(x: unknown, n: number): CEEvent | null {
  if (!isObj(x)) return null;
  if (x.t === 'flip') {
    if (!isCard(x.card)) return null;
    if (x.affected !== undefined && !isInt(x.affected, 0, n - 1)) return null;
    if (x.drew !== undefined && !isInt(x.drew, 0, DECK_SIZE)) return null;
    return x as unknown as CEEvent;
  }
  if (x.t === 'play') {
    if (!isInt(x.seat, 0, n - 1) || !isCard(x.card) || !isColor(x.color)) return null;
    if (x.calledLast !== undefined && typeof x.calledLast !== 'boolean') return null;
    if (x.skipped !== undefined && !isInt(x.skipped, 0, n - 1)) return null;
    if (x.penalty !== undefined) {
      if (!isObj(x.penalty) || !isInt(x.penalty.seat, 0, n - 1) || !isInt(x.penalty.count, 0, DECK_SIZE)) return null;
    }
    return x as unknown as CEEvent;
  }
  if (x.t === 'draw') {
    if (!isInt(x.seat, 0, n - 1) || !isInt(x.count, 0, DECK_SIZE)) return null;
    if (x.playable !== undefined) return null;
    if (x.stacked !== undefined && typeof x.stacked !== 'boolean') return null;
    return x as unknown as CEEvent;
  }
  if (x.t === 'pass') {
    if (!isInt(x.seat, 0, n - 1)) return null;
    return x as unknown as CEEvent;
  }
  if (x.t === 'catch') {
    if (!isInt(x.catcher, 0, n - 1) || !isInt(x.target, 0, n - 1) || !isInt(x.count, 0, DECK_SIZE)) return null;
    return x as unknown as CEEvent;
  }
  if (x.t === 'stalemate') {
    if (!isInt(x.winner, 0, n - 1)) return null;
    return x as unknown as CEEvent;
  }
  return null;
}

export function parseView(x: unknown): CEView | null {
  if (!isObj(x)) return null;
  const {
    names,
    hands,
    drawCount,
    discardTop,
    pile,
    currentColor,
    dir,
    turn,
    drew,
    drawnCard,
    pendingDraw,
    pendingKind,
    catchable,
    lacks,
    scores,
    round,
    roundWinner,
    roundPoints,
    phase,
    last,
    moves,
    settings,
    stats,
  } = x;

  if (!Array.isArray(names) || names.length < 2 || names.length > 6) return null;
  const n = names.length;
  if (!names.every((s) => typeof s === 'string' && s.length <= 40)) return null;
  if (!Array.isArray(hands) || hands.length !== n) return null;
  if (!hands.every((h) => isInt(h, 0, DECK_SIZE) || parseCards(h, DECK_SIZE) !== null)) return null;
  if (!isInt(drawCount, 0, DECK_SIZE) || !isCard(discardTop) || parseCards(pile) === null || !(pile as CECard[]).length) return null;
  if (currentColor !== null && !isColor(currentColor)) return null;
  if (dir !== 1 && dir !== -1) return null;
  if (!isInt(turn, 0, n - 1)) return null;
  if (typeof drew !== 'boolean') return null;
  if (drawnCard !== null && !isCard(drawnCard)) return null;
  if (!isInt(pendingDraw, 0, DECK_SIZE)) return null;
  if (pendingKind !== null && pendingKind !== 'draw2' && pendingKind !== 'wild4') return null;
  if (catchable !== null && !isInt(catchable, 0, n - 1)) return null;
  if (
    !Array.isArray(lacks) ||
    lacks.length !== n ||
    !lacks.every((l) => Array.isArray(l) && l.length <= 8 && l.every((e) => isObj(e) && isColor(e.color) && (e.value === null || typeof e.value === 'string') && typeof e.eights === 'boolean' && isInt(e.fresh, 0, DECK_SIZE)))
  ) {
    return null;
  }
  if (!Array.isArray(scores) || scores.length !== n || !scores.every((sc) => isInt(sc, 0, 1e6))) return null;
  if (!isInt(round, 1, 1000)) return null;
  if (roundWinner !== null && !isInt(roundWinner, 0, n - 1)) return null;
  if (!isInt(roundPoints, 0, 1e5)) return null;
  if (phase !== 'play' && phase !== 'roundOver' && phase !== 'over') return null;
  if (last !== null && parseEvent(last, n) === null) return null;
  if (!isInt(moves, 0, 1e7)) return null;
  if (!isObj(settings)) return null;
  if (settings.scoring !== 'single' && settings.scoring !== '500') return null;
  if (typeof settings.strictWild4 !== 'boolean' || typeof settings.stacking !== 'boolean') return null;

  if (stats !== undefined && !validStats(stats, n)) return null;

  return x as unknown as CEView;
}

function validStats(x: unknown, n: number): boolean {
  if (!isObj(x)) return false;
  const row = (a: unknown) => Array.isArray(a) && a.length === n && a.every((v) => isInt(v, 0, 1e6));
  return [x.made, x.streak, x.catches, x.caught, x.eights, x.roundsWon].every(row) && Array.isArray(x.history) && x.history.length <= 1000 && x.history.every(row);
}

/** Why the round or match ended, in one line. */
export function endReason(v: CEView): string {
  const w = v.roundWinner;
  if (w === null) return '';
  const name = v.names[w]!;
  const pts = (n: number) => `${n} ${n === 1 ? 'point' : 'points'}`;
  const how =
    v.last?.t === 'stalemate'
      ? `Nobody could play and no cards were left to draw, so the smallest hand wins: ${name}.`
      : v.phase === 'over' && v.settings.scoring === 'single'
        ? `${name} got rid of every card first.`
        : `${name} got rid of every card and scores ${pts(v.roundPoints)}.`;
  if (v.settings.scoring === 'single') return `${how} The others were left with ${pts(v.roundPoints)}.`;
  return v.phase === 'over' ? `${how} That makes ${pts(v.scores[w]!)}, and ${TARGET_SCORE} wins the match.` : how;
}

export function eventText(v: CEView): string | undefined {
  const who = (s: Seat) => v.names[s] ?? `Player ${s + 1}`;
  const e = v.last;
  if (!e) return undefined;
  switch (e.t) {
    case 'flip': {
      const base = `First card: ${cardName(e.card)}`;
      if (e.affected === undefined) return base;
      const val = cardValue(e.card);
      return val === 'S' ? `The first card skips ${who(e.affected)}` : val === 'R' ? 'The first card turns the way round' : `The first card is a +2 for ${who(e.affected)}`;
    }
    case 'play': {
      let t = `${who(e.seat)}: ${cardName(e.card)}${isWild(e.card) ? `, now ${COLOR_META[e.color].name}` : ''}`;
      if (e.penalty) t += `. ${who(e.penalty.seat)} draws ${e.penalty.count}`;
      else if (e.skipped !== undefined) t += `. ${who(e.skipped)} is skipped`;
      if (e.calledLast) t += '. Last card!';
      return t;
    }
    case 'draw':
      return e.count === 0 ? `${who(e.seat)} cannot draw: no cards left` : e.stacked ? `${who(e.seat)} takes all ${e.count} cards` : `${who(e.seat)} draws a card`;
    case 'pass':
      return `${who(e.seat)} keeps the card`;
    case 'catch':
      return `${who(e.catcher)} catches ${who(e.target)}: no “Last card”, ${e.count} more cards`;
    case 'stalemate':
      return 'No cards left to draw';
  }
}

export function summary(v: CEView): ViewSummary {
  const n = v.names.length;
  const scores = v.scores;
  const single = v.settings.scoring === 'single';

  if (v.phase !== 'play') {
    const over = v.phase === 'over';
    const winner = v.roundWinner ?? 0;
    return {
      toAct: over ? [] : Array.from({ length: n }, (_, i) => i),
      scores,
      status: over ? `${v.names[winner]} wins the match` : `${v.names[winner]} wins round ${v.round}`,
      outcome: over ? { winners: [winner], text: endReason(v) } : null,
      ...(over ? { lingerMs: 2200 } : { quiet: true }),
    };
  }

  const toAct: Seat[] = [v.turn];
  if (v.catchable !== null) {
    for (let s = 0; s < n; s++) {
      if (s !== v.turn && s !== v.catchable) toAct.push(s);
    }
  }
  const e = v.last;
  // Pass & play: time to see what the move did, and to catch somebody who forgot to call.
  const lingerMs = v.catchable !== null ? CATCH_WAIT_MS + 200 : e?.t === 'pass' ? 500 : 1200;
  return { toAct, ...(single ? {} : { scores }), status: eventText(v), outcome: null, turnSeat: v.turn, lingerMs };
}

export function parseAction(x: unknown): CEAction | null {
  if (!isObj(x)) return null;
  if (x.t === 'play') {
    if (!isCard(x.card)) return null;
    if (x.color !== undefined && !isColor(x.color)) return null;
    if (x.call !== undefined && typeof x.call !== 'boolean') return null;
    return {
      t: 'play',
      card: x.card,
      ...(x.color !== undefined ? { color: x.color } : {}),
      ...(x.call !== undefined ? { call: x.call } : {}),
    };
  }
  if (x.t === 'draw') return { t: 'draw' };
  if (x.t === 'pass') return { t: 'pass' };
  if (x.t === 'catch') {
    if (!isInt(x.target, 0, 5)) return null;
    return { t: 'catch', target: x.target };
  }
  if (x.t === 'next') return { t: 'next' };
  return null;
}

export const engine: GameEngine<CEState, CEAction, CEView, CESettings> = {
  init,
  parseAction,
  apply,
  tick,
  view,
  parseView,
  summary,
  bot: botMove,
  botDelayMs: 850,
};
