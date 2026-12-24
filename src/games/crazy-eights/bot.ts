/**
 * Crazy Eights bots. They use only `view(s, seat)`: never another hand or the draw pile.
 *  - easy: any card that fits, any colour; often forgets "Last card!" and rarely notices when others do.
 *  - normal: stays on the colour, high cards first, keeps the eights, names its longest colour.
 *  - hard: deals the unseen cards at random many times (respecting what each player was seen to lack), plays every
 *    choice out to the end of the round and takes the best one.
 */
import { makeRng } from '../rng';
import type { BotLevel, Rng, Seat } from '../types';
import { COLORS, cardColor, cardPoints, isWild, makeDeck, type CECard, type CardColor } from './cards';
import { canPlayOnView, CATCH_BOT_MS, CATCH_WAIT_MS, view, type CEAction, type CEState, type CEView } from './engine';

/** How often each level calls its last card, and notices that somebody else did not. */
const CALLS: Record<BotLevel, number> = { easy: 0.6, normal: 0.88, hard: 1 };
const NOTICES: Record<BotLevel, number> = { easy: 0.35, normal: 0.7, hard: 1 };

const cardsOf = (v: CEView, s: Seat): number => {
  const h = v.hands[s]!;
  return typeof h === 'number' ? h : h.length;
};

export function botMove(s: CEState, seat: Seat, level: BotLevel, rng: Rng, now = 0): CEAction | null {
  const v = view(s, seat);
  if (v.phase === 'over') return null;
  // People read the round result first; the game goes on by itself after a while.
  if (v.phase === 'roundOver') return s.people.some(Boolean) ? null : { t: 'next' };

  if (v.catchable !== null && v.catchable !== seat) {
    // Decided once per missed call: a bot that is asked again must not get a second chance.
    const notices = makeRng(v.moves * 7919 + seat * 104729 + v.round).next() < NOTICES[level];
    const watched = s.people.some((p, i) => p && i !== v.catchable);
    const waited = now - s.catchAt;
    if (notices) return watched && waited < CATCH_BOT_MS ? null : { t: 'catch', target: v.catchable };
    if (v.turn === seat && watched && waited < CATCH_WAIT_MS) return null;
  }
  if (v.turn !== seat) return null;

  const hand = v.hands[seat];
  if (!Array.isArray(hand) || hand.length === 0) return null;
  const legal = [...new Set(hand)].filter((c) => canPlayOnView(v, seat, c));
  const play = (card: CECard, color?: CardColor): CEAction => ({
    t: 'play',
    card,
    ...(isWild(card) ? { color: color ?? longestColor(hand, card, rng) } : {}),
    ...(hand.length === 2 ? { call: rng.next() < CALLS[level] } : {}),
  });

  if (!legal.length) return v.drew ? { t: 'pass' } : { t: 'draw' };
  if (level === 'easy') {
    if (v.pendingDraw > 0 && rng.next() < 0.3) return { t: 'draw' };
    const card = legal[rng.int(legal.length)]!;
    return play(card, COLORS[rng.int(4)]);
  }
  if (level === 'normal') return play(normalCard(v, legal, rng));
  const best = search(v, seat, hand, legal, rng);
  return best ? play(best.card, best.color) : v.drew ? { t: 'pass' } : { t: 'draw' };
}

function longestColor(hand: readonly CECard[], without: CECard, rng: Rng): CardColor {
  let best: CardColor = 'R';
  let most = -1;
  for (const c of COLORS) {
    const n = hand.filter((x) => x !== without && cardColor(x) === c).length + rng.next() * 0.1;
    if (n > most) {
      most = n;
      best = c;
    }
  }
  return best;
}

function normalCard(v: CEView, legal: CECard[], rng: Rng): CECard {
  const plain = legal.filter((c) => !isWild(c));
  if (!plain.length) return legal.includes('W') ? 'W' : legal[0]!;
  const same = plain.filter((c) => cardColor(c) === v.currentColor);
  const pool = same.length ? same : plain;
  return pool.map((c) => ({ c, k: cardPoints(c) + rng.next() * 0.1 })).sort((a, b) => b.k - a.k)[0]!.c;
}

// ------------------------------------------------------------------ hard: play it out

/** Cards as small numbers: colour * 13 + value (10 skip, 11 reverse, 12 draw two), 52 = eight, 53 = eight +4. */
const EIGHT = 52;
const EIGHT4 = 53;
const VALUES = '0123456789SRD';
const code = (c: CECard): number => (c === 'W' ? EIGHT : c === 'W4' ? EIGHT4 : COLORS.indexOf(c[0] as CardColor) * 13 + VALUES.indexOf(c[1]!));
const POINTS = Uint8Array.from({ length: 54 }, (_, c) => (c >= EIGHT ? 50 : c % 13 > 9 ? 20 : c % 13));
const COLOR = Uint8Array.from({ length: 54 }, (_, c) => (c >= EIGHT ? 4 : Math.floor(c / 13)));
const VALUE = Uint8Array.from({ length: 54 }, (_, c) => (c >= EIGHT ? 13 : c % 13));

