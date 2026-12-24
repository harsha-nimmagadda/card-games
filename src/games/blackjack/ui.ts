/** Salon 21: the Blackjack table. Layout in layout.ts, artwork in art.ts, sliding chips in kits/chips.ts. */
import { keysFor, Motion } from '../../cards/anim';
import { seatColor } from '../../cards/colors';
import { CardTable, type BarButton } from '../../cards/controls';
import type { Card } from '../../cards/deck';
import type { Placed } from '../../cards/layout';
import { drawCard, drawCustomCard, formatChips, roundRect, type CardOpts } from '../../cards/render';
import { ChipFlights, drawChipPiles, reducedMotion, type Pt } from '../../kits/chips';
import { createCoach } from '../../ui/coach';
import { h } from '../../ui/dom';
import type { GameUI, Seat, UICtx } from '../types';
import { C, cardHeight, CHIPS, drawBetCircle, drawCounter, drawGlove, drawResult, drawSeat, drawShoe, drawTag, drawTrayChip, HUD, label, paintFace, paintSalon, RESULT_WORD, SKIN, TITLE } from './art';
import { cardPoints, handTotal, isNaturalBlackjack, RISE_EVERY, roundNet, type BJAction, type BJHandView, type BJSeatView, type BJSettings, type BJView, type PlayActionName } from './engine';
import { betSpots, computeLayout, placeHands, trayValues, type HandSlot, type Layout } from './layout';
import { sounds } from './sounds';

const DEAL_GAP = 95;
const FLY_MS = 280;
/** The hole card lifts for a moment before it turns. */
const BREATH_MS = 260;
const FLIP_MS = 280;
const ROLL_MS = 320;
const COACH = [
  { title: 'Beat the dealer', text: 'Get closer to 21 than the dealer without going over. Faces count 10, an ace counts 1 or 11. The dealer must draw up to 17.' },
  { title: 'Place a bet', text: 'Tap the chips to build your bet, tap the circle to take the last one back, then press Deal.' },
  { title: 'Tap or swipe', text: 'Tap your cards to hit and swipe across them to stand, or use the buttons. Double takes one last card for twice the bet; Split makes two hands of a pair.' },
];

const signed = (n: number): string => (n > 0 ? `+${formatChips(n)}` : n < 0 ? `−${formatChips(-n)}` : '0');

