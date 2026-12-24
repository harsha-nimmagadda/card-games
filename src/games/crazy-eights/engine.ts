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
  | { t: 'draw'; seat: Seat; count: number; playable?: boolean; stacked?: boolean }
  | { t: 'pass'; seat: Seat }
  | { t: 'catch'; catcher: Seat; target: Seat; count: number }
  | { t: 'stalemate'; winner: Seat };

export type CEPhase = 'play' | 'roundOver' | 'over';

export interface CEState {
  names: string[];
  hasHumans: boolean;
  hands: CECard[][];
  drawPile: CECard[];
  discard: CECard[];
  currentColor: CardColor | null;
  dir: 1 | -1;
  turn: Seat;
  drawnCard: CECard | null;
  pendingDraw: number;
  pendingKind: 'draw2' | 'wild4' | null;
  catchable: Seat | null;
  voidColors: CardColor[][];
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
  rng: number;
}

export interface CEView {
  names: string[];
  hands: (CECard[] | number)[];
  drawCount: number;
  discardTop: CECard;
  discardCount: number;
  currentColor: CardColor | null;
  dir: 1 | -1;
  turn: Seat;
  canPlayDrawn: boolean;
  drawnCard: CECard | null;
  pendingDraw: number;
  pendingKind: 'draw2' | 'wild4' | null;
  catchable: Seat | null;
  voidColors: CardColor[][];
  scores: number[];
  round: number;
  roundWinner: Seat | null;
  roundPoints: number;
  phase: CEPhase;
  last: CEEvent | null;
  moves: number;
  settings: CESettings;
}

export const ROUND_OVER_MS = 5000;
const TARGET_SCORE = 500;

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

function addVoid(voidColors: CardColor[][], seat: Seat, color: CardColor | null): CardColor[][] {
  if (!color || voidColors[seat]!.includes(color)) return voidColors;
  const out = voidColors.map((v) => v.slice());
  out[seat]!.push(color);
  return out;
}

function clearVoid(voidColors: CardColor[][], seat: Seat, color: CardColor | null): CardColor[][] {
  if (!color || !voidColors[seat]!.includes(color)) return voidColors;
  const out = voidColors.map((v) => v.slice());
  out[seat] = out[seat]!.filter((c) => c !== color);
  return out;
}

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
  if (v.canPlayDrawn) {
    if (v.drawnCard !== null && card !== v.drawnCard) return false;
  }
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
  hasHumans: boolean,
  scores: number[],
  round: number,
  settings: CESettings,
  rng: SeededRng,
  moves: number,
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
    hasHumans,
    hands,
    drawPile,
    discard,
    currentColor,
    dir,
    turn,
    drawnCard: null,
    pendingDraw,
    pendingKind,
    catchable: null,
    voidColors: Array.from({ length: n }, () => []),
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
    rng: rng.state(),
  };
}

export function init(players: PlayerInfo[], settings: CESettings, seed: number, _now = 0): CEState {
  const rng = makeRng(seed);
  const names = players.map((p) => p.name);
  const hasHumans = players.some((p) => p.kind === 'human');
  const scores = players.map(() => 0);
  return startRound(names, hasHumans, scores, 1, settings, rng, 0);
}

