/**
 * Teen Patti game engine. Pure, deterministic, no DOM.
 */
import { draw, shuffledDeck, type Card } from '../../cards/deck';
import { formatChips } from '../../cards/render';
import { makeRng } from '../rng';
import type { GameEngine, PlayerInfo, Seat } from '../types';
import { isObj } from '../util';
import { botMove } from './bot';
import {
  activeSeats,
  betOptions,
  COMPARE_BOTS_MS,
  COMPARE_MAX_MS,
  handOverMs,
  parseSettings,
  parseView,
  summary,
  view,
  type TPAction,
  type TPHandResult,
  type TPLastEvent,
  type TPPot,
  type TPSettings,
  type TPState,
  type TPStats,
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

/** Chips a player paid for their first `units` blind units. */
function chipsUpTo(paid: readonly (readonly [number, number])[], units: number): number {
  let chips = 0;
  let left = units;
  for (const [u, c] of paid) {
    if (left >= u) chips += c;
    else return Math.floor(chips + (c * left) / u);
    left -= u;
  }
  return chips;
}

export const unitsOf = (paid: readonly (readonly [number, number])[]): number => paid.reduce((a, [u]) => a + u, 0);

/**
 * Splits the chips. Everyone still in competes for the whole pot, except that an all-in player only competes for bets up
 * to their own number of blind units; what goes beyond is a side pot between the others.
 */
function distributePot(s: TPState, tieOverrideWinner: Seat | null): { payouts: number[]; pots: TPPot[] } {
  const n = s.names.length;
  const active = activeSeats(s);
  const payouts = new Array<number>(n).fill(0);
  if (active.length === 1) {
    const sole = active[0]!;
    payouts[sole] = s.pot;
    return { payouts, pots: [{ amount: s.pot, winners: [sole], handName: null }] };
  }
  const cap = (i: Seat) => (s.chips[i] === 0 ? unitsOf(s.ledger[i]!) : Infinity);
  const levels = [...new Set(active.map(cap))].sort((a, b) => a - b);
  const pots: TPPot[] = [];
  const done = new Array<number>(n).fill(0);
  levels.forEach((lvl, k) => {
    // Chips of packed players beyond every all-in go to the last pot.
    const upTo = k === levels.length - 1 ? Infinity : lvl;
    let amount = 0;
    const from: Seat[] = [];
    for (let i = 0; i < n; i++) {
      const c = chipsUpTo(s.ledger[i]!, upTo) - done[i]!;
      if (c <= 0) continue;
      amount += c;
      from.push(i);
      done[i] = done[i]! + c;
    }
    if (amount === 0) return;
    const contenders = active.filter((i) => cap(i) >= lvl);
    if (contenders.length === 1 && from.length === 1 && from[0] === contenders[0]) {
      payouts[from[0]!] = payouts[from[0]!]! + amount; // nobody matched it: it simply goes back
      return;
    }
    let winners = bestHands(contenders, s.hands);
    if (tieOverrideWinner !== null && winners.length > 1 && winners.includes(tieOverrideWinner)) winners = [tieOverrideWinner];
    const ordered = winners.slice().sort((a, b) => ((a - s.dealer - 1 + n) % n) - ((b - s.dealer - 1 + n) % n));
    const each = Math.floor(amount / ordered.length);
    ordered.forEach((w, i) => (payouts[w] = payouts[w]! + each + (i < amount % ordered.length ? 1 : 0)));
    const prev = pots[pots.length - 1];
    if (prev && prev.winners.join() === winners.join()) prev.amount += amount;
    else pots.push({ amount, winners, handName: evaluateHand(s.hands[winners[0]!]!).name });
  });
  return { payouts, pots };
}

/** Most rows kept in the chip history; longer matches keep every second row. */
const HISTORY_MAX = 400;

function updateStats(s: TPState, chips: number[], res: TPHandResult, revealed: boolean[]): TPStats {
  let { biggestPot, blindWin, bestHand } = s.stats;
  for (const p of res.pots) {
    const seat = p.winners[0]!;
    if (!biggestPot || p.amount > biggestPot.amount) biggestPot = { seat, amount: p.amount, hand: s.hand, handName: p.handName };
    for (const w of p.winners) {
      const share = Math.floor(p.amount / p.winners.length);
      if (!s.seen[w] && (!blindWin || share > blindWin.amount)) blindWin = { seat: w, amount: share, hand: s.hand };
    }
  }
  revealed.forEach((r, seat) => {
    if (!r || (bestHand && compareHands(s.hands[seat]!, bestHand.cards) <= 0)) return;
    bestHand = { seat, hand: s.hand, cards: s.hands[seat]!.slice(), name: evaluateHand(s.hands[seat]!).name };
  });
  const history = [...(s.stats.history.length >= HISTORY_MAX ? s.stats.history.filter((_, i) => i % 2 === 0) : s.stats.history), chips.slice()];
  return { ...s.stats, history, biggestPot, blindWin, bestHand };
}

function finishHand(
  s: TPState,
  reason: TPHandResult['reason'],
  tieOverrideWinner: Seat | null,
  showInfo: { seat: Seat; target: Seat; amount: number } | null,
  now: number,
): TPState {
  const publicRevealed = s.publicRevealed.slice();
  if (reason !== 'fold') for (const a of activeSeats(s)) publicRevealed[a] = true;

  const { payouts, pots } = distributePot(s, tieOverrideWinner);
  const chips = s.chips.map((c, i) => c + payouts[i]!);
  const winners = [...new Set(pots.flatMap((p) => p.winners))].sort((a, b) => a - b);
  const handName = pots[0]!.handName;
  const handResult: TPHandResult = {
    winners,
    pot: pots.reduce((a, p) => a + p.amount, 0),
    payouts,
    reason,
    handName,
    pots,
    seatHands: s.hands.map((h, i) => (publicRevealed[i] ? evaluateHand(h).name : null)),
  };

  let last: TPLastEvent;
  if (reason === 'fold') last = { type: 'foldWin', winners, pot: s.pot };
  else if (reason === 'show' && showInfo) last = { type: 'show', ...showInfo, winners, handName: handName! };
  else last = { type: 'forcedShow', reason: reason === 'potLimit' ? 'potLimit' : 'allIn', winners, handName: handName! };

  const aliveCount = chips.filter((c) => c > 0).length;
  const matchOver = aliveCount <= 1 || (s.settings.matchLength > 0 && s.hand >= s.settings.matchLength);
  return {
    ...s,
    chips,
    pot: 0,
    publicRevealed,
    pendingSideshow: null,
    looking: [],
    phase: matchOver ? 'over' : 'handOver',
    handOverAt: matchOver ? s.handOverAt : now,
    handResult,
    stats: updateStats(s, chips, handResult, publicRevealed),
    last,
    moves: s.moves + 1,
  };
}

const withAct = (s: TPState, seat: Seat, act: string): (string | null)[] => s.acts.map((a, i) => (i === seat ? act : a));

/** Takes `amount` chips from a seat into the pot. */
function pay(s: TPState, seat: Seat, amount: number, what: string): TPState {
  const chips = s.chips.slice();
  const contrib = s.contrib.slice();
  chips[seat] = chips[seat]! - amount;
  contrib[seat] = contrib[seat]! + amount;
  const ledger = s.ledger.map((l, i) => (i === seat ? [...l, [amount / (s.seen[seat] ? 2 : 1), amount] as [number, number]] : l));
  const act = `${chips[seat] === 0 ? 'All-in' : what} ${formatChips(amount)}`;
  return { ...s, chips, contrib, ledger, acts: withAct(s, seat, act), pot: s.pot + amount };
}

const potLimitReached = (s: TPState): boolean => s.settings.potLimit > 0 && s.pot >= s.settings.potLimit * s.settings.boot;

/** Both have seen the sideshow result: play goes on after the player who asked. */
const endCompare = (s: TPState, now: number): TPState =>
  resolveAfterBet({ ...s, phase: 'play', pendingSideshow: null, looking: [] }, s.pendingSideshow!.requester, now);

function resolveAfterBet(s: TPState, actor: Seat, now: number): TPState {
  const active = activeSeats(s);
  if (active.length <= 1) {
    return finishHand(s, 'fold', null, null, now);
  }
  if (potLimitReached(s)) {
    return finishHand(s, 'potLimit', null, null, now);
  }
  const betting = active.filter((i) => s.chips[i]! > 0);
  const units = (i: Seat) => unitsOf(s.ledger[i]!);
  // Nobody left to bet against once the only player with chips has matched every all-in.
  if (betting.length === 0 || (betting.length === 1 && units(betting[0]!) >= Math.max(...active.map(units)))) {
    return finishHand(s, 'allIn', null, null, now);
  }
  return {
    ...s,
    turn: nextBettingSeat(s.chips, s.packed, actor),
  };
}

function startHand(
  names: string[],
  humans: boolean[],
  stats: TPStats,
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
  const ledger: [number, number][][] = names.map(() => []);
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
      ledger[i] = [[ante, ante]];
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
    acts: chips.map((c, i) => (busted[i] ? null : c === 0 ? 'All-in' : 'Boot paid')),
    ledger,
    humans,
    looking: [],
    compareAt: 0,
    stats,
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
  if (potLimitReached(base)) return finishHand(base, 'potLimit', null, null, now);
  // One player with chips against people whose ante was everything: only a short ante leaves nothing to decide.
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
  const stats: TPStats = { history: [chips.slice()], biggestPot: null, blindWin: null, bestHand: null, sideshowWins: players.map(() => 0) };
  return startHand(names, players.map((p) => p.kind === 'human'), stats, chips, st, dealer, 1, 0, rng.state(), now);
}

export function apply(s: TPState, seat: Seat, a: TPAction, now: number): TPState | null {
  const n = s.names.length;
  if (seat < 0 || seat >= n || s.phase === 'over') return null;

  if (a.t === 'next') {
    if (s.phase !== 'handOver') return null;
    const nextDealer = nextAliveSeat(s.chips, s.dealer);
    return startHand(s.names, s.humans, s.stats, s.chips, s.settings, nextDealer, s.hand + 1, s.moves + 1, s.rng, now);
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

    const winner = loser === pend.target ? pend.requester : pend.target;
    const next: TPState = {
      ...s,
      packed,
      acts: withAct(s, loser, 'Packed'),
      sideshowReveals,
      phase: 'compare',
      looking: [pend.target, pend.requester].filter((i) => s.humans[i]),
      compareAt: now,
      stats: { ...s.stats, sideshowWins: s.stats.sideshowWins.map((c, i) => c + (i === winner ? 1 : 0)) },
      last: { type: 'sideshowRes', seat: pend.requester, target: pend.target, accepted: true, loser },
      moves: s.moves + 1,
    };
    // With nobody watching there is nothing to wait for.
    return s.humans.some(Boolean) ? next : endCompare(next, now);
  }

  if (s.phase === 'compare') {
    if (a.t !== 'ok' || !s.looking.includes(seat)) return null;
    const looking = s.looking.filter((i) => i !== seat);
    const next = { ...s, looking, compareAt: now, moves: s.moves + 1 };
    return looking.length ? next : endCompare(next, now);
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
        acts: withAct(s, seat, 'Packed'),
        last: { type: 'pack', seat },
        moves: s.moves + 1,
      };
      return resolveAfterBet(next, seat, now);
    }

    case 'call': {
      if (!opts.canCall) return null;
      const next = pay(s, seat, opts.callAmt, opts.isBlind ? 'Paid' : 'Chaal');
      const last: TPLastEvent = { type: 'bet', seat, amount: opts.callAmt, blind: opts.isBlind, raised: false, allIn: next.chips[seat] === 0 };
      return resolveAfterBet({ ...next, last, moves: s.moves + 1 }, seat, now);
    }

    case 'raise': {
      if (!opts.canRaise) return null;
      const next = pay(s, seat, opts.raiseAmt, 'Raised');
      const last: TPLastEvent = { type: 'bet', seat, amount: opts.raiseAmt, blind: opts.isBlind, raised: true, allIn: next.chips[seat] === 0 };
      return resolveAfterBet({ ...next, stake: s.stake * 2, last, moves: s.moves + 1 }, seat, now);
    }

    case 'show': {
      if (!opts.canShow) return null;
      const other = activeSeats(s).find((i) => i !== seat)!;
      // If hands are equal on a requested Show, the player who did NOT ask wins.
      return finishHand(pay(s, seat, opts.showAmt, 'Show'), 'show', other, { seat, target: other, amount: opts.showAmt }, now);
    }

    case 'sideshow': {
      if (a.accept !== undefined || opts.sideshowTarget === null) return null;
      const target = opts.sideshowTarget;
      const next = pay(s, seat, opts.callAmt, 'Sideshow');
      if (potLimitReached(next)) return finishHand(next, 'potLimit', null, null, now);
      return {
        ...next,
        phase: 'sideshow',
        pendingSideshow: { requester: seat, target },
        turn: target,
        last: { type: 'sideshowReq', seat, target, amount: opts.callAmt },
        moves: s.moves + 1,
      };
    }

    default:
      return null;
  }
}

export function tick(s: TPState, now: number): TPState | null {
  if (s.phase === 'compare') return now - s.compareAt >= (s.looking.length ? COMPARE_MAX_MS : COMPARE_BOTS_MS) ? endCompare({ ...s, moves: s.moves + 1 }, now) : null;
  if (s.phase !== 'handOver') return null;
  if (now - s.handOverAt < handOverMs(s.handResult)) return null;
  const nextDealer = nextAliveSeat(s.chips, s.dealer);
  return startHand(s.names, s.humans, s.stats, s.chips, s.settings, nextDealer, s.hand + 1, s.moves + 1, s.rng, now);
}

export function parseAction(x: unknown): TPAction | null {
  if (!isObj(x) || typeof x.t !== 'string') return null;
  switch (x.t) {
    case 'see':
    case 'pack':
    case 'call':
    case 'raise':
    case 'show':
    case 'ok':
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