/** Playouts per decision (shared by all choices) and the fewest per choice. */
const PLAYOUTS = 2400;
const LEAST = 60;

interface Choice {
  /** -1 = draw or keep. */
  card: number;
  color: number;
  sum: number;
}

/** One made-up deal that fits everything seen so far. */
interface Deal {
  hands: number[][];
  deck: number[];
}

function search(v: CEView, seat: Seat, hand: readonly CECard[], legal: CECard[], rng: Rng): { card: CECard; color?: CardColor } | null {
  if (hand.length === 1) return { card: legal[0]! };
  const mine = hand.map(code);
  let choices: Choice[] = [];
  for (const c of legal) {
    if (!isWild(c)) choices.push({ card: code(c), color: COLOR[code(c)]!, sum: 0 });
    else {
      const left = COLORS.map((x) => hand.filter((y) => cardColor(y) === x).length);
      COLORS.forEach((_, i) => {
        if (left[i]! > 0 || left.every((n) => n === 0)) choices.push({ card: code(c), color: i, sum: 0 });
      });
    }
  }
  // Holding back is worth a thought only for an eight, or when a penalty can be passed on.
  if (legal.every(isWild) || v.pendingDraw > 0 || v.drew) choices.push({ card: -1, color: 0, sum: 0 });
  if (choices.length === 1) return pick(choices[0]!);

  const unseen = unseenCards(v, mine);
  const start = v.currentColor === null ? 4 : COLORS.indexOf(v.currentColor);
  const topValue = VALUE[code(v.discardTop)]!;
  const pile = v.pile.slice(0, -1).map(code);
  const total = Math.max(LEAST, Math.floor(PLAYOUTS / choices.length));
  // Halving: every choice sees the same deals; the worse half drops out twice.
  let done = 0;
  for (const share of [0.4, 0.7, 1.2]) {
    const until = Math.ceil(total * share);
    for (; done < until; done++) {
      const d = deal(v, seat, mine, unseen, rng);
      for (const c of choices) c.sum += playout(v, seat, d, pile, c, start, topValue, rng);
    }
    choices.sort((a, b) => b.sum - a.sum);
    if (choices.length > 2) choices = choices.slice(0, Math.ceil(choices.length / 2));
  }
  return pick(choices[0]!);

  function pick(c: Choice): { card: CECard; color?: CardColor } | null {
    if (c.card < 0) return null;
    const card = legal.find((x) => code(x) === c.card)!;
    return isWild(card) ? { card, color: COLORS[c.color]! } : { card };
  }
}

const FULL = makeDeck().map(code);

function unseenCards(v: CEView, mine: readonly number[]): number[] {
  const count = new Int8Array(54);
  for (const c of FULL) count[c]!++;
  for (const c of mine) count[c]!--;
  for (const c of v.pile) count[code(c)]!--;
  const out: number[] = [];
  for (let c = 0; c < 54; c++) for (let k = 0; k < count[c]!; k++) out.push(c);
  return out;
}

function deal(v: CEView, seat: Seat, mine: readonly number[], unseen: readonly number[], rng: Rng): Deal {
  const deck = unseen.slice();
  for (let i = deck.length - 1; i > 0; i--) {
    const j = (rng.next() * (i + 1)) | 0;
    const t = deck[i]!;
    deck[i] = deck[j]!;
    deck[j] = t;
  }
  const hands = v.names.map((_, s) => {
    if (s === seat) return mine.slice();
    const n = cardsOf(v, s);
    const lacks = v.lacks[s]!;
    const out: number[] = [];
    // The cards held longest are bound by most of what we know.
    for (let i = n - 1; i >= 0; i--) {
      let at = deck.length - 1;
      if (lacks.length) {
        for (let tries = 0; at >= 0 && tries < 40; at--, tries++) {
          const c = deck[at]!;
          if (!lacks.some((e) => i >= e.fresh && ((e.eights && c >= EIGHT) || COLOR[c] === COLORS.indexOf(e.color) || (e.value !== null && VALUE[c] === VALUES.indexOf(e.value))))) break;
        }
        if (at < 0 || deck.length - 1 - at >= 40) at = deck.length - 1;
      }
      if (at < 0) break;
      out.push(deck[at]!);
      deck.splice(at, 1);
    }
    return out;
  });
  return { hands, deck };
}