function finishRound(s: CEState, winner: Seat, now: number, patch: Partial<CEState>): CEState {
  const hands = patch.hands ?? s.hands;
  let roundPoints = 0;
  for (let i = 0; i < hands.length; i++) {
    if (i !== winner) roundPoints += handPoints(hands[i]!);
  }
  const scores = s.scores.slice();
  scores[winner] = scores[winner]! + roundPoints;
  const matchOver = s.settings.scoring === 'single' || scores[winner]! >= TARGET_SCORE;
  return {
    ...s,
    ...patch,
    scores,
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

export function apply(s: CEState, seat: Seat, a: CEAction, now: number): CEState | null {
  const n = s.hands.length;
  if (seat < 0 || seat >= n) return null;

  if (a.t === 'next') {
    if (s.phase !== 'roundOver') return null;
    const rng = makeRng(s.rng);
    return startRound(s.names, s.hasHumans, s.scores, s.round + 1, s.settings, rng, s.moves + 1);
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
      last: { t: 'catch', catcher: seat, target: a.target, count: res.drawn.length },
      moves: s.moves + 1,
      rng: rng.state(),
    };
  }

  if (seat !== s.turn) return null;

  if (a.t === 'pass') {
    if (s.drawnCard === null) return null;
    const voidColors = addVoid(s.voidColors, seat, s.currentColor);
    return {
      ...s,
      drawnCard: null,
      voidColors,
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
        turn: nextSeat(seat, s.dir, n),
        last: { t: 'draw', seat, count: res.drawn.length, stacked: true },
        moves: s.moves + 1,
        rng: rng.state(),
      };
    }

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
        voidColors: addVoid(s.voidColors, seat, s.currentColor),
        stalledPasses: stalled,
        turn: nextSeat(seat, s.dir, n),
        last: { t: 'draw', seat, count: 0 },
        moves: s.moves + 1,
        rng: rng.state(),
      };
    }

    const card = res.drawn[0]!;
    hands[seat]!.push(card);
    const top = res.discard[res.discard.length - 1]!;
    const playable = isNormalPlayable(card, top, s.currentColor, hands[seat]!, s.settings.strictWild4);
    if (playable) {
      return {
        ...s,
        hands,
        drawPile: res.drawPile,
        discard: res.discard,
        drawnCard: card,
        catchable: null,
        stalledPasses: 0,
        last: { t: 'draw', seat, count: 1, playable: true },
        moves: s.moves + 1,
        rng: rng.state(),
      };
    }
    return {
      ...s,
      hands,
      drawPile: res.drawPile,
      discard: res.discard,
      drawnCard: null,
      catchable: null,
      voidColors: addVoid(s.voidColors, seat, s.currentColor),
      stalledPasses: 0,
      turn: nextSeat(seat, s.dir, n),
      last: { t: 'draw', seat, count: 1, playable: false },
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
  const voidColors = wild ? s.voidColors : clearVoid(s.voidColors, seat, nextColor);
  const val = cardValue(a.card);

  // Winning play!
  if (nextHand.length === 0) {
    let penalty: { seat: Seat; count: number } | undefined;
    if (val === 'D' || val === 'W4') {
      const victim = nextSeat(seat, s.dir, n);
      const count = s.pendingDraw + (val === 'W4' ? 4 : 2);
      const res = drawFromPiles(drawPile, discard, count, rng);
      drawPile = res.drawPile;
      discard = res.discard;
      hands[victim]!.push(...res.drawn);
      penalty = { seat: victim, count: res.drawn.length };
    }
    return finishRound(s, seat, now, {
      hands,
      drawPile,
      discard,
      currentColor: nextColor,
      voidColors,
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
      const victim = turn;
      const res = drawFromPiles(drawPile, discard, 2, rng);
      drawPile = res.drawPile;
      discard = res.discard;
      hands[victim]!.push(...res.drawn);
      penalty = { seat: victim, count: res.drawn.length };
      turn = nextSeat(victim, dir, n);
    }
  } else if (val === 'W4') {
    if (s.settings.stacking) {
      pendingDraw += 4;
      pendingKind = 'wild4';
    } else {
      const victim = turn;
      const res = drawFromPiles(drawPile, discard, 4, rng);
      drawPile = res.drawPile;
      discard = res.discard;
      hands[victim]!.push(...res.drawn);
      penalty = { seat: victim, count: res.drawn.length };
      turn = nextSeat(victim, dir, n);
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
    catchable,
    voidColors,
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
    const rng = makeRng(s.rng);
    return startRound(s.names, s.hasHumans, s.scores, s.round + 1, s.settings, rng, s.moves + 1);
  }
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
    discardCount: s.discard.length,
    currentColor: s.currentColor,
    dir: s.dir,
    turn: s.turn,
    canPlayDrawn: s.drawnCard !== null,
    drawnCard: showDrawn ? s.drawnCard : null,
    pendingDraw: s.pendingDraw,
    pendingKind: s.pendingKind,
    catchable: s.catchable,
    voidColors: s.voidColors.map((v) => v.slice()),
    scores: s.scores.slice(),
    round: s.round,
    roundWinner: s.roundWinner,
    roundPoints: s.roundPoints,
    phase: s.phase,
    last: s.last,
    moves: s.moves,
    settings: s.settings,
  };
}

function parseEvent(x: unknown, n: number): CEEvent | null {
  if (!isObj(x)) return null;
  if (x.t === 'flip') {
    if (!isCard(x.card)) return null;
    if (x.affected !== undefined && !isInt(x.affected, 0, n - 1)) return null;
    if (x.drew !== undefined && !isInt(x.drew, 0, 108)) return null;
    return x as unknown as CEEvent;
  }
  if (x.t === 'play') {
    if (!isInt(x.seat, 0, n - 1) || !isCard(x.card) || !isColor(x.color)) return null;
    if (x.calledLast !== undefined && typeof x.calledLast !== 'boolean') return null;
    if (x.skipped !== undefined && !isInt(x.skipped, 0, n - 1)) return null;
    if (x.penalty !== undefined) {
      if (!isObj(x.penalty) || !isInt(x.penalty.seat, 0, n - 1) || !isInt(x.penalty.count, 0, 108)) return null;
    }
    return x as unknown as CEEvent;
  }
  if (x.t === 'draw') {
    if (!isInt(x.seat, 0, n - 1) || !isInt(x.count, 0, 108)) return null;
    if (x.playable !== undefined && typeof x.playable !== 'boolean') return null;
    if (x.stacked !== undefined && typeof x.stacked !== 'boolean') return null;
    return x as unknown as CEEvent;
  }
  if (x.t === 'pass') {
    if (!isInt(x.seat, 0, n - 1)) return null;
    return x as unknown as CEEvent;
  }
  if (x.t === 'catch') {
    if (!isInt(x.catcher, 0, n - 1) || !isInt(x.target, 0, n - 1) || !isInt(x.count, 0, 108)) return null;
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
    discardCount,
    currentColor,
    dir,
    turn,
    canPlayDrawn,
    drawnCard,
    pendingDraw,
    pendingKind,
    catchable,
    voidColors,
    scores,
    round,
    roundWinner,
    roundPoints,
    phase,
    last,
    moves,
    settings,
  } = x;

  if (!Array.isArray(names) || names.length < 2 || names.length > 6) return null;
  const n = names.length;
  if (!names.every((s) => typeof s === 'string' && s.length <= 40)) return null;
  if (!Array.isArray(hands) || hands.length !== n) return null;
  if (!hands.every((h) => isInt(h, 0, 108) || parseCards(h, 108) !== null)) return null;
  if (!isInt(drawCount, 0, 108) || !isCard(discardTop) || !isInt(discardCount, 1, 108)) return null;
  if (currentColor !== null && !isColor(currentColor)) return null;
  if (dir !== 1 && dir !== -1) return null;
  if (!isInt(turn, 0, n - 1)) return null;
  if (typeof canPlayDrawn !== 'boolean') return null;
  if (drawnCard !== null && !isCard(drawnCard)) return null;
  if (!isInt(pendingDraw, 0, 108)) return null;
  if (pendingKind !== null && pendingKind !== 'draw2' && pendingKind !== 'wild4') return null;
  if (catchable !== null && !isInt(catchable, 0, n - 1)) return null;
  if (
    !Array.isArray(voidColors) ||
    voidColors.length !== n ||
    !voidColors.every((vc) => Array.isArray(vc) && vc.length <= 4 && vc.every(isColor))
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

  return x as unknown as CEView;
}

export function summary(v: CEView): ViewSummary {
  const n = v.names.length;
  const scores = v.scores;
  const who = (s: Seat) => v.names[s] ?? `P${s + 1}`;
  let status: string | undefined;

  if (v.phase !== 'play' && v.roundWinner !== null) {
    const wName = who(v.roundWinner);
    status = v.phase === 'over'
      ? `${wName} wins the match (+${v.roundPoints} pts)!`
      : `${wName} wins round ${v.round} (+${v.roundPoints} pts)`;
  } else if (v.last) {
    const e = v.last;
    if (e.t === 'flip') {
      const base = `Flipped ${cardName(e.card)}`;
      if (e.affected !== undefined) {
        status = e.drew
          ? `${base} — ${who(e.affected)} drew ${e.drew}`
          : cardValue(e.card) === 'S'
            ? `${base} — ${who(e.affected)} skipped`
            : cardValue(e.card) === 'R'
              ? `${base} — direction reversed`
              : `${base} — +2 on ${who(e.affected)}`;
      } else {
        status = base;
      }
    } else if (e.t === 'play') {
      const col = COLOR_META[e.color].name;
      status = `${who(e.seat)} played ${cardName(e.card)}${isWild(e.card) ? ` (${col})` : ''}`;
      if (e.calledLast) status += ' · Last card!';
      if (e.skipped !== undefined) status += ` · ${who(e.skipped)} skipped`;
      if (e.penalty) status += ` · ${who(e.penalty.seat)} drew ${e.penalty.count}`;
    } else if (e.t === 'draw') {
      status = e.count === 0
        ? `${who(e.seat)} couldn't draw (deck empty)`
        : e.stacked
          ? `${who(e.seat)} drew ${e.count} penalty cards`
          : e.playable
            ? `${who(e.seat)} drew a playable card`
            : `${who(e.seat)} drew 1 card`;
    } else if (e.t === 'pass') {
      status = `${who(e.seat)} kept the drawn card`;
    } else if (e.t === 'catch') {
      status = `${who(e.catcher)} caught ${who(e.target)}! (+${e.count} cards)`;
    } else if (e.t === 'stalemate') {
      status = `Deck exhausted — ${who(e.winner)} wins the round`;
    }
  }

  if (v.phase === 'over') {
    const winner = v.roundWinner ?? scores.indexOf(Math.max(...scores));
    const winners = [winner];
    return {
      toAct: [],
      scores,
      status,
      outcome: {
        winners,
        text: `${who(winner)} wins${v.settings.scoring === '500' ? ` with ${scores[winner]} points` : ` (+${v.roundPoints} points)`}`,
      },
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

  const toAct: Seat[] = [v.turn];
  if (v.catchable !== null) {
    for (let s = 0; s < n; s++) {
      if (s !== v.turn && s !== v.catchable) toAct.push(s);
    }
  }
  return { toAct, scores, status, outcome: null, turnSeat: v.turn, lingerMs: v.last?.t === 'draw' ? 1200 : undefined };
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
  botDelayMs: 650,
};
