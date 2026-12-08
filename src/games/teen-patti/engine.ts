/**
 * Teen Patti game engine. Pure, deterministic, no DOM.
 */
import { draw, shuffledDeck, type Card } from '../../cards/deck';
import { makeRng } from '../rng';
import type { GameEngine, PlayerInfo, Seat } from '../types';
import { isObj } from '../util';
import { botMove } from './bot';
import {
  activeSeats,
  betOptions,
  HAND_OVER_MS,
  parseSettings,
  parseView,
  summary,
  view,
  type TPAction,
  type TPHandResult,
  type TPLastEvent,
  type TPSettings,
  type TPState,
  type TPView,
} from './model';
import { compareHands, evaluateHand } from './ranking';

export * from './model';

function nextAliveSeat(chips: readonly number[], from: Seat): Seat {
  const n = chips.length;
  for (let step = 1; step <= n; step++) {
    const i = (from + step) % n;
    if (chips[i]! > 0) return i;
  }
  return from;
}

function nextBettingSeat(chips: readonly number[], packed: readonly boolean[], from: Seat): Seat {
  const n = packed.length;
  for (let step = 1; step <= n; step++) {
    const i = (from + step) % n;
    if (!packed[i] && chips[i]! > 0) return i;
  }
  return from;
}

function bestHands(contenders: readonly Seat[], hands: readonly Card[][]): Seat[] {
  let best = contenders[0]!;
  let winners: Seat[] = [best];
  for (let i = 1; i < contenders.length; i++) {
    const s = contenders[i]!;
    const cmp = compareHands(hands[s]!, hands[best]!);
    if (cmp > 0) {
      best = s;
      winners = [s];
    } else if (cmp === 0) {
      winners.push(s);
    }
  }
  return winners;
}

function distributePot(
  contrib: readonly number[],
  packed: readonly boolean[],
  shortAllIn: readonly boolean[],
  hands: readonly Card[][],
  dealer: Seat,
  tieOverrideWinner: Seat | null,
): { payouts: number[]; winners: Seat[] } {
  const n = contrib.length;
  const active = activeSeats({ packed });
  const payouts = new Array<number>(n).fill(0);
  const totalPot = contrib.reduce((a, b) => a + b, 0);

  const orderClockwise = (seats: Seat[]): Seat[] =>
    seats.slice().sort((a, b) => ((a - dealer - 1 + n) % n) - ((b - dealer - 1 + n) % n));

  const awardSlice = (slice: number, tierWinners: Seat[]) => {
    if (slice <= 0 || tierWinners.length === 0) return;
    const ordered = orderClockwise(tierWinners);
    const each = Math.floor(slice / ordered.length);
    const odd = slice % ordered.length;
    ordered.forEach((s, idx) => {
      payouts[s] = payouts[s]! + each + (idx < odd ? 1 : 0);
    });
  };

  if (active.length === 1) {
    const sole = active[0]!;
    payouts[sole] = totalPot;
    return { payouts, winners: [sole] };
  }

  // In Teen Patti, blind vs seen players naturally contribute different amounts (S vs 2S),
  // so unless someone went short all-in (couldn't cover the required bet), all active players
  // compete for the entire pot.
  const anyShortAllIn = active.some((s) => shortAllIn[s]);
  if (!anyShortAllIn) {
    let tierWinners = bestHands(active, hands);
    if (tieOverrideWinner !== null && tierWinners.length > 1 && tierWinners.includes(tieOverrideWinner)) {
      tierWinners = [tieOverrideWinner];
    }
    awardSlice(totalPot, tierWinners);
    return { payouts, winners: tierWinners.slice().sort((a, b) => a - b) };
  }

  const rem = contrib.slice();
  // Non-short active players are uncapped (eligible up to max contribution); short all-in players are capped at their contrib.
  const maxActiveContrib = Math.max(...active.map((s) => contrib[s]!));
  const capOf = (s: Seat) => (shortAllIn[s] ? contrib[s]! : maxActiveContrib);
  const levels = Array.from(new Set(active.map(capOf).filter((c) => c > 0))).sort((a, b) => a - b);
  const winnerSet = new Set<Seat>();
  let prev = 0;

  for (const lvl of levels) {
    let slice = 0;
    for (let i = 0; i < n; i++) {
      const take = Math.min(rem[i]!, lvl - prev);
      slice += take;
      rem[i] = rem[i]! - take;
    }
    const contenders = active.filter((s) => capOf(s) >= lvl);
    let tierWinners = bestHands(contenders, hands);
    if (tieOverrideWinner !== null && tierWinners.length > 1 && tierWinners.includes(tieOverrideWinner)) {
      tierWinners = [tieOverrideWinner];
    }
    if (contenders.length > 1) {
      for (const w of tierWinners) winnerSet.add(w);
    }
    awardSlice(slice, tierWinners);
    prev = lvl;
  }

  const leftover = rem.reduce((a, b) => a + b, 0);
  if (leftover > 0) {
    let topWinners = bestHands(active, hands);
    if (tieOverrideWinner !== null && topWinners.length > 1 && topWinners.includes(tieOverrideWinner)) {
      topWinners = [tieOverrideWinner];
    }
    for (const w of topWinners) winnerSet.add(w);
    awardSlice(leftover, topWinners);
  }

  const winners = (winnerSet.size > 0 ? [...winnerSet] : bestHands(active, hands)).sort((a, b) => a - b);
  return { payouts, winners };
}

