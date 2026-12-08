/**
 * Spades bots (easy / normal / hard).
 * Bots operate strictly on SpadesView (their own hand + public table info), never seeing hidden hands.
 */
import { rankHigh, suitOf, SUITS, type Card, type Suit } from '../../cards/deck';
import type { BotLevel, Rng, Seat } from '../types';
import { beats, legalCards, partnerOf, suitIndex, teamOf, type SpadesAction, type SpadesView, type TrickCard } from './engine';

const RANKS_HIGH = [2, 3, 4, 5, 6, 7, 8, 9, 10, 11, 12, 13, 14] as const;

function groupBySuit(cards: readonly Card[]): Record<Suit, Card[]> {
  const out: Record<Suit, Card[]> = { S: [], H: [], D: [], C: [] };
  for (const c of cards) out[suitOf(c)!].push(c);
  for (const s of SUITS) out[s].sort((a, b) => rankHigh(a) - rankHigh(b));
  return out;
}

function currentWinning(trick: readonly TrickCard[]): TrickCard {
  const lead = suitOf(trick[0]!.card)!;
  let best = trick[0]!;
  for (let i = 1; i < trick.length; i++) {
    if (beats(trick[i]!.card, best.card, lead)) best = trick[i]!;
  }
  return best;
}

function lowestCard(cards: readonly Card[]): Card {
  return cards.slice().sort((a, b) => {
    const sa = suitOf(a) === 'S' ? 1 : 0;
    const sb = suitOf(b) === 'S' ? 1 : 0;
    return sa - sb || rankHigh(a) - rankHigh(b);
  })[0]!;
}

function highestCard(cards: readonly Card[]): Card {
  return cards.slice().sort((a, b) => {
    const sa = suitOf(a) === 'S' ? 1 : 0;
    const sb = suitOf(b) === 'S' ? 1 : 0;
    return sa - sb || rankHigh(b) - rankHigh(a);
  })[0]!;
}

function lowestRank(cards: readonly Card[]): Card {
  return cards.slice().sort((a, b) => rankHigh(a) - rankHigh(b))[0]!;
}

function highestRank(cards: readonly Card[]): Card {
  return cards.slice().sort((a, b) => rankHigh(b) - rankHigh(a))[0]!;
}

// ---------------------------------------------------------------- bidding

function shouldBidNil(hand: readonly Card[], v: SpadesView, seat: Seat): boolean {
  if (!v.settings.nil) return false;
  const partnerBid = v.bids[partnerOf(seat)];
  if (partnerBid === 0) return false; // avoid double nil

  const bySuit = groupBySuit(hand);
  const spades = bySuit.S;
  if (spades.length >= 4) return false;
  for (const c of spades) {
    const r = rankHigh(c);
    if (r >= 12) return false; // A, K, Q of spades too dangerous
    if (r === 11 && spades.length < 3) return false;
    if (r === 10 && spades.length < 2) return false;
  }

  let highCards = 0;
  for (const s of ['H', 'D', 'C'] as const) {
    const cards = bySuit[s];
    if (cards.length === 0) continue;
    for (const c of cards) {
      const r = rankHigh(c);
      if (r === 14) return false; // Ace in side suit
      if (r === 13 && cards.length < 4) return false;
      if (r === 12 && cards.length < 3) return false;
      if (r === 11 && cards.length < 2) return false;
      if (r >= 11) highCards++;
    }
    if (cards.length === 1 && rankHigh(cards[0]!) >= 9) return false;
    if (cards.length === 2 && rankHigh(cards[0]!) >= 8) return false;
  }

  return highCards <= 2;
}

function estimateTricks(hand: readonly Card[], level: 'normal' | 'hard', v: SpadesView, seat: Seat): number {
  const bySuit = groupBySuit(hand);
  let tricks = 0;

  // Spades
  const sp = bySuit.S;
  const spRanks = new Set(sp.map(rankHigh));
  if (spRanks.has(14)) tricks += 1;
  if (spRanks.has(13)) tricks += sp.length >= 2 ? 0.95 : 0.45;
  if (spRanks.has(12)) tricks += sp.length >= 3 ? 0.8 : sp.length === 2 ? 0.35 : 0.1;
  if (level === 'hard' && spRanks.has(11) && sp.length >= 4) tricks += 0.5;
  if (sp.length >= 4) tricks += (sp.length - 3) * (level === 'hard' ? 0.85 : 0.75);

  // Side suits
  let shortValue = 0;
  for (const s of ['H', 'D', 'C'] as const) {
    const cards = bySuit[s];
    const ranks = new Set(cards.map(rankHigh));
    if (ranks.has(14)) tricks += cards.length <= 5 ? 1 : 0.85;
    if (ranks.has(13)) tricks += cards.length >= 2 && cards.length <= 4 ? 0.85 : cards.length >= 5 ? 0.6 : 0.2;
    if (ranks.has(12) && cards.length >= 3) tricks += 0.4;
    if (cards.length === 0) shortValue += 0.75;
    else if (cards.length === 1) shortValue += 0.4;
  }
  const spareSpades = Math.max(0, sp.length - (spRanks.has(14) ? 1 : 0) - (spRanks.has(13) ? 1 : 0));
  tricks += Math.min(shortValue, spareSpades * 0.85);

  if (level === 'hard') {
    const partnerBid = v.bids[partnerOf(seat)];
    const teamBags = v.teamBags[teamOf(seat)];
    if (partnerBid === 0) tricks += 0.35; // covering nil tends to win a bit more
    else if (teamBags >= 7) tricks -= 0.3; // avoid bag penalty
  }

  const bid = Math.round(tricks);
  const partnerBid = v.bids[partnerOf(seat)];
  const maxReasonable = partnerBid !== null && partnerBid > 0 ? Math.max(1, 13 - partnerBid + 1) : 13;
  return Math.max(1, Math.min(maxReasonable, Math.min(13, bid)));
}

