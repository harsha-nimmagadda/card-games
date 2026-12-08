/**
 * Hearts bots (easy / normal / hard).
 * Bots only ever see `HeartsView` (never other hands or the deck order).
 */
import { makeDeck, rankHigh, suitOf, type Card, type Suit } from '../../cards/deck';
import type { BotLevel, Rng, Seat } from '../types';
import { isPointCard, legalPlays, passTarget, type HeartsAction, type HeartsView, type TrickPlay } from './engine';

const ALL_CARDS = makeDeck();

function cardPoints(c: Card): number {
  if (c === 'QS') return 13;
  return suitOf(c) === 'H' ? 1 : 0;
}

function trickPoints(trick: readonly TrickPlay[]): number {
  return trick.reduce((sum, p) => sum + cardPoints(p.card), 0);
}

function currentWinner(trick: readonly TrickPlay[]): TrickPlay | null {
  if (trick.length === 0) return null;
  const leadSuit = suitOf(trick[0]!.card);
  let best = trick[0]!;
  for (let i = 1; i < trick.length; i++) {
    const p = trick[i]!;
    if (suitOf(p.card) === leadSuit && rankHigh(p.card) > rankHigh(best.card)) {
      best = p;
    }
  }
  return best;
}

function sortAsc(cards: readonly Card[]): Card[] {
  return cards.slice().sort((a, b) => rankHigh(a) - rankHigh(b));
}

function sortDesc(cards: readonly Card[]): Card[] {
  return cards.slice().sort((a, b) => rankHigh(b) - rankHigh(a));
}

// ---------------------------------------------------------------- passing

function choosePassEasy(hand: readonly Card[], rng: Rng): Card[] {
  const pool = hand.slice();
  const out: Card[] = [];
  for (let i = 0; i < 3; i++) {
    const idx = rng.int(pool.length);
    out.push(pool.splice(idx, 1)[0]!);
  }
  return out;
}

function choosePassNormal(hand: readonly Card[]): Card[] {
  const score = (c: Card): number => {
    if (c === 'QS') return 100;
    if (c === 'AS') return 95;
    if (c === 'KS') return 90;
    const s = suitOf(c);
    const r = rankHigh(c);
    if (s === 'H') return 60 + r * 2;
    return r * 2;
  };
  return hand
    .slice()
    .sort((a, b) => score(b) - score(a))
    .slice(0, 3);
}

function choosePassHard(hand: readonly Card[]): Card[] {
  const bySuit: Record<Suit, Card[]> = { S: [], H: [], D: [], C: [] };
  for (const c of hand) {
    const s = suitOf(c);
    if (s) bySuit[s].push(c);
  }

  // Check if hand is a strong Shoot the Moon candidate.
  const highHearts = bySuit.H.filter((c) => rankHigh(c) >= 11).length;
  const aces = hand.filter((c) => rankHigh(c) === 14).length;
  const kings = hand.filter((c) => rankHigh(c) === 13).length;
  if (bySuit.H.length >= 5 && highHearts >= 3 && aces >= 2 && aces + kings >= 4) {
    // Keep high cards and void weakest minor suit or shed low non-heart cards.
    const candidates = hand
      .filter((c) => suitOf(c) !== 'H' && c !== 'QS' && rankHigh(c) < 12)
      .sort((a, b) => {
        const lenA = bySuit[suitOf(a)!].length;
        const lenB = bySuit[suitOf(b)!].length;
        return lenA - lenB || rankHigh(a) - rankHigh(b);
      });
    if (candidates.length >= 3) return candidates.slice(0, 3);
  }

  // Keep QS if well-protected (3+ low spades and no AS/KS forcing us to take it early).
  const lowSpades = bySuit.S.filter((c) => rankHigh(c) < 12).length;
  const hasHighSpade = hand.includes('AS') || hand.includes('KS');
  const keepProtectedQS = hand.includes('QS') && lowSpades >= 3 && !hasHighSpade;

  const score = (c: Card): number => {
    const s = suitOf(c)!;
    const r = rankHigh(c);
    const suitLen = bySuit[s].length;

    if (c === 'QS') return keepProtectedQS ? 15 : 110;
    if (c === 'AS') return bySuit.S.length <= 4 ? 102 : 76;
    if (c === 'KS') return bySuit.S.length <= 4 ? 97 : 72;

    if (s === 'H') {
      // High hearts are dangerous, especially in short heart holdings or without low guards.
      return 66 + r * 2 - Math.min(3, bySuit.H.filter((x) => rankHigh(x) <= 6).length) * 3;
    }

    // Voiding short minor suits (1-3 cards) gives huge sloughing flexibility.
    let v = r * 2.2;
    if (suitLen === 1) v += 46;
    else if (suitLen === 2) v += 30;
    else if (suitLen === 3 && r >= 10) v += 14;
    if (c === '2C') v -= 8; // handy safe lead
    return v;
  };

  return hand
    .slice()
    .sort((a, b) => score(b) - score(a))
    .slice(0, 3);
}