function finishHand(
  s: TPState,
  reason: TPHandResult['reason'],
  tieOverrideWinner: Seat | null,
  showInfo: { seat: Seat; target: Seat; amount: number } | null,
  now: number,
): TPState {
  const n = s.names.length;
  const active = activeSeats(s);
  const publicRevealed = s.publicRevealed.slice();
  if (reason !== 'fold') {
    for (const a of active) publicRevealed[a] = true;
  }

  const { payouts, winners } = distributePot(s.contrib, s.packed, s.shortAllIn, s.hands, s.dealer, tieOverrideWinner);
  const chips = s.chips.map((c, i) => c + payouts[i]!);
  const handName = reason === 'fold' ? null : evaluateHand(s.hands[winners[0]!]!).name;

  const handResult: TPHandResult = {
    winners,
    pot: s.pot,
    payouts,
    reason,
    handName,
  };

  let last: TPLastEvent;
  if (reason === 'fold') {
    last = { type: 'foldWin', winners, pot: s.pot };
  } else if (reason === 'show' && showInfo) {
    last = { type: 'show', seat: showInfo.seat, target: showInfo.target, amount: showInfo.amount, winners, handName: handName! };
  } else {
    last = { type: 'forcedShow', reason: reason === 'potLimit' ? 'potLimit' : 'allIn', winners, handName: handName! };
  }

  const aliveCount = chips.filter((c) => c > 0).length;
  const reachedLimit = s.settings.matchLength > 0 && s.hand >= s.settings.matchLength;
  const matchOver = aliveCount <= 1 || reachedLimit;

  return {
    ...s,
    chips,
    pot: 0,
    publicRevealed,
    pendingSideshow: null,
    phase: matchOver ? 'over' : 'handOver',
    handOverAt: matchOver ? s.handOverAt : now,
    handResult,
    last,
    moves: s.moves + 1,
    // Keep n referenced cleanly.
    turn: Math.min(s.turn, n - 1),
  };
}

function resolveAfterBet(s: TPState, actor: Seat, now: number): TPState {
  const active = activeSeats(s);
  if (active.length <= 1) {
    return finishHand(s, 'fold', null, null, now);
  }
  const potLimitChips = s.settings.potLimit > 0 ? s.settings.potLimit * s.settings.boot : 0;
  if (potLimitChips > 0 && s.pot >= potLimitChips) {
    return finishHand(s, 'potLimit', null, null, now);
  }
  const betting = active.filter((i) => s.chips[i]! > 0);
  const maxContrib = Math.max(...active.map((i) => s.contrib[i]!));
  if (betting.length === 0 || (betting.length === 1 && s.contrib[betting[0]!]! >= maxContrib)) {
    return finishHand(s, 'allIn', null, null, now);
  }
  return {
    ...s,
    turn: nextBettingSeat(s.chips, s.packed, actor),
  };
}