/** Plays the round to its end with quick, sensible moves. Returns how good that is for `me`. */
function playout(v: CEView, me: Seat, d: Deal, oldPile: readonly number[], first: Choice, startColor: number, startValue: number, rng: Rng): number {
  const n = d.hands.length;
  const hands = d.hands.map((h) => h.slice());
  let deck = d.deck.slice();
  let pile = oldPile.slice();
  let color = startColor;
  let value = startValue;
  let dir: number = v.dir;
  let turn = me;
  let pending = v.pendingDraw;
  let pendingValue = v.pendingKind === 'wild4' ? 13 : 12;
  const stacking = v.settings.stacking;
  const strict = v.settings.strictWild4;
  let drew = v.drew;

  const give = (s: number, k: number) => {
    const h = hands[s]!;
    for (; k > 0; k--) {
      if (!deck.length) {
        if (!pile.length) return;
        deck = pile;
        pile = [];
        for (let i = deck.length - 1; i > 0; i--) {
          const j = (rng.next() * (i + 1)) | 0;
          const t = deck[i]!;
          deck[i] = deck[j]!;
          deck[j] = t;
        }
      }
      h.push(deck.pop()!);
    }
  };

  let blocked = 0;
  for (let step = 0; step < 400; step++) {
    const hand = hands[turn]!;
    let at = -1;
    let col = 0;
    if (step === 0) {
      if (first.card >= 0) {
        at = hand.indexOf(first.card);
        col = first.color;
      } else if (drew) {
        turn = (turn + dir + n) % n;
        drew = false;
        continue;
      }
    } else at = quick(hand, hands[(turn + dir + n) % n]!.length);
    if (at < 0) {
      if (pending) {
        give(turn, pending);
        pending = 0;
        turn = (turn + dir + n) % n;
        continue;
      }
      const before = hand.length;
      give(turn, 1);
      if (hand.length === before) {
        if (++blocked >= n) return score(smallest());
      } else {
        blocked = 0;
        const c = hand[hand.length - 1]!;
        if (fits(c, hand)) at = hand.length - 1;
      }
      if (at < 0) {
        turn = (turn + dir + n) % n;
        continue;
      }
    }
    blocked = 0;
    const c = hand[at]!;
    hand[at] = hand[hand.length - 1]!;
    hand.pop();
    pile.push(c);
    if (c >= EIGHT) {
      color = step === 0 ? col : longest(hand);
      value = 13;
    } else {
      color = COLOR[c]!;
      value = VALUE[c]!;
    }
    const next = (turn + dir + n) % n;
    const force = c === EIGHT4 ? 4 : value === 12 ? 2 : 0;
    if (!hand.length) {
      if (force) give(next, force + pending);
      return score(turn);
    }
    if (force && stacking) {
      pending += force;
      pendingValue = value;
      turn = next;
    } else if (force) {
      give(next, force);
      turn = (next + dir + n) % n;
    } else if (value === 10) turn = (next + dir + n) % n;
    else if (value === 11) {
      dir = -dir;
      if (n > 2) turn = (turn + dir + n) % n;
    } else turn = next;
  }
  return score(smallest());

  function fits(c: number, hand: readonly number[]): boolean {
    if (pending) return pendingValue === 12 ? VALUE[c] === 12 : c === EIGHT4;
    if (c === EIGHT || color === 4) return true;
    if (c === EIGHT4) return !strict || !hand.some((x) => COLOR[x] === color);
    return COLOR[c] === color || VALUE[c] === value;
  }
  /** A quick sensible move: hold the next player back when they are nearly out, else the colour we have most of. */
  function quick(hand: readonly number[], nextCards: number): number {
    let best = -1;
    let top = -1e9;
    const have = [0, 0, 0, 0, 0];
    for (let i = 0; i < hand.length; i++) have[COLOR[hand[i]!]!]!++;
    for (let i = 0; i < hand.length; i++) {
      const c = hand[i]!;
      if (!fits(c, hand)) continue;
      let k: number;
      if (c >= EIGHT) k = nextCards <= 2 && c === EIGHT4 ? 8 : -20 - (c - EIGHT);
      else k = have[COLOR[c]!]! + POINTS[c]! * 0.04 + (VALUE[c]! >= 10 && nextCards <= 2 ? 10 : 0);
      if (k > top) {
        top = k;
        best = i;
      }
    }
    return best;
  }
  function longest(hand: readonly number[]): number {
    const have = [0, 0, 0, 0, 0];
    for (const x of hand) have[COLOR[x]!]!++;
    let b = 0;
    for (let i = 1; i < 4; i++) if (have[i]! > have[b]!) b = i;
    return b;
  }
  function points(s: number): number {
    let p = 0;
    for (const c of hands[s]!) p += POINTS[c]!;
    return p;
  }
  function smallest(): number {
    let b = 0;
    for (let s = 1; s < n; s++) if (points(s) < points(b)) b = s;
    return b;
  }
  /** One round: winning is all. In a match to 500 the points count as well. */
  function score(winner: number): number {
    if (v.settings.scoring === 'single') return winner === me ? 1 : 0;
    let sum = 0;
    for (let s = 0; s < n; s++) if (s !== winner) sum += points(s);
    return winner === me ? 0.4 + sum / 150 : -sum / 150 / (n - 1);
  }
}