// ---------------------------------------------------------------- normal play

function playNormal(v: HeartsView, legal: readonly Card[]): Card {
  if (v.trick.length === 0) {
    // Lead lowest non-QS card, avoiding high spades when possible.
    const nonQS = legal.filter((c) => c !== 'QS');
    const pool = nonQS.length > 0 ? nonQS : legal;
    const safeSpades = pool.filter((c) => !(suitOf(c) === 'S' && rankHigh(c) >= 12));
    return sortAsc(safeSpades.length > 0 ? safeSpades : pool)[0]!;
  }

  const leadSuit = suitOf(v.trick[0]!.card)!;
  const following = suitOf(legal[0]!) === leadSuit;

  if (following) {
    const win = currentWinner(v.trick)!;
    const under = legal.filter((c) => rankHigh(c) < rankHigh(win.card));
    if (under.length > 0) {
      // Duck with the highest card under the current winner.
      return sortDesc(under)[0]!;
    }
    const nonQS = legal.filter((c) => c !== 'QS');
    const pool = nonQS.length > 0 ? nonQS : legal;
    // Last to play on a clean trick: dump our highest card safely.
    if (v.trick.length === 3 && trickPoints(v.trick) === 0) {
      return sortDesc(pool)[0]!;
    }
    return sortAsc(pool)[0]!;
  }

  // Void in lead suit: dump QS, then high hearts, then highest card.
  if (legal.includes('QS')) return 'QS';
  const spadesHi = legal.filter((c) => c === 'AS' || c === 'KS');
  if (spadesHi.length > 0) return sortDesc(spadesHi)[0]!;
  const hearts = legal.filter((c) => suitOf(c) === 'H');
  if (hearts.length > 0) return sortDesc(hearts)[0]!;
  return sortDesc(legal)[0]!;
}

// ---------------------------------------------------------------- hard play

interface TableKnowledge {
  unseen: Set<Card>;
  unseenBySuit: Record<Suit, Card[]>;
  qsUnseen: boolean;
  pointsBySeat: number[];
  moonThreat: Seat | null;
  shootMoon: boolean;
  passedReceiver: Seat;
}

function buildKnowledge(v: HeartsView, seat: Seat, hand: readonly Card[]): TableKnowledge {
  const seen = new Set<Card>(v.played);
  for (const c of hand) seen.add(c);
  const unseen = new Set<Card>();
  const unseenBySuit: Record<Suit, Card[]> = { S: [], H: [], D: [], C: [] };
  for (const c of ALL_CARDS) {
    if (!seen.has(c)) {
      unseen.add(c);
      unseenBySuit[suitOf(c)!].push(c);
    }
  }

  const pointsBySeat = [0, 1, 2, 3].map((i) => v.heartsTaken[i]! + (v.qsTakenBy === i ? 13 : 0));
  const scorers = [0, 1, 2, 3].filter((i) => pointsBySeat[i]! > 0);

  let moonThreat: Seat | null = null;
  if (scorers.length === 1 && scorers[0] !== seat) {
    const t = scorers[0]!;
    if (
      pointsBySeat[t]! >= 7 ||
      v.heartsTaken[t]! >= 5 ||
      (v.qsTakenBy === t && v.heartsTaken[t]! >= 2) ||
      (v.trickNum >= 7 && pointsBySeat[t]! >= 4)
    ) {
      moonThreat = t;
    }
  }

  let shootMoon = false;
  if (scorers.length === 0 || (scorers.length === 1 && scorers[0] === seat)) {
    const myPts = pointsBySeat[seat]!;
    const highCards = hand.filter((c) => rankHigh(c) >= 12).length;
    const hearts = hand.filter((c) => suitOf(c) === 'H');
    const topHearts = hearts.filter((c) => rankHigh(c) >= 11).length;
    if (myPts >= 15 && highCards >= 3) {
      shootMoon = true;
    } else if (v.trickNum <= 2 && hearts.length >= 5 && topHearts >= 3 && hand.includes('AH') && highCards >= 7) {
      shootMoon = true;
    }
  }

  return {
    unseen,
    unseenBySuit,
    qsUnseen: unseen.has('QS'),
    pointsBySeat,
    moonThreat,
    shootMoon,
    passedReceiver: passTarget(seat, v.passDir),
  };
}