function startHand(
  names: string[],
  chipsIn: number[],
  settings: TPSettings,
  dealer: Seat,
  hand: number,
  moves: number,
  rngSeed: number,
  now: number,
): TPState {
  const n = names.length;
  const rng = makeRng(rngSeed);
  let deck = shuffledDeck(rng);
  const chips = chipsIn.slice();
  const contrib = new Array<number>(n).fill(0);
  const hands: Card[][] = new Array(n);
  const seen = new Array<boolean>(n).fill(false);
  const packed = new Array<boolean>(n).fill(false);
  const busted = new Array<boolean>(n).fill(false);
  const shortAllIn = new Array<boolean>(n).fill(false);
  const publicRevealed = new Array<boolean>(n).fill(false);
  const sideshowReveals = Array.from({ length: n }, () => new Array<boolean>(n).fill(false));

  let pot = 0;
  for (let i = 0; i < n; i++) {
    if (chips[i]! <= 0) {
      busted[i] = true;
      packed[i] = true;
      hands[i] = [];
    } else {
      const ante = Math.min(chips[i]!, settings.boot);
      chips[i] = chips[i]! - ante;
      contrib[i] = ante;
      if (ante < settings.boot && chips[i] === 0) shortAllIn[i] = true;
      pot += ante;
      const [dealt, rest] = draw(deck, 3);
      hands[i] = dealt;
      deck = rest;
    }
  }

  const turn = nextBettingSeat(chips, packed, dealer);
  const base: TPState = {
    settings,
    names,
    chips,
    contrib,
    pot,
    stake: settings.boot,
    hands,
    seen,
    packed,
    busted,
    shortAllIn,
    publicRevealed,
    sideshowReveals,
    dealer,
    turn,
    phase: 'play',
    pendingSideshow: null,
    hand,
    handOverAt: 0,
    handResult: null,
    last: { type: 'deal', hand, boot: settings.boot },
    moves,
    rng: rng.state(),
  };

  const active = activeSeats(base);
  if (active.length <= 1) return finishHand(base, 'fold', null, null, now);
  const betting = active.filter((i) => base.chips[i]! > 0);
  const potLimitChips = settings.potLimit > 0 ? settings.potLimit * settings.boot : 0;
  if (potLimitChips > 0 && base.pot >= potLimitChips) return finishHand(base, 'potLimit', null, null, now);
  if (betting.length <= 1) return finishHand(base, 'allIn', null, null, now);
  return base;
}

export function init(players: PlayerInfo[], settings: TPSettings, seed: number, now = 0): TPState {
  const st = parseSettings(settings);
  const rng = makeRng(seed);
  const n = players.length;
  const dealer = rng.int(n);
  const chips = players.map(() => st.startingChips);
  const names = players.map((p) => p.name);
  return startHand(names, chips, st, dealer, 1, 0, rng.state(), now);
}