function chooseBid(hand: readonly Card[], v: SpadesView, seat: Seat, level: BotLevel): number {
  if (level === 'easy') {
    const ak = hand.filter((c) => rankHigh(c) >= 13).length;
    return Math.max(1, Math.min(13, ak));
  }
  if (level === 'normal') {
    return estimateTricks(hand, 'normal', v, seat);
  }
  if (shouldBidNil(hand, v, seat)) return 0;
  return estimateTricks(hand, 'hard', v, seat);
}

// ---------------------------------------------------------------- play

function normalPlay(legal: readonly Card[], v: SpadesView, seat: Seat): Card {
  const partner = partnerOf(seat);
  const bySuit = groupBySuit(legal);

  if (v.trick.length === 0) {
    // Cash a side-suit Ace if legal
    for (const s of ['H', 'D', 'C'] as const) {
      const top = bySuit[s][bySuit[s].length - 1];
      if (top && rankHigh(top) === 14) return top;
    }
    // Lead low from shortest non-spade suit
    const nonSpadeSuits = (['H', 'D', 'C'] as const).filter((s) => bySuit[s].length > 0);
    if (nonSpadeSuits.length > 0) {
      nonSpadeSuits.sort((a, b) => bySuit[a].length - bySuit[b].length);
      return bySuit[nonSpadeSuits[0]!][0]!;
    }
    return lowestRank(legal);
  }

  const leadSuit = suitOf(v.trick[0]!.card)!;
  const best = currentWinning(v.trick);
  const winning = legal.filter((c) => beats(c, best.card, leadSuit));

  // Duck when partner is winning (if 4th seat, or partner has a strong winner)
  if (best.seat === partner && (v.trick.length === 3 || rankHigh(best.card) >= 12 || suitOf(best.card) === 'S')) {
    return lowestCard(legal);
  }

  if (winning.length > 0) {
    // Win cheaply (following suit with lowest winner, or cutting with lowest winning spade)
    return lowestRank(winning);
  }

  // Cannot win: shed lowest non-spade
  return lowestCard(legal);
}