export function createUI(ctx: UICtx<BJAction, BJSettings>): GameUI<BJView> {
  let view: BJView | null = null;
  let viewer: Seat | null = null;
  let canAct = false;
  /** Chips laid out for the next bet, in the order they were tapped. */
  let stack: number[] = [];
  let dealEnd = 0;
  let resultAt = 0;
  let holeAt = -1e9;
  let turnAt = 0;
  const calm = reducedMotion();
  const motion = new Motion(calm ? 0 : FLY_MS);
  const flights = new ChipFlights();
  const counters = new Map<string, { from: number; to: number; start: number }>();
  const timers = new Set<ReturnType<typeof setTimeout>>();

  let L: Layout | null = null;
  let Lkey = '';
  const seatOfMine = (): Seat => viewer ?? ctx.localSeats[0] ?? 0;
  const layoutFor = (w: number, ht: number): Layout => {
    const key = `${w}|${ht}|${seatOfMine()}`;
    if (!L || key !== Lkey) {
      L = computeLayout(w, ht, ctx.players.length, seatOfMine());
      Lkey = key;
    }
    return L;
  };
  const later = (ms: number, f: () => void) => {
    const id = setTimeout(() => {
      timers.delete(id);
      f();
    }, ms);
    timers.add(id);
  };
  const pending = () => stack.reduce((a, b) => a + b, 0);
  const settled = (v: BJView) => v.phase === 'roundOver' || v.phase === 'over';
  const showResults = (v: BJView, now: number) => settled(v) && now >= resultAt;

  const spot = (l: Layout, place: string): Pt | null => {
    if (place === 'house') return { x: l.dealerBox.x + l.dealerBox.w / 2, y: l.dealerBox.y };
    const [kind, id] = place.split(':');
    const s = Number(id);
    const o = l.opp.find((k) => k.seat === s);
    if (kind === 'seat') {
      const b = o?.plate ?? l.me;
      return { x: b.x + b.w / 2, y: b.y + b.h / 2 };
    }
    if (o) return { x: o.cards.x + o.cards.w / 2, y: o.cards.y + o.cards.h * 0.7 };
    return { x: l.bet.x + 24 * l.u, y: l.bet.y + l.bet.h * 0.55 };
  };

  // ------------------------------------------------------------------ drawing

  const paintCard = (g: CanvasRenderingContext2D, card: Card | null, p: Placed, o: CardOpts = {}) => {
    if (card) drawCustomCard(g, card, (k, w, ht) => paintFace(k, card, w, ht), p.x, p.y, p.w, { angle: p.angle, ...o });
    else drawCard(g, null, p.x, p.y, p.w, { angle: p.angle, ...o });
  };

  /** Not dealt yet: a card waiting for its turn must not be seen. */
  const inShoe = (p: Placed, shoe: Placed): boolean => p.x === shoe.x && p.y === shoe.y;

  /** Rolls towards the hand's total; a new counter starts at the value of the first card. */
  const counterValue = (key: string, total: number, first: number, now: number): number => {
    let c = counters.get(key);
    if (!c) counters.set(key, (c = { from: Math.min(first, total), to: total, start: calm ? -1e9 : Math.max(now, dealEnd) }));
    else if (c.to !== total) {
      const from = c.from + (c.to - c.from) * Math.max(0, Math.min(1, (now - c.start) / ROLL_MS));
      Object.assign(c, { from: total < from ? total : Math.round(from), to: total, start: calm ? -1e9 : now + FLY_MS * 0.7 });
    }
    const t = Math.max(0, Math.min(1, (now - c.start) / ROLL_MS));
    return c.from + (c.to - c.from) * t;
  };
  const settledCounter = (key: string, now: number): boolean => {
    const c = counters.get(key);
    return !c || now >= c.start + ROLL_MS;
  };
  const softText = (cards: Card[]): string | undefined => {
    const t = handTotal(cards);
    return t.soft && t.total < 21 ? `${t.total - 10}/${t.total}` : undefined;
  };

  const drawTable = (g: CanvasRenderingContext2D, w: number, ht: number, now: number) => {
    const v = view;
    if (!v || w < 80 || ht < 80) return;
    const l = layoutFor(w, ht);
    const u = l.u;
    const me = seatOfMine();
    const n = v.seats.length;
    const open = showResults(v, now);
    const calmHole = calm || now >= holeAt + BREATH_MS + FLIP_MS;

    const rounds = v.maxRounds === 'broke' ? `Round ${v.round}` : `Round ${v.round} of ${v.maxRounds}`;
    const rise = v.maxRounds === 'broke' ? `, doubles in ${RISE_EVERY - ((v.round - 1) % RISE_EVERY)}` : '';

    drawShoe(g, l.shoe, v.shoe / (v.decks * 52), v.shoe, u);
    const shoeSpot: Placed = { x: l.shoe.x + l.shoe.w / 2, y: l.shoe.y + 14 * u, angle: 0.25, w: 30 * u };

    // ---- order of the deal: seat by seat, dealer last, twice
    const live = v.seats.map((s, i) => (s.hands.length ? i : -1)).filter((i) => i >= 0);
    const dealDelay = (pos: number, ci: number) => (ci < 2 && now < dealEnd ? Math.max(0, dealEnd - FLY_MS - (2 * (live.length + 1) - 1 - (ci * (live.length + 1) + pos)) * DEAL_GAP - now) : 0);

    // ---- dealer
    const dn = v.dealer.length;
    const dw = Math.min(l.dealerW, (l.dealer.w - 4) / 2.06);
    const dstep = dn > 1 ? Math.min(dw * 1.06, (l.dealer.w - dw) / (dn - 1)) : 0;
    const dcx = l.dealer.x + l.dealer.w / 2;
    const span = dn ? dw + dstep * (dn - 1) : dw * 2;
    const gs = (l.compact ? 25 : 34) * u;
    const breathing = v.dealerRevealed && !calmHole;
    const gx = (side: -1 | 1): Placed => ({
      x: dcx + side * Math.min(l.dealerBox.w / 2 - gs * 0.5, span / 2 + gs * 0.62) + (side < 0 && breathing ? gs * 0.25 : 0),
      y: l.dealer.y + l.dealer.h * 0.42 + (side < 0 && breathing ? gs * 0.12 : 0),
      angle: 0,
      w: 0,
    });
    const glove = (side: -1 | 1) => {
      const p = motion.at(`glove${side}`, gx(side), now);
      drawGlove(g, p.x, p.y, gs, side);
    };
    glove(-1);
    glove(1);
    const rail = l.info.y + l.info.h;
    g.fillStyle = C.lacquer;
    g.fillRect(0, 0, w, rail);
    g.fillStyle = C.brass;
    g.fillRect(0, rail, w, 1.5);
    label(g, `${rounds}  ·  Bets ${formatChips(v.minBet)} to ${formatChips(v.maxBet)}${rise}`, w / 2, l.info.y + l.info.h / 2, Math.min(14.5, 13.5 * Math.max(0.95, u)), { color: C.dim, max: l.info.w });
    for (let i = 0; i < dn; i++) {
      const key = `d:${v.round}:${i}`;
      motion.from(key, shoeSpot, dealDelay(live.length, i));
      const p = motion.at(key, { x: dcx + (i - (dn - 1) / 2) * dstep, y: l.dealer.y + l.dealer.h / 2, angle: 0, w: dw }, now);
      if (inShoe(p, shoeSpot)) continue;
      const c = v.dealer[i] ?? null;
      if (i === 1 && c && !calmHole) {
        const t = (now - holeAt - BREATH_MS) / FLIP_MS;
        const lift = Math.sin(Math.min(1, Math.max(0, (now - holeAt) / BREATH_MS)) * (Math.PI / 2)) * 5 * u * (t > 0 ? 1 - t : 1);
        g.save();
        g.translate(p.x, p.y - lift);
        g.scale(t <= 0 ? 1 : Math.max(0.04, Math.abs(Math.cos(t * Math.PI))), 1);
        paintCard(g, t < 0.5 ? null : c, { x: 0, y: 0, angle: 0, w: p.w });
        g.restore();
      } else paintCard(g, c, p);
    }
    if (dn && now >= dealEnd - FLY_MS) {
      const known = v.dealer.filter((c, i): c is Card => c !== null && (i !== 1 || calmHole));
      const t = handTotal(known);
      const key = `d:${v.round}`;
      const val = counterValue(key, t.total, cardPoints(known[0]!), now);
      const done = settledCounter(key, now);
      const cy = l.dealerTag.y + l.dealerTag.h / 2;
      drawCounter(g, dcx, cy, l.dealerTag.h, val, { text: done ? softText(known) : undefined, drop: t.bust && done ? 1 : 0, active: v.phase === 'dealer' });
      if (t.bust && done) drawTag(g, 'Bust', dcx + 42 * u, cy, 12.5 * u, 60 * u, { line: C.redHi });
      else if (v.dealerRevealed && calmHole && isNaturalBlackjack(known)) drawTag(g, 'Blackjack', dcx + 54 * u, cy, 12.5 * u, 74 * u, { bg: C.brassHi, fg: C.lacquer });
    }

    // ---- the others
    for (const o of l.opp) {
      const s = o.seat;
      const seat = v.seats[s]!;
      const acting = !seat.out && v.toAct.includes(s) && !settled(v);
      const cx = o.cards.x + o.cards.w / 2;
      const inBet = seat.hands.length === 0;
      if (inBet) {
        const landed = seat.bet - flights.incoming(`bet:${s}`, now);
        if (landed > 0) {
          drawChipPiles(g, landed, cx, o.cards.y + o.cards.h * 0.66, 9 * u, CHIPS, 2);
        } else if (!seat.out && v.phase === 'bet') label(g, 'Betting…', cx, o.cards.y + o.cards.h * 0.6, 12.5 * u, { color: C.dim, max: o.cards.w });
      } else drawCards(g, v, s, placeHands(o.cards, o.cardW, seat.hands.map((k) => k.cards.length)), o.cards.y + o.cards.h / 2, shoeSpot, now, dealDelay(live.indexOf(s), 0), dealDelay(live.indexOf(s), 1), open);
      if (!inBet && now >= dealEnd) {
        const ty = o.tag.y + o.tag.h / 2;
        if (open) resultTag(g, seat, cx, ty, 12 * u, o.tag.w);
        else {
          const active = v.phase === 'play' && v.turnSeat === s;
          drawTag(g, seat.hands.map((k) => totalText(k)).join(' · '), cx, ty, 12.5 * u, o.tag.w, { line: active ? C.brassHi : undefined });
        }
      }
      drawSeat(g, o.plate, seatLook(v, s, now, acting, open), u);
      const staked = seat.hands.reduce((a, k) => a + k.bet, 0) || seat.bet;
      if (staked > 0) label(g, `Bet ${formatChips(staked)}${seat.insuranceBet && v.phase !== 'bet' ? ' + ins.' : ''}`, cx, o.bet.y + o.bet.h / 2, 12 * u, { max: o.bet.w });
    }

    // ---- line between the table and me
    drawBanner(g, v, me, l, now, open, n);

    // ---- me
    const mine = v.seats[me]!;
    if (mine.hands.length === 0) drawBetting(g, v, mine, l, now, me);
    else {
      const slots = placeHands(l.hand, l.handW, mine.hands.map((k) => k.cards.length));
      const top = l.hand.y + l.counterH + 5 * u;
      const pos = live.indexOf(me);
      mine.hands.forEach((_, i) => {
        if (v.phase !== 'play' || v.turnSeat !== me || v.turnHand !== i || now < dealEnd) return;
        const k = slots[i]!;
        roundRect(g, k.cx - k.width / 2 - 5, top - 5, k.width + 10, cardHeight(k.w) + 10, 7);
        g.fillStyle = 'rgba(240,213,149,.25)';
        g.fill();
        g.lineWidth = 2.4;
        g.strokeStyle = C.brassHi;
        g.stroke();
      });
      drawCards(g, v, me, slots, null, shoeSpot, now, dealDelay(pos, 0), dealDelay(pos, 1), open, top);
      if (now >= dealEnd - FLY_MS) {
        mine.hands.forEach((k, i) => {
          const sl = slots[i]!;
          const t = handTotal(k.cards);
          const key = `p:${v.round}:${me}:${mine.hands.length}:${i}`;
          const val = counterValue(key, t.total, cardPoints(k.cards[0]!), now);
          const done = settledCounter(key, now);
          const active = v.phase === 'play' && v.turnSeat === me && v.turnHand === i;
          const cy = l.hand.y + l.counterH / 2;
          const ch = Math.min(l.counterH, sl.w * 0.62);
          drawCounter(g, sl.cx, cy, ch, val, { text: done ? softText(k.cards) : undefined, active, drop: t.bust && done ? 1 : 0 });
          const by = top + cardHeight(sl.w) - 11 * u;
          const max = l.hand.w / mine.hands.length - 4;
          const size = (mine.hands.length > 2 ? 11.5 : 14) * u;
          if (open && k.result) drawResult(g, k.result, k.net ? signed(k.net) : '', sl.cx, by, size, max);
          else if (done && now >= dealEnd && isNaturalBlackjack(k.cards, k.fromSplit)) drawResult(g, 'blackjack', '', sl.cx, by, size, max);
          else if (done && t.bust) drawResult(g, 'bust', '', sl.cx, by, size, max);
          else if (k.surrendered) drawResult(g, 'surrender', '', sl.cx, by, size, max);
          else if (k.doubled) drawTag(g, 'Doubled', sl.cx, by, size * 0.92, max, { line: C.brass });
        });
      }
    }
    drawSeat(g, l.me, seatLook(v, me, now, canAct && !settled(v), open), u);
    drawMyBet(g, mine, me, l, now, open);

    flights.draw(now, (p) => spot(l, p), (amount, p) => drawChipPiles(g, amount, p.x, p.y, 8 * u, CHIPS, 2));

    motion.endFrame();
    let left = Math.max(motion.busy(now) ? motion.remaining(now) : 0, flights.remaining(now), dealEnd - now, holeAt + BREATH_MS + FLIP_MS - now, settled(v) ? resultAt - now : 0);
    for (const c of counters.values()) left = Math.max(left, c.start + ROLL_MS - now);
    if (left > 0 && !calm) table.pc.animate(left + 30);
  };

  /** Cards of one seat; keys follow the card, so a split slides its cards apart. */
  function drawCards(g: CanvasRenderingContext2D, v: BJView, s: Seat, slots: HandSlot[], cy: number | null, shoe: Placed, now: number, d0: number, d1: number, open: boolean, top = 0) {
    const hands = v.seats[s]!.hands;
    const keys = keysFor(hands.flatMap((k) => k.cards), `p:${v.round}:${s}:`);
    let k = 0;
    hands.forEach((hand, i) => {
      const sl = slots[i]!;
      const lost = open && (hand.result === 'lose' || hand.result === 'bust' || hand.result === 'surrender');
      hand.cards.forEach((card, ci) => {
        const key = keys[k++]!;
        motion.from(key, shoe, ci === 0 ? d0 : ci === 1 ? d1 : 0);
        const p = motion.at(key, { x: sl.cx - sl.width / 2 + sl.w / 2 + ci * sl.step, y: cy ?? top + cardHeight(sl.w) / 2, angle: 0, w: sl.w }, now);
        if (!inShoe(p, shoe)) paintCard(g, card, p, { dim: hand.surrendered || lost });
      });
    });
  }

  const totalText = (k: BJHandView): string => {
    if (k.surrendered) return 'Gave up';
    if (isNaturalBlackjack(k.cards, k.fromSplit)) return 'Blackjack';
    const t = handTotal(k.cards);
    return t.bust ? 'Bust' : (softText(k.cards) ?? String(t.total));
  };

  /** One line for a seat's whole round: the word if there is one hand, else the sum. */
  function resultTag(g: CanvasRenderingContext2D, seat: BJSeatView, cx: number, cy: number, size: number, max: number) {
    const net = roundNet(seat);
    const word = seat.hands.length === 1 ? RESULT_WORD[seat.hands[0]!.result ?? 'push'] : `${seat.hands.length} hands`;
    const good = net > 0;
    drawTag(g, net ? `${word} ${signed(net)}` : word, cx, cy, size, max, good ? { bg: C.brassHi, fg: C.lacquer } : net < 0 ? { bg: '#3a1613', fg: '#ffd9d2', line: C.redHi } : { bg: C.ivory, fg: C.lacquer });
  }

  function seatLook(v: BJView, s: Seat, now: number, turn: boolean, open: boolean) {
    const seat = v.seats[s]!;
    const chips = Math.max(0, seat.chips - (calm ? 0 : flights.incoming(`seat:${s}`, now)));
    return { name: seat.name, chips: seat.out ? 'Out' : formatChips(chips), color: seatColor(s), turn, won: open && roundNet(seat) > 0, faded: seat.out };
  }

  function drawBanner(g: CanvasRenderingContext2D, v: BJView, me: Seat, l: Layout, now: number, open: boolean, n: number) {
    const cx = l.banner.x + l.banner.w / 2;
    const cy = l.banner.y + l.banner.h / 2;
    const size = 15 * l.u;
    const say = (t: string, o: { bg?: string; fg?: string; line?: string } = { line: C.brass }) => drawTag(g, t, cx, cy, size, l.banner.w, o);
    const quiet = (t: string) => label(g, t, cx, cy, 13.5 * l.u, { color: C.brassHi, max: l.banner.w - 12 });
    const mine = v.seats[me]!;
    if (open) {
      const net = roundNet(mine);
      const dealer = v.dealer.filter((c): c is Card => c !== null);
      const d = handTotal(dealer);
      const why = isNaturalBlackjack(dealer) ? 'Dealer has Blackjack' : d.bust ? 'Dealer busts' : v.seats.every((s) => s.hands.every((k) => k.surrendered || handTotal(k.cards).bust || isNaturalBlackjack(k.cards, k.fromSplit))) ? 'No hand left to beat' : `Dealer has ${d.total}`;
      if (ctx.localSeats.length > 1 || !mine.hands.length) say(why);
      else say(`${why}: ${net > 0 ? `you win ${formatChips(net)}` : net < 0 ? `you lose ${formatChips(-net)}` : 'you get your bet back'}`, net > 0 ? { bg: C.brassHi, fg: C.lacquer } : undefined);
    } else if (settled(v) || now < dealEnd) return;
    else if (v.phase === 'insurance') say('The dealer shows an ace. Insurance pays 2 to 1');
    else if (v.phase === 'bet') {
      if (v.shuffling || v.last.includes('Minimum bet is now')) say(v.last.replace('. Place your bets', ''));
      else if (v.round === 1 || canAct) quiet(`Blackjack pays 3 to 2  ·  Dealer ${v.hitSoft17 ? 'hits' : 'stands on'} soft 17`);
      else quiet('Waiting for the other bets');
    } else if (v.phase === 'dealer') say("Dealer's turn");
    else if (v.phase === 'play') {
      if (v.turnSeat === me && canAct) {
        const hands = mine.hands.length;
        quiet(hands > 1 ? `Hand ${v.turnHand + 1} of ${hands}: tap to hit, swipe to stand` : 'Tap your cards to hit, swipe to stand');
      } else if (n > 1) quiet(`${v.seats[v.turnSeat]!.name} is playing`);
    }
  }

  function drawBetting(g: CanvasRenderingContext2D, v: BJView, mine: BJSeatView, l: Layout, now: number, me: Seat) {
    if (mine.out) return label(g, 'You are out of chips', l.hand.x + l.hand.w / 2, l.hand.y + l.hand.h / 2, 17 * l.u, { font: TITLE, color: C.dim, max: l.hand.w });
    if (v.phase !== 'bet') return;
    const b = betSpots(l.hand, l.u);
    const mayBet = canAct && mine.bet === 0;
    if (!mayBet) {
      const cx = l.hand.x + l.hand.w / 2;
      drawBetCircle(g, cx, b.circle.y, b.circle.r, false);
      const landed = mine.bet - flights.incoming(`bet:${me}`, now);
      if (landed > 0) drawChipPiles(g, landed, cx, b.circle.y + b.circle.r * 0.3, 10 * l.u, CHIPS, 2);
      return;
    }
    const sum = pending();
    drawBetCircle(g, b.circle.x, b.circle.y, b.circle.r, sum >= v.minBet);
    if (sum > 0) {
      drawChipPiles(g, sum, b.circle.x, b.circle.y + b.circle.r * 0.1, b.circle.r * 0.26, CHIPS, 3);
      label(g, formatChips(sum), b.circle.x, b.circle.y + b.circle.r * 0.62, 15 * l.u, { weight: 700, color: C.brassHi, max: b.circle.r * 1.4 });
    } else label(g, 'Bet', b.circle.x, b.circle.y, 17 * l.u, { font: TITLE, color: C.brassHi });
    const room = Math.min(v.maxBet, mine.chips) - sum;
    trayValues(v.minBet).forEach((val, i) => {
      const c = b.chips[i]!;
      drawTrayChip(g, val, formatChips(val), c.x, c.y, c.r, val > room);
    });
  }

  /** My stake beside my name plate, with insurance if I took it. */
  function drawMyBet(g: CanvasRenderingContext2D, mine: BJSeatView, me: Seat, l: Layout, now: number, open: boolean) {
    const u = l.u;
    const r = l.bet;
    const y = r.y + r.h / 2;
    if (!mine.hands.length) return;
    const staked = mine.hands.reduce((a, k) => a + k.bet, 0);
    if (!open) drawChipPiles(g, staked - flights.incoming(`bet:${me}`, now), r.x + 24 * u, y + r.h * 0.1, 9 * u, CHIPS, 2);
    const x = r.x + (open ? 6 : 50) * u;
    const max = r.w - (open ? 8 : 52) * u;
    const net = roundNet(mine);
    const second = mine.insuranceBet > 0 ? `Insurance ${mine.insuranceNet ? signed(mine.insuranceNet) : mine.insuranceBet}` : '';
    label(g, open ? `This round ${signed(net)}` : `Bet ${formatChips(staked)}`, x, y - (second ? 9 * u : 0), 16 * u, { align: 'left', weight: 700, color: open && net > 0 ? C.brassHi : C.ivory, max });
    if (second) label(g, second, x, y + 10 * u, 13 * u, { align: 'left', color: C.dim, max });
  }

  // ------------------------------------------------------------------ table, touch and buttons

  const table = new CardTable(ctx.mount, drawTable, { skin: SKIN, drawStatic: (g, w, ht) => w >= 80 && ht >= 80 && paintSalon(g, w, ht, layoutFor(w, ht)) });
  Promise.all([document.fonts?.load(`400 24px ${TITLE}`), document.fonts?.load(`600 14px ${HUD}`), document.fonts?.load(`700 14px ${HUD}`)]).then(
    () => table.pc.redraw(),
    () => undefined,
  );
  const coach = createCoach(table.pc.box, 'cg.blackjack.coach', COACH);
  table.pc.box.append(h('button', { class: 's21-tips', text: '?', attrs: { type: 'button', 'aria-label': 'Show the tips', title: 'Tips' }, on: { click: coach.show } }));

  const refresh = () => {
    updateBar();
    table.pc.redraw();
  };
  const betting = (): BJSeatView | null => {
    const v = view;
    const seat = v?.seats[seatOfMine()];
    return v && seat && canAct && v.phase === 'bet' && !seat.out && seat.bet === 0 ? seat : null;
  };
  const roomLeft = () => Math.min(view!.maxBet, view!.seats[seatOfMine()]!.chips) - pending();
  const addChip = (value: number) => {
    if (!betting() || value > roomLeft()) return;
    stack.push(value);
    sounds.chip();
    refresh();
  };
  const submitBet = () => {
    const sum = pending();
    if (!betting() || sum < view!.minBet || roomLeft() < 0) return;
    stack = [];
    ctx.act({ t: 'bet', amount: sum });
  };
  const play = (a: PlayActionName) => {
    const v = view;
    if (!v || !canAct || v.phase !== 'play' || v.turnSeat !== seatOfMine() || !v.allowed.includes(a) || performance.now() < dealEnd) return;
    if (a === 'stand' || a === 'surrender') sounds.stand();
    ctx.act({ t: a });
  };

  function updateBar() {
    const v = view;
    // The chips and the Deal button say it already: no big "Your turn!" for every bet of a single player.
    table.wrap.classList.toggle('s21-quiet', v?.phase === 'bet' && ctx.localSeats.length === 1);
    if (!v || !canAct || v.phase === 'over') return table.bar.set([]);
    const now = performance.now();
    const seat = v.seats[seatOfMine()]!;
    if (v.phase === 'bet') {
      if (!betting()) return table.bar.set([]);
      const sum = pending();
      const most = Math.min(v.maxBet, seat.chips);
      const again = Math.min(most, Math.max(seat.lastBet, v.minBet));
      const buttons: BarButton[] = [
        { label: 'Clear', disabled: sum === 0, onClick: () => { stack = []; ctx.sound('click'); refresh(); } },
        { label: `${v.round > 1 && again === seat.lastBet ? 'Same' : 'Lay'} ${formatChips(again)}`, disabled: sum === again, onClick: () => { stack = [again]; sounds.chips(); refresh(); } },
        { label: sum >= v.minBet ? `Deal ${formatChips(sum)}` : `Deal (min ${formatChips(v.minBet)})`, primary: true, disabled: sum < v.minBet, hint: 'Enter', onClick: submitBet },
      ];
      return table.bar.set(buttons);
    }
    if (settled(v)) {
      if (now < resultAt) return table.bar.set([]);
      const left = v.seats.filter((s) => s.chips >= v.minBet).length;
      const last = (v.maxRounds !== 'broke' && v.round >= v.maxRounds) || left === 0 || (v.seats.length > 1 && left === 1);
      return table.bar.set([{ label: last ? 'See results' : 'Next round', primary: true, hint: 'Enter', onClick: () => ctx.act({ t: 'next' }) }]);
    }
    if (now < dealEnd) return table.bar.set([]);
    if (v.phase === 'insurance') {
      const cost = Math.floor(seat.bet / 2);
      return table.bar.set([
        { label: `Insure for ${formatChips(cost)}`, onClick: () => ctx.act({ t: 'insurance', take: true }) },
        { label: 'No insurance', primary: true, onClick: () => ctx.act({ t: 'insurance', take: false }) },
      ]);
    }
    if (v.phase !== 'play' || v.turnSeat !== seatOfMine()) return table.bar.set([]);
    const can = (a: PlayActionName) => v.allowed.includes(a);
    const buttons: BarButton[] = [
      { label: 'Stand', hint: 'S', onClick: () => play('stand') },
      { label: 'Hit', primary: true, disabled: !can('hit'), hint: 'H', onClick: () => play('hit') },
    ];
    if (can('double')) buttons.push({ label: 'Double', hint: 'D', onClick: () => play('double') });
    if (can('split')) buttons.push({ label: 'Split', hint: 'P', onClick: () => play('split') });
    if (can('surrender')) buttons.push({ label: 'Give up half', danger: true, hint: 'R', onClick: () => play('surrender') });
    table.bar.set(buttons);
  }

  let press: { id: number; x: number; y: number } | null = null;
  const inside = (p: Pt, r: { x: number; y: number; w: number; h: number }) => p.x >= r.x && p.x <= r.x + r.w && p.y >= r.y && p.y <= r.y + r.h;
  const onDown = (e: PointerEvent) => {
    const p = table.pc.point(e);
    if (L && inside(p, L.hand)) press = { id: e.pointerId, ...p };
  };
  const onUp = (e: PointerEvent) => {
    const from = press;
    if (!from || e.pointerId !== from.id) return;
    press = null;
    if (e.type !== 'pointerup' || !L || !view) return;
    const p = table.pc.point(e);
    const dx = Math.abs(p.x - from.x);
    const dy = Math.abs(p.y - from.y);
    if (betting()) {
      const b = betSpots(L.hand, L.u);
      if (Math.hypot(p.x - b.circle.x, p.y - b.circle.y) <= b.circle.r + 6) {
        if (stack.pop() !== undefined) sounds.chip();
        return refresh();
      }
      const i = b.chips.findIndex((c) => Math.hypot(p.x - c.x, p.y - c.y) <= c.r * 1.12);
      if (i >= 0) addChip(trayValues(view.minBet)[i]!);
      return;
    }
    // A finger still tapping from the round before must not play a card.
    if (performance.now() - turnAt < 350) return;
    if (dx > 45 && dx > dy * 1.5) play('stand');
    else if (dx < 12 && dy < 12) {
      const seat = view.seats[seatOfMine()]!;
      const slot = placeHands(L.hand, L.handW, seat.hands.map((k) => k.cards.length))[view.turnHand];
      if (slot && Math.abs(p.x - slot.cx) <= slot.width / 2 + 10 && p.y > L.hand.y + L.counterH) play('hit');
    }
  };
  const cv = table.pc.canvas;
  cv.addEventListener('pointerdown', onDown);
  cv.addEventListener('pointerup', onUp);
  cv.addEventListener('pointercancel', onUp);

  const onKey = (e: KeyboardEvent) => {
    const v = view;
    if (!canAct || !v || !coach.el.hidden || document.querySelector('.modal')) return;
    const tag = (e.target as HTMLElement | null)?.tagName;
    if (tag === 'INPUT' || tag === 'TEXTAREA' || e.ctrlKey || e.metaKey || e.altKey) return;
    const k = e.key.toLowerCase();
    const go = (k === 'enter' || k === ' ') && tag !== 'BUTTON';
    if (betting()) {
      if (go) submitBet();
      else if ('1234'.includes(k)) addChip(trayValues(v.minBet)[Number(k) - 1]!);
      else if (k === 'backspace') {
        stack.pop();
        refresh();
      } else return;
    } else if (settled(v)) {
      if (!go) return;
      if (performance.now() >= resultAt) ctx.act({ t: 'next' });
    } else {
      const a = ({ h: 'hit', s: 'stand', d: 'double', p: 'split', r: 'surrender' } as Record<string, PlayActionName>)[k];
      if (!a) return;
      play(a);
    }
    e.preventDefault();
  };
  window.addEventListener('keydown', onKey);

  // ------------------------------------------------------------------ what changed since the last view

  const animateChange = (p: BJView | null, v: BJView, me: Seat) => {
    const now = performance.now();
    const ms = calm ? 0 : 380;
    if (!p) return; // joined in the middle: no replay
    if (p.round !== v.round || v.moves < p.moves) {
      flights.clear();
      counters.clear();
      stack = [];
      if (v.shoeSeq !== p.shoeSeq) sounds.shuffle();
    }
    // bets, doubles, splits and insurance: chips go out
    v.seats.forEach((s, i) => {
      const before = p.round === v.round ? p.seats[i]! : null;
      const staked = (x: BJSeatView) => (x.hands.reduce((a, k) => a + k.bet, 0) || x.bet) + x.insuranceBet;
      const put = staked(s) - (before ? staked(before) : 0);
      if (put > 0) {
        flights.add(put, `seat:${i}`, `bet:${i}`, now, ms);
        sounds.chips();
      }
    });
    const dealt = !p.dealer.length && v.dealer.length > 0;
    if (dealt) {
      const cards = 2 * (v.seats.filter((s) => s.hands.length).length + 1);
      const start = calm ? 0 : 200;
      dealEnd = calm ? now : now + start + (cards - 1) * DEAL_GAP + FLY_MS;
      sounds.deal(cards, calm ? 20 : DEAL_GAP);
      later(dealEnd - now + 10, refresh);
    } else {
      const count = (x: BJView) => x.seats.reduce((a, s) => a + s.hands.reduce((b, k) => b + k.cards.length, 0), 0) + x.dealer.length;
      if (p.round === v.round && count(v) > count(p)) {
        sounds.deal(1, 0);
        sounds.tick(3, 0.25);
        const bust = v.seats.some((s, i) => s.hands.some((k, j) => handTotal(k.cards).bust && k.cards.length > (p.seats[i]!.hands[j]?.cards.length ?? 0))) || (v.dealerRevealed && handTotal(v.dealer.filter((c): c is Card => !!c)).bust);
        if (bust) sounds.bust(0.55);
      }
    }
    if (v.dealerRevealed && !p.dealerRevealed) {
      const wait = Math.max(0, dealEnd - now);
      holeAt = calm ? -1e9 : now + wait;
      if (calm) sounds.deal(1, 0);
      else later(wait, () => sounds.hole(BREATH_MS / 1000));
    }
    if (settled(v) && !settled(p)) {
      resultAt = calm ? now : Math.max(now + 300, dealEnd + 100, holeAt + BREATH_MS + FLIP_MS + 350);
      v.seats.forEach((s, i) => {
        s.hands.forEach((k) => {
          if (k.net < 0) flights.add(k.surrendered ? -k.net : k.bet, `bet:${i}`, 'house', resultAt, calm ? 0 : 480);
          if (k.net > 0) flights.add(k.net, 'house', `seat:${i}`, resultAt + 150, calm ? 0 : 560);
          if (k.net >= 0) flights.add(k.bet, `bet:${i}`, `seat:${i}`, resultAt + 350, calm ? 0 : 420);
        });
        if (s.insuranceNet > 0) flights.add(s.insuranceNet + s.insuranceBet, 'house', `seat:${i}`, resultAt + 150, calm ? 0 : 560);
      });
      const mine = v.seats[me]!;
      later(resultAt - now, () => {
        const net = roundNet(mine);
        if (mine.hands.some((k) => k.result === 'blackjack')) sounds.blackjack();
        else if (net > 0) sounds.win();
        else if (net < 0) sounds.lose();
        else if (mine.hands.length) sounds.push();
        if (net > 0) sounds.chips(0.4);
        refresh();
      });
    }
  };

  return {
    update(v, who, act) {
      // Several people on one device: the round's result stays with whoever played last.
      const stay = who !== null && viewer !== null && settled(v) && ctx.localSeats.length > 1;
      const next = stay ? viewer : (who ?? viewer);
      const moved = next !== viewer;
      const prev = view;
      viewer = next;
      if (moved) stack = [];
      if (v !== prev) animateChange(prev, v, seatOfMine());
      if (act && (!canAct || moved || prev?.phase !== v.phase)) turnAt = Math.max(performance.now(), dealEnd);
      view = v;
      canAct = act;
      updateBar();
      table.pc.redraw();
    },
    destroy() {
      for (const t of timers) clearTimeout(t);
      window.removeEventListener('keydown', onKey);
      table.destroy();
    },
  };
}