export function apply(s: TPState, seat: Seat, a: TPAction, now: number): TPState | null {
  const n = s.names.length;
  if (seat < 0 || seat >= n || s.phase === 'over') return null;

  if (a.t === 'next') {
    if (s.phase !== 'handOver') return null;
    const nextDealer = nextAliveSeat(s.chips, s.dealer);
    return startHand(s.names, s.chips, s.settings, nextDealer, s.hand + 1, s.moves + 1, s.rng, now);
  }

  if (s.phase === 'sideshow') {
    if (a.t !== 'sideshow' || typeof a.accept !== 'boolean') return null;
    const pend = s.pendingSideshow;
    if (!pend || pend.target !== seat) return null;

    if (!a.accept) {
      const next: TPState = {
        ...s,
        phase: 'play',
        pendingSideshow: null,
        last: { type: 'sideshowRes', seat: pend.requester, target: pend.target, accepted: false, loser: null },
        moves: s.moves + 1,
      };
      return resolveAfterBet(next, pend.requester, now);
    }

    const sideshowReveals = s.sideshowReveals.map((row) => row.slice());
    sideshowReveals[pend.requester]![pend.target] = true;
    sideshowReveals[pend.target]![pend.requester] = true;

    // Requester must strictly beat target; on ties, the requester packs.
    const cmp = compareHands(s.hands[pend.requester]!, s.hands[pend.target]!);
    const loser = cmp > 0 ? pend.target : pend.requester;
    const packed = s.packed.slice();
    packed[loser] = true;

    const next: TPState = {
      ...s,
      packed,
      sideshowReveals,
      phase: 'play',
      pendingSideshow: null,
      last: { type: 'sideshowRes', seat: pend.requester, target: pend.target, accepted: true, loser },
      moves: s.moves + 1,
    };
    return resolveAfterBet(next, pend.requester, now);
  }

  if (s.phase !== 'play' || seat !== s.turn || s.packed[seat]) return null;
  const opts = betOptions(s, seat);

  switch (a.t) {
    case 'see': {
      if (!opts.canSee) return null;
      const seen = s.seen.slice();
      seen[seat] = true;
      return {
        ...s,
        seen,
        last: { type: 'see', seat },
        moves: s.moves + 1,
      };
    }

    case 'pack': {
      const packed = s.packed.slice();
      packed[seat] = true;
      const next: TPState = {
        ...s,
        packed,
        last: { type: 'pack', seat },
        moves: s.moves + 1,
      };
      return resolveAfterBet(next, seat, now);
    }

    case 'call': {
      if (!opts.canCall) return null;
      const paid = opts.callAmt;
      const chips = s.chips.slice();
      const contrib = s.contrib.slice();
      const shortAllIn = s.shortAllIn.slice();
      chips[seat] = chips[seat]! - paid;
      contrib[seat] = contrib[seat]! + paid;
      if (paid < opts.rawCallAmt && chips[seat] === 0) shortAllIn[seat] = true;
      const next: TPState = {
        ...s,
        chips,
        contrib,
        shortAllIn,
        pot: s.pot + paid,
        last: { type: 'bet', seat, amount: paid, blind: opts.isBlind, raised: false, allIn: chips[seat] === 0 },
        moves: s.moves + 1,
      };
      return resolveAfterBet(next, seat, now);
    }

    case 'raise': {
      if (!opts.canRaise) return null;
      const paid = opts.raiseAmt;
      const chips = s.chips.slice();
      const contrib = s.contrib.slice();
      chips[seat] = chips[seat]! - paid;
      contrib[seat] = contrib[seat]! + paid;
      const next: TPState = {
        ...s,
        chips,
        contrib,
        pot: s.pot + paid,
        stake: s.stake * 2,
        last: { type: 'bet', seat, amount: paid, blind: opts.isBlind, raised: true, allIn: chips[seat] === 0 },
        moves: s.moves + 1,
      };
      return resolveAfterBet(next, seat, now);
    }

    case 'show': {
      if (!opts.canShow) return null;
      const active = activeSeats(s);
      const other = active[0] === seat ? active[1]! : active[0]!;
      const paid = opts.showAmt;
      const chips = s.chips.slice();
      const contrib = s.contrib.slice();
      const shortAllIn = s.shortAllIn.slice();
      chips[seat] = chips[seat]! - paid;
      contrib[seat] = contrib[seat]! + paid;
      if (paid < opts.rawCallAmt && chips[seat] === 0) shortAllIn[seat] = true;
      const next: TPState = {
        ...s,
        chips,
        contrib,
        shortAllIn,
        pot: s.pot + paid,
      };
      // If hands are equal on a requested Show, the player who did NOT ask wins.
      return finishHand(next, 'show', other, { seat, target: other, amount: paid }, now);
    }

    case 'sideshow': {
      if (a.accept !== undefined || opts.sideshowTarget === null) return null;
      const target = opts.sideshowTarget;
      const paid = opts.callAmt;
      const chips = s.chips.slice();
      const contrib = s.contrib.slice();
      const shortAllIn = s.shortAllIn.slice();
      chips[seat] = chips[seat]! - paid;
      contrib[seat] = contrib[seat]! + paid;
      if (paid < opts.rawCallAmt && chips[seat] === 0) shortAllIn[seat] = true;
      const pot = s.pot + paid;
      const next: TPState = {
        ...s,
        chips,
        contrib,
        shortAllIn,
        pot,
        moves: s.moves + 1,
      };
      const potLimitChips = s.settings.potLimit > 0 ? s.settings.potLimit * s.settings.boot : 0;
      if (potLimitChips > 0 && pot >= potLimitChips) {
        return finishHand(next, 'potLimit', null, null, now);
      }
      return {
        ...next,
        phase: 'sideshow',
        pendingSideshow: { requester: seat, target },
        turn: target,
        last: { type: 'sideshowReq', seat, target, amount: paid },
      };
    }

    default:
      return null;
  }
}

export function tick(s: TPState, now: number): TPState | null {
  if (s.phase !== 'handOver') return null;
  if (now - s.handOverAt < HAND_OVER_MS) return null;
  const nextDealer = nextAliveSeat(s.chips, s.dealer);
  return startHand(s.names, s.chips, s.settings, nextDealer, s.hand + 1, s.moves + 1, s.rng, now);
}

export function parseAction(x: unknown): TPAction | null {
  if (!isObj(x) || typeof x.t !== 'string') return null;
  switch (x.t) {
    case 'see':
    case 'pack':
    case 'call':
    case 'raise':
    case 'show':
    case 'next':
      return { t: x.t };
    case 'sideshow':
      if (x.accept === undefined) return { t: 'sideshow' };
      if (typeof x.accept === 'boolean') return { t: 'sideshow', accept: x.accept };
      return null;
    default:
      return null;
  }
}

export const engine: GameEngine<TPState, TPAction, TPView, TPSettings> = {
  init,
  parseAction,
  apply,
  tick,
  view,
  parseView,
  summary,
  bot: botMove,
  botDelayMs: 700,
};