function hardPlay(hand: readonly Card[], legal: readonly Card[], v: SpadesView, seat: Seat): Card {
  const partner = partnerOf(seat);
  const opp1 = (seat + 1) % 4;
  const opp2 = (seat + 3) % 4;
  const myBid = v.bids[seat] ?? 1;
  const partnerBid = v.bids[partner] ?? 1;
  const iAmNil = myBid === 0 && v.tricksWon[seat]! === 0;
  const partnerIsNil = partnerBid === 0 && v.tricksWon[partner]! === 0;
  const oppNil = [opp1, opp2].find((o) => v.bids[o] === 0 && v.tricksWon[o]! === 0);

  const teamContract = (myBid > 0 ? myBid : 0) + (partnerBid > 0 ? partnerBid : 0);
  const teamTricks = (myBid > 0 ? v.tricksWon[seat]! : 0) + (partnerBid > 0 ? v.tricksWon[partner]! : 0);
  const contractMade = teamContract > 0 && teamTricks >= teamContract && !partnerIsNil;

  // Build unseen tracker from playedCards + my hand
  const seenBySuit: Record<Suit, Set<number>> = { S: new Set(), H: new Set(), D: new Set(), C: new Set() };
  for (const c of v.playedCards) seenBySuit[suitOf(c)!].add(rankHigh(c));
  for (const c of hand) seenBySuit[suitOf(c)!].add(rankHigh(c));

  const isBoss = (c: Card): boolean => {
    const s = suitOf(c)!;
    const r = rankHigh(c);
    for (const hr of RANKS_HIGH) {
      if (hr > r && !seenBySuit[s].has(hr)) return false;
    }
    return true;
  };

  const oppVoidIn = (s: Suit): boolean => v.voids[opp1]![suitIndex(s)]! || v.voids[opp2]![suitIndex(s)]!;
  const oppHasSpades = !v.voids[opp1]![0] || !v.voids[opp2]![0];
  const bySuit = groupBySuit(legal);
  const fullBySuit = groupBySuit(hand);

  // ---- Mode 1: I am trying to keep Nil ----
  if (iAmNil) {
    if (v.trick.length === 0) {
      // Lead lowest card from a suit where higher cards remain unseen
      const candidates = legal.slice().sort((a, b) => {
        const aNonS = suitOf(a) === 'S' ? 1 : 0;
        const bNonS = suitOf(b) === 'S' ? 1 : 0;
        return rankHigh(a) - rankHigh(b) || aNonS - bNonS;
      });
      return candidates[0]!;
    }
    const leadSuit = suitOf(v.trick[0]!.card)!;
    const best = currentWinning(v.trick);
    const losers = legal.filter((c) => !beats(c, best.card, leadSuit));
    if (losers.length > 0) {
      // Shed highest losing card (prefer discarding high spades or dangerous high side cards)
      return highestRank(losers);
    }
    // Forced to beat current winner: if 4th seat, shed highest; else lowest winning so partner can overtake
    return v.trick.length === 3 ? highestRank(legal) : lowestRank(legal);
  }

  // ---- Mode 2: Partner is Nil — protect partner! ----
  if (partnerIsNil) {
    if (v.trick.length === 0) {
      // Cash boss cards so partner can safely follow low or dump
      const bosses = legal.filter(isBoss);
      if (bosses.length > 0) {
        const sideBoss = bosses.find((c) => suitOf(c) !== 'S');
        return sideBoss ?? bosses[0]!;
      }
      // Lead a suit partner is void in if we have one, else highest non-spade
      for (const s of ['H', 'D', 'C'] as const) {
        if (bySuit[s].length > 0 && v.voids[partner]![suitIndex(s)]) return bySuit[s][0]!;
      }
      return highestCard(legal);
    }
    const leadSuit = suitOf(v.trick[0]!.card)!;
    const best = currentWinning(v.trick);
    const winning = legal.filter((c) => beats(c, best.card, leadSuit));
    const partnerPlayed = v.trick.some((tc) => tc.seat === partner);

    if (best.seat === partner && winning.length > 0) {
      // Overtake partner's winning card!
      return lowestRank(winning);
    }
    if (!partnerPlayed && winning.length > 0) {
      // Partner plays after us: play high to ensure we win over partner
      const bosses = winning.filter(isBoss);
      return bosses[0] ?? highestRank(winning);
    }
    if (partnerPlayed && best.seat !== partner) {
      // Partner already safely ducked; play sensibly
      if (contractMade) {
        const losers = legal.filter((c) => !beats(c, best.card, leadSuit));
        if (losers.length > 0) return highestCard(losers);
      }
      if (winning.length > 0 && !contractMade) return lowestRank(winning);
      return lowestCard(legal);
    }
    return lowestCard(legal);
  }

  // ---- Mode 3: Opponent is Nil — try to set them! ----
  if (oppNil !== undefined) {
    if (v.trick.length === 0) {
      // Lead low in a suit oppNil is NOT known void in
      const nonVoid = legal.filter((c) => !v.voids[oppNil]![suitIndex(suitOf(c)!)]);
      const pool = nonVoid.length > 0 ? nonVoid : legal;
      return lowestCard(pool);
    }
    const leadSuit = suitOf(v.trick[0]!.card)!;
    const best = currentWinning(v.trick);
    const losers = legal.filter((c) => !beats(c, best.card, leadSuit));
    // If the nil bidder is currently winning, DO NOT overtake them!
    if (best.seat === oppNil && losers.length > 0) {
      return highestCard(losers);
    }
    // If nil bidder hasn't played yet, stay low to force them to take it
    const oppNilPlayed = v.trick.some((tc) => tc.seat === oppNil);
    if (!oppNilPlayed && losers.length > 0) {
      return lowestCard(legal);
    }
  }

  // ---- Mode 4: Contract already made — avoid bags! ----
  if (contractMade) {
    if (v.trick.length === 0) {
      return lowestCard(legal);
    }
    const leadSuit = suitOf(v.trick[0]!.card)!;
    const best = currentWinning(v.trick);
    const losers = legal.filter((c) => !beats(c, best.card, leadSuit));
    if (losers.length > 0) {
      // Dump highest non-spade loser to avoid winning future tricks
      const nonSpadeLosers = losers.filter((c) => suitOf(c) !== 'S');
      return highestRank(nonSpadeLosers.length > 0 ? nonSpadeLosers : losers);
    }
    return v.trick.length === 3 ? highestCard(legal) : lowestCard(legal);
  }

  // ---- Mode 5: Normal strategic play ----
  if (v.trick.length === 0) {
    // 1. Cash side boss cards where opponents aren't void (or even if void when spades are exhausted)
    for (const s of ['H', 'D', 'C'] as const) {
      const cards = bySuit[s];
      if (cards.length === 0) continue;
      const top = cards[cards.length - 1]!;
      if (isBoss(top) && (!oppVoidIn(s) || !oppHasSpades)) return top;
    }
    // 2. If partner is void in a side suit and we have non-boss cards there, lead low for partner to ruff
    for (const s of ['H', 'D', 'C'] as const) {
      if (bySuit[s].length > 0 && v.voids[partner]![suitIndex(s)] && !v.voids[partner]![0]) {
        return bySuit[s][0]!;
      }
    }
    // 3. Draw trump if spades are broken and we hold boss spade with spare spades
    if (v.spadesBroken && bySuit.S.length >= 2) {
      const topS = bySuit.S[bySuit.S.length - 1]!;
      if (isBoss(topS)) return topS;
    }
    // 4. Cash any boss card
    const anyBoss = legal.find(isBoss);
    if (anyBoss && suitOf(anyBoss) !== 'S') return anyBoss;
    // 5. Lead low from shortest non-spade suit (to create a void for ruffing)
    const nonSpadeSuits = (['H', 'D', 'C'] as const).filter((s) => bySuit[s].length > 0);
    if (nonSpadeSuits.length > 0) {
      nonSpadeSuits.sort((a, b) => fullBySuit[a].length - fullBySuit[b].length);
      return bySuit[nonSpadeSuits[0]!][0]!;
    }
    return lowestRank(legal);
  }

  const leadSuit = suitOf(v.trick[0]!.card)!;
  const best = currentWinning(v.trick);
  const winning = legal.filter((c) => beats(c, best.card, leadSuit));

  if (best.seat === partner) {
    // Duck if 4th seat, or partner is winning with a boss card or a spade or rank >= 12
    if (v.trick.length === 3 || isBoss(best.card) || suitOf(best.card) === 'S' || rankHigh(best.card) >= 12) {
      return lowestCard(legal);
    }
    // In 2nd/3rd seat when partner has a weak lead (e.g. 9), overtake with boss if we have one
    const bossWin = winning.find((c) => suitOf(c) === leadSuit && isBoss(c));
    if (bossWin) return bossWin;
    return lowestCard(legal);
  }

  if (winning.length > 0) {
    // Prefer winning without using a spade if following suit, using cheapest winning card
    const followWins = winning.filter((c) => suitOf(c) === leadSuit);
    if (followWins.length > 0) {
      // In 4th seat or if a cheap card is already boss, win as cheaply as possible
      if (v.trick.length === 3) return lowestRank(followWins);
      const boss = followWins.find(isBoss);
      const lowWin = lowestRank(followWins);
      // If our lowest winning card is adjacent in rank to our boss (e.g. K when we hold A-K), play the boss or lowWin
      return boss && rankHigh(boss) - rankHigh(lowWin) <= 1 ? boss : lowWin;
    }
    // Trumping: use lowest winning spade
    return lowestRank(winning);
  }

  // Cannot win: discard low card from shortest non-spade suit (to establish a void!)
  const nonSpades = legal.filter((c) => suitOf(c) !== 'S');
  if (nonSpades.length > 0) {
    nonSpades.sort((a, b) => {
      const lenA = fullBySuit[suitOf(a)!].length;
      const lenB = fullBySuit[suitOf(b)!].length;
      return rankHigh(a) - rankHigh(b) || lenA - lenB;
    });
    return nonSpades[0]!;
  }
  return lowestRank(legal);
}

export function botMove(v: SpadesView, seat: Seat, level: BotLevel, rng: Rng): SpadesAction | null {
  if (v.phase === 'handOver' || v.phase === 'trickDone' || v.phase === 'over') return null;
  if (v.turn !== seat) return null;

  const myHand = v.hands[seat];
  if (!Array.isArray(myHand) || myHand.length === 0) return null;

  if (v.phase === 'bid') {
    return { t: 'bid', n: chooseBid(myHand, v, seat, level) };
  }

  if (v.phase === 'play') {
    const legal = legalCards(myHand, v.trick, v.spadesBroken);
    if (legal.length === 0) return null;
    if (level === 'easy') {
      return { t: 'play', card: legal[rng.int(legal.length)]! };
    }
    if (level === 'normal') {
      return { t: 'play', card: normalPlay(legal, v, seat) };
    }
    return { t: 'play', card: hardPlay(myHand, legal, v, seat) };
  }

  return null;
}