function remainingSeats(v: HeartsView, seat: Seat): Seat[] {
  const already = new Set(v.trick.map((p) => p.seat));
  already.add(seat);
  const out: Seat[] = [];
  for (let i = 1; i <= 3; i++) {
    const s = (seat + i) % 4;
    if (!already.has(s)) out.push(s);
  }
  return out;
}

function playHard(v: HeartsView, seat: Seat, hand: readonly Card[], legal: readonly Card[]): Card {
  const k = buildKnowledge(v, seat, hand);
  const remSeats = remainingSeats(v, seat);

  // 1. Self Shoot-the-Moon mode
  if (k.shootMoon) {
    if (v.trick.length === 0) {
      // Lead a boss card (highest card with no higher unseen cards in that suit).
      const bosses = legal.filter((c) => {
        const s = suitOf(c)!;
        return !k.unseenBySuit[s].some((u) => rankHigh(u) > rankHigh(c));
      });
      if (bosses.length > 0) return sortDesc(bosses)[0]!;
      return sortDesc(legal)[0]!;
    }
    const leadSuit = suitOf(v.trick[0]!.card)!;
    const win = currentWinner(v.trick)!;
    if (suitOf(legal[0]!) === leadSuit) {
      const above = legal.filter((c) => rankHigh(c) > rankHigh(win.card));
      if (above.length > 0) return sortDesc(above)[0]!;
      return sortAsc(legal)[0]!;
    }
    // Void while shooting moon: dump lowest useless card.
    const nonPts = legal.filter((c) => !isPointCard(c));
    return sortAsc(nonPts.length > 0 ? nonPts : legal)[0]!;
  }

  // 2. Block Opponent Moon Threat
  if (k.moonThreat !== null) {
    const threat = k.moonThreat;
    if (v.trick.length === 0) {
      // If hearts are broken and we have a high heart, lead it to win 1 heart and stop the moon.
      const hearts = legal.filter((c) => suitOf(c) === 'H');
      if (hearts.length > 0) {
        const highH = sortDesc(hearts)[0]!;
        if (!k.unseenBySuit.H.some((u) => rankHigh(u) > rankHigh(highH))) {
          return highH;
        }
      }
      // Or lead a suit where we have a boss card and threat is NOT void, to steal lead / control.
    } else {
      const leadSuit = suitOf(v.trick[0]!.card)!;
      const win = currentWinner(v.trick)!;
      const pts = trickPoints(v.trick);
      const following = suitOf(legal[0]!) === leadSuit;

      if (following) {
        const above = legal.filter((c) => rankHigh(c) > rankHigh(win.card) && c !== 'QS');
        // If there are points in the trick and threat is winning (or last to play and likely to win), take them!
        if (pts > 0 && above.length > 0 && (win.seat === threat || remSeats.includes(threat))) {
          // Win with lowest overtaking card (or highest if 4th seat) to break the moon!
          return v.trick.length === 3 ? sortDesc(above)[0]! : sortAsc(above)[0]!;
        }
      } else {
        // Void: NEVER feed points to moonThreat!
        if (win.seat === threat && !remSeats.some((s) => s !== threat && !v.voids[s]!.includes(leadSuit))) {
          const nonPts = legal.filter((c) => !isPointCard(c));
          if (nonPts.length > 0) return sortDesc(nonPts)[0]!;
        } else if (win.seat !== threat && !remSeats.includes(threat)) {
          // Safe to dump a heart onto another non-threat player to break the moon!
          const hearts = legal.filter((c) => suitOf(c) === 'H');
          if (hearts.length > 0) return sortDesc(hearts)[0]!;
        }
      }
    }
  }

  // 3. Standard Hard Defense
  if (v.trick.length === 0) {
    // Score each legal lead card (lower score = better lead).
    const scoreLead = (c: Card): number => {
      const s = suitOf(c)!;
      const r = rankHigh(c);
      const voidsInSuit = [0, 1, 2, 3].filter((i) => i !== seat && v.voids[i]!.includes(s)).length;
      const unseenCount = k.unseenBySuit[s].length;
      const lowerUnseen = k.unseenBySuit[s].filter((u) => rankHigh(u) < r).length;

      let penalty = r + voidsInSuit * 14;
      if (lowerUnseen === 0) penalty -= 8; // guaranteed not to win the trick if nobody is void!
      if (unseenCount === 0) penalty += 25; // opponents are all void in this suit!
      if (c === 'QS') penalty += 80;
      if (s === 'S' && r >= 13 && k.qsUnseen) penalty += 45; // don't lead AS/KS into unseen QS
      if (s === 'S' && r < 12 && k.qsUnseen && !hand.includes('QS')) penalty -= 10; // flush QS
      if (s === 'H') penalty += 10;
      return penalty;
    };
    return legal.slice().sort((a, b) => scoreLead(a) - scoreLead(b))[0]!;
  }

  const leadSuit = suitOf(v.trick[0]!.card)!;
  const win = currentWinner(v.trick)!;
  const pts = trickPoints(v.trick);
  const following = suitOf(legal[0]!) === leadSuit;

  if (following) {
    const under = legal.filter((c) => rankHigh(c) < rankHigh(win.card));
    if (under.length > 0) {
      // Immediately shed QS under AS or KS!
      if (under.includes('QS')) return 'QS';
      return sortDesc(under)[0]!;
    }

    // Cannot duck the current winner.
    const nonQS = legal.filter((c) => c !== 'QS');
    const pool = nonQS.length > 0 ? nonQS : legal;
    const remCanFollow = remSeats.some((s) => !v.voids[s]!.includes(leadSuit));

    if (v.trick.length === 3) {
      // 4th to play: we win this trick either way, so shed our highest non-QS card!
      // (Exception: keep QS if forced? We already excluded QS if possible.)
      return sortDesc(pool)[0]!;
    }

    // Earlier seat and forced above current winner:
    if (pts === 0 && leadSuit === 'S' && k.qsUnseen && remCanFollow) {
      // Avoid playing AS/KS if someone behind might drop QS, unless we only have AS/KS.
      const belowQS = pool.filter((c) => rankHigh(c) < 12);
      if (belowQS.length > 0) return sortDesc(belowQS)[0]!;
      return sortAsc(pool)[0]!;
    }

    // If someone behind isn't void and trick has no points yet, play lowest above winner so they might overtake.
    if (remCanFollow && pts === 0) {
      return sortAsc(pool)[0]!;
    }
    return sortAsc(pool)[0]!;
  }

  // Void in lead suit: slough highest danger cards first!
  if (legal.includes('QS')) return 'QS';
  if (k.qsUnseen) {
    const hiSpades = legal.filter((c) => c === 'AS' || c === 'KS');
    if (hiSpades.length > 0) return sortDesc(hiSpades)[0]!;
  }
  const hearts = legal.filter((c) => suitOf(c) === 'H');
  if (hearts.length > 0) return sortDesc(hearts)[0]!;

  // Otherwise dump highest card from shortest suit to build/preserve voids.
  const suitCounts: Record<Suit, number> = { S: 0, H: 0, D: 0, C: 0 };
  for (const c of hand) {
    const s = suitOf(c);
    if (s) suitCounts[s]++;
  }
  return legal
    .slice()
    .sort((a, b) => {
      const score = (c: Card) => rankHigh(c) * 2 + (suitCounts[suitOf(c)!] <= 2 ? 10 : 0);
      return score(b) - score(a);
    })[0]!;
}

export function botMove(v: HeartsView, seat: Seat, level: BotLevel, rng: Rng): HeartsAction | null {
  if (v.phase === 'trickDone' || v.phase === 'handOver' || v.phase === 'over') return null;

  const hand = v.hands[seat];
  if (!Array.isArray(hand) || hand.length === 0) return null;

  if (v.phase === 'pass') {
    if (v.passReady[seat]) return null;
    const cards =
      level === 'easy'
        ? choosePassEasy(hand, rng)
        : level === 'normal'
          ? choosePassNormal(hand)
          : choosePassHard(hand);
    return { t: 'pass', cards };
  }

  const legal = legalPlays(hand, v.trick, v.trickNum, v.heartsBroken, v.settings);
  if (legal.length === 0) return null;
  if (legal.length === 1) return { t: 'play', card: legal[0]! };

  const card =
    level === 'easy'
      ? legal[rng.int(legal.length)]!
      : level === 'normal'
        ? playNormal(v, legal)
        : playHard(v, seat, hand, legal);

  return { t: 'play', card };
}
