/** Light Hand: the Least Count shop. Layout in layout.ts, artwork in art.ts. */
import { keysFor, Motion } from '../../cards/anim';
import { seatColor } from '../../cards/colors';
import { CardTable, type BarButton } from '../../cards/controls';
import { cardLabel, sortHand, type Card } from '../../cards/deck';
import { hitCard, type Placed, type Pt } from '../../cards/layout';
import { drawCard, drawCustomCard, roundRect, type CardOpts } from '../../cards/render';
import { createCoach } from '../../ui/coach';
import { h } from '../../ui/dom';
import type { GameUI, Seat, UICtx } from '../types';
import { C, cardHeight, drawBell, drawDial, drawSeat, drawShare, drawTag, HUD, label, measure, paintFace, paintMini, paintShop, SKIN, TITLE } from './art';
import { canShow, cardValue, handValue, rankKey, type LCAction, type LCSettings, type LCView } from './engine';
import { computeLayout, stepFor, weighLayout, type Layout, type Rect } from './layout';
import { sounds } from './sounds';

const DEAL_GAP = 38;
const FLY_MS = 280;
const NEEDLE_MS = 850;
/** Weigh-in after a Show: a pause, then one player after the other, heaviest first. */
const WEIGH_LEAD = 650;
const WEIGH_STEP = 520;
const COUNT_MS = 380;
const COACH = [
  { title: 'Get lighter', text: 'Every card weighs its number, and tagged cards weigh what the tag says. The dial shows your total.' },
  { title: 'Throw, then take one', text: 'Throw one card, or all cards of the same rank together. Then take one card from the deck, or one the player before you threw.' },
  { title: 'Call Show', text: 'When the needle is in the green, you may call Show. If you are the lightest, everyone else adds their weight as points. If anyone is as light as you, you pay a penalty.' },
];

const inside = (p: Pt, r: Rect, pad = 0) => p.x >= r.x - pad && p.x <= r.x + r.w + pad && p.y >= r.y - pad && p.y <= r.y + r.h + pad;

export function createUI(ctx: UICtx<LCAction, LCSettings>): GameUI<LCView> {
  let view: LCView | null = null;
  let viewer: Seat | null = null;
  let canAct = false;
  /** Indexes into `hand` (sorted), all of one rank. */
  let chosen: number[] = [];
  let hand: Card[] = [];
  let handAt: Placed[] = [];
  let epoch = 0;
  let dealStart = 0;
  let weighStart = 0;
  /** Card just taken, outlined for a moment. */
  let fresh: { key: string; until: number } | null = null;
  const moves = new Map<Seat, string[]>();
  const calm = !!window.matchMedia?.('(prefers-reduced-motion: reduce)').matches;
  const motion = new Motion(calm ? 0 : FLY_MS);
  const needle = { from: 0, to: 0, start: -1e9 };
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
  const ended = (v: LCView | null) => !!v && v.phase !== 'play' && !!v.roundResult;
  const weight = (c: Card, v: LCView) => cardValue(c, v.settings, v.cutJoker);

  // ------------------------------------------------------------------ drawing

  const face = (g: CanvasRenderingContext2D, v: LCView, c: Card, p: Placed, o: CardOpts = {}) => {
    const kg = weight(c, v);
    drawCustomCard(g, `${c}:${kg}`, (k, w, ht) => paintFace(k, c, kg, w, ht), p.x, p.y, p.w, { angle: p.angle, ...o });
  };

  const needleAt = (now: number): number => {
    const t = (now - needle.start) / NEEDLE_MS;
    if (t >= 1 || calm) return needle.to;
    if (t <= 0) return needle.from;
    return needle.to + (needle.from - needle.to) * Math.exp(-5.5 * t) * Math.cos(11 * t) * (1 - t * t);
  };

  const drawTable = (g: CanvasRenderingContext2D, w: number, ht: number, now: number) => {
    const v = view;
    if (!v || w < 80 || ht < 80) return;
    const l = layoutFor(w, ht);
    const goal = v.settings.elim === 'off' ? `Round ${v.round} of ${v.settings.rounds}` : `Round ${v.round}  ·  Out at ${v.settings.elim} points`;
    label(g, goal, w / 2, l.info.h / 2, 13.5, { color: C.mintHi, max: l.info.w });
    if (ended(v)) drawWeighIn(g, v, w, ht, now);
    else drawPlay(g, v, l, now);
    motion.endFrame();
    const left = Math.max(motion.remaining(now), calm ? 0 : needle.start + NEEDLE_MS - now, ended(v) ? weighEnd(v) - now : 0, fresh ? fresh.until - now : 0);
    if (left > 0) table.pc.animate(left + 20);
  };

  function drawPlay(g: CanvasRenderingContext2D, v: LCView, l: Layout, now: number) {
    const u = l.u;
    const me = seatOfMine();
    const myTurn = canAct && v.turn === me && !v.eliminated[me];
    const taking = myTurn && v.subPhase === 'pick';
    const [jokerAt, deckAt, prevAt, thrownAt] = l.slots as [Pt, Pt, Pt, Pt];
    const pw = l.pileW;
    const ph = cardHeight(pw);
    const deckSpot: Placed = { ...deckAt, angle: 0, w: pw };
    const waiting = (p: Placed) => p.x === deckSpot.x && p.y === deckSpot.y;
    const alive = v.names.map((_, i) => i).filter((i) => !v.eliminated[i]);
    const dealDelay = (seat: Seat, i: number) => Math.max(0, dealStart + (i * alive.length + alive.indexOf(seat)) * DEAL_GAP - now);
    const tagSize = Math.max(10.5, 11.5 * u);

    // ---- counter
    const place = (at: Pt, lit: boolean) => {
      roundRect(g, at.x - pw / 2 - 3, at.y - ph / 2 - 3, pw + 6, ph + 6, 6 * u);
      g.fillStyle = lit ? C.orange : 'rgba(28,47,54,.14)';
      g.fill();
    };
    place(jokerAt, false);
    if (v.cutJoker) {
      face(g, v, v.cutJoker, { ...jokerAt, angle: 0, w: pw });
      const r = v.cutJoker[0] === 'T' ? '10' : v.cutJoker[0]!;
      label(g, l.compact ? `${r}s weigh 0` : `All ${r}s weigh 0`, jokerAt.x, l.labelY, tagSize, { max: l.slotW - 3, weight: 800 });
    } else label(g, 'No cut joker', jokerAt.x, l.labelY, tagSize, { max: l.slotW - 3 });

    place(deckAt, taking);
    const layers = Math.min(3, Math.ceil(v.deck / 12));
    for (let i = layers - 1; i >= 0; i--) drawCard(g, null, deckAt.x + i * 1.6, deckAt.y - i * 1.6, pw, {});
    if (v.deck === 0) label(g, v.discardCount > 0 ? 'Shuffle' : 'Empty', deckAt.x, deckAt.y, tagSize, { max: pw });
    if (taking) drawTag(g, 'Take', deckAt.x, l.labelY, tagSize, l.slotW - 2, { bg: C.orange, fg: C.white });
    else label(g, `Deck ${v.deck}`, deckAt.x, l.labelY, tagSize, { max: l.slotW - 3 });

    const from = v.last?.type === 'turn' ? v.names[v.last.seat]! : '';
    place(prevAt, taking && v.prevDiscard.length > 0);
    const spread = (at: Pt, n: number): Placed[] => {
      const st = stepFor(n, pw, l.slotW - 2, 0.42);
      return Array.from({ length: n }, (_, i) => ({ x: at.x + (i - (n - 1) / 2) * st, y: at.y, angle: 0, w: pw }));
    };
    const prevKeys = keysFor(v.prevDiscard, `${epoch}p:`);
    spread(prevAt, v.prevDiscard.length).forEach((p, i) => {
      motion.handoff(prevKeys[i]!.replace('p:', 't:'), prevKeys[i]!, now);
      face(g, v, v.prevDiscard[i]!, motion.at(prevKeys[i]!, p, now));
    });
    if (!v.prevDiscard.length) label(g, '–', prevAt.x, prevAt.y, 18 * u, { color: C.dim });
    else if (taking) drawTag(g, 'Or take', prevAt.x, l.labelY, tagSize, l.slotW - 2, { bg: C.orange, fg: C.white });
    if (v.prevDiscard.length && !taking) label(g, `From ${from}`, prevAt.x, l.labelY, tagSize, { max: l.slotW - 3 });

    const ready = myTurn && v.subPhase === 'discard' && chosen.length > 0;
    place(thrownAt, ready);
    const thrownKeys = keysFor(v.currentDiscard, `${epoch}t:`);
    const box = l.opp.find((o) => o.seat === v.turn);
    spread(thrownAt, v.currentDiscard.length).forEach((p, i) => {
      if (v.turn === me) motion.handoff(thrownKeys[i]!.replace('t:', 'm:'), thrownKeys[i]!, now);
      if (box) motion.from(thrownKeys[i]!, { x: box.cards.x + box.cards.w / 2, y: box.cards.y + box.cards.h / 2, angle: 0, w: box.cardW });
      face(g, v, v.currentDiscard[i]!, motion.at(thrownKeys[i]!, p, now));
    });
    if (ready) drawTag(g, 'Throw', thrownAt.x, l.labelY, tagSize, l.slotW - 2, { bg: C.orange, fg: C.white });
    else label(g, v.currentDiscard.length ? 'Thrown now' : 'Throw here', thrownAt.x, l.labelY, tagSize, { max: l.slotW - 3, color: v.currentDiscard.length ? C.ink : C.dim });

    // ---- the others
    for (const o of l.opp) {
      const s = o.seat;
      const out = v.eliminated[s]!;
      const raw = v.hands[s]!;
      const count = typeof raw === 'number' ? raw : raw.length;
      const known = v.knownInHand[s]!.slice(0, count);
      const hidden = count - known.length;
      const st = stepFor(count, o.cardW, o.cards.w - 2, 0.8);
      const x0 = o.cards.x + o.cards.w / 2 - ((count - 1) * st) / 2;
      const kk = keysFor(known, `${epoch}k${s}:`);
      for (let i = 0; i < count; i++) {
        const seen = i >= hidden ? known[i - hidden]! : null;
        const key = seen ? kk[i - hidden]! : `${epoch}o${s}:${i}`;
        if (seen) motion.handoff(key.replace(`k${s}:`, 'p:'), key, now);
        motion.from(key, deckSpot, v.moves === 0 || now < dealStart + 1500 ? dealDelay(s, i) : 0);
        const p = motion.at(key, { x: x0 + i * st, y: o.cards.y + o.cards.h / 2, angle: 0, w: o.cardW }, now);
        if (waiting(p)) continue;
        if (seen) drawCustomCard(g, `mini${seen}:${weight(seen, v) === 0 ? 0 : 1}`, (k, w, ht) => paintMini(k, seen, weight(seen, v) === 0, w, ht), p.x, p.y, p.w, {});
        else drawCard(g, null, p.x, p.y, p.w, {});
      }
      drawSeat(g, o.plate, { name: v.names[s]!, line: out ? `Out, ${v.scores[s]}` : `${v.scores[s]} pts`, share: v.settings.elim === 'off' ? null : v.scores[s]! / v.settings.elim, color: seatColor(s), turn: v.turn === s, out });
      const said = moves.get(s) ?? [];
      const size = Math.max(10.5, 11 * u);
      const text = said.find((t) => measure(g, t, size) + size * 1.2 <= o.tag.w) ?? said[said.length - 1];
      if (text && !out) drawTag(g, text, o.tag.x + o.tag.w / 2, o.tag.y + o.tag.h / 2, size, o.tag.w);
    }

    // ---- what to do now
    drawHint(g, hint(v, me, myTurn), l, myTurn);

    // ---- my scale
    const out = v.eliminated[me]!;
    const total = v.myTotal;
    const limit = v.settings.showLimit;
    const light = total !== null && total <= limit;
    drawSeat(g, l.me, { name: v.names[me]!, line: v.settings.elim === 'off' || out ? `${v.scores[me]} points` : `${v.scores[me]} of ${v.settings.elim} points`, share: v.settings.elim === 'off' ? null : v.scores[me]! / v.settings.elim, color: seatColor(me), turn: v.turn === me, out });
    drawDial(g, l.dial.x, l.dial.y, l.dial.r, out ? 0 : needleAt(now), limit, out ? 'Out' : String(total ?? ''), light);
    if (!out && total !== null) {
      const early = (v.turnsPlayed[me] ?? 0) < 1;
      const [big, small] = light ? (early ? ['Light enough', 'Show from your 2nd turn'] : ['You may Show', `at ${limit} or less`]) : [`${total - limit} too heavy`, `Show at ${limit} or less`];
      const n = l.note;
      roundRect(g, n.x, n.y, n.w, n.h, 7);
      g.fillStyle = light && !early ? C.pine : 'rgba(255,253,246,.82)';
      g.fill();
      g.lineWidth = 1.6;
      g.strokeStyle = C.slate;
      g.stroke();
      const fg = light && !early ? C.white : C.ink;
      label(g, big!, n.x + n.w / 2, n.y + n.h * 0.33, 14.5 * u, { font: TITLE, color: fg, max: n.w - 10 * u });
      label(g, small!, n.x + n.w / 2, n.y + n.h * 0.7, 11.5 * u, { color: fg, max: n.w - 8 * u });
    }

    // ---- my cards in the pan
    const n = hand.length;
    const cw = l.handW;
    const step = stepFor(n, cw, l.hand.w - 8, 1.06);
    const keys = keysFor(hand, `${epoch}m:`);
    handAt = hand.map((c, i) => {
      const up = myTurn && chosen.includes(i);
      const goal: Placed = { x: l.hand.x + l.hand.w / 2 + (i - (n - 1) / 2) * step, y: l.hand.y + l.lift + cardHeight(cw) / 2 - (up ? l.lift : 0), angle: 0, w: cw };
      motion.handoff(keys[i]!.replace('m:', 'p:'), keys[i]!, now);
      motion.from(keys[i]!, deckSpot, now < dealStart + 1500 ? dealDelay(me, i) : 0);
      const p = motion.at(keys[i]!, goal, now, up || motion.last(keys[i]!, now)?.x === goal.x ? 120 : undefined);
      if (!waiting(p)) face(g, v, c, p, { highlight: up ? C.orange : fresh?.key === keys[i] && now < fresh.until ? C.pine : null, alpha: out ? 0.5 : undefined });
      return goal;
    });
  }

  function hint(v: LCView, me: Seat, myTurn: boolean): string {
    if (v.eliminated[me] && ctx.localSeats.includes(me)) return `You are out. ${v.names[v.turn]} is playing.`;
    if (!myTurn) return v.subPhase === 'pick' ? `${v.names[v.turn]} is taking a card` : `${v.names[v.turn]} is choosing what to throw`;
    if (v.subPhase === 'pick') return v.prevDiscard.length ? `Now take one: from the deck or from ${v.last?.type === 'turn' ? v.names[v.last.seat] : 'the counter'}` : 'Now take a card from the deck';
    if (chosen.length) return hand.filter((c) => rankKey(c) === rankKey(hand[chosen[0]!]!)).length > 1 ? 'Press Throw. Tap a raised card to keep it.' : 'Press Throw, or tap another card';
    return canShow(v, me) ? 'Call Show, or tap a card to throw' : 'Your turn: tap a card to throw';
  }

  function drawHint(g: CanvasRenderingContext2D, text: string, l: Layout, loud: boolean) {
    const r = l.hint;
    const size = Math.max(12.5, 14 * l.u);
    const lines = [text];
    if (l.compact && measure(g, text, size) > r.w) {
      const words = text.split(' ');
      let a = '';
      while (words.length && measure(g, `${a} ${words[0]}`, size) <= r.w) a = `${a} ${words.shift()}`.trim();
      lines.splice(0, 1, a, words.join(' '));
    }
    const rows = lines.filter(Boolean);
    rows.forEach((t, i) => label(g, t, r.x + r.w / 2, r.y + r.h / 2 + (i - (rows.length - 1) / 2) * size * 1.2, size, { weight: loud ? 800 : 700, color: loud ? '#a12a14' : C.dim, max: r.w }));
  }

  // ------------------------------------------------------------------ weigh-in

  /** Heaviest first; the caller after others with the same weight, so a tie is seen coming. */
  const weighOrder = (v: LCView): Seat[] => {
    const rr = v.roundResult!;
    return v.hands.flatMap((c, i) => (Array.isArray(c) && c.length > 0 ? [i] : [])).sort((a, b) => rr.handTotals[b]! - rr.handTotals[a]! || (a === rr.caller ? 1 : b === rr.caller ? -1 : a - b));
  };
  const verdictAt = (v: LCView) => weighStart + (calm ? 0 : WEIGH_LEAD + weighOrder(v).length * WEIGH_STEP + 150);
  const weighEnd = (v: LCView) => verdictAt(v) + (calm ? 0 : 500);

  function drawWeighIn(g: CanvasRenderingContext2D, v: LCView, w: number, ht: number, now: number) {
    const rr = v.roundResult!;
    const order = weighOrder(v);
    const B = weighLayout(w, ht, order.length);
    const decided = now >= verdictAt(v);
    const caller = v.names[rr.caller]!;
    const own = rr.handTotals[rr.caller]!;
    let title = `${caller} calls Show!`;
    let sub = 'Weighing every hand, heaviest first';
    if (decided && rr.wrongShow) {
      const best = order.filter((s) => s !== rr.caller).sort((a, b) => rr.handTotals[a]! - rr.handTotals[b]!)[0]!;
      const low = rr.handTotals[best]!;
      title = `Wrong show by ${caller}`;
      sub = low === own ? `${v.names[best]} also has ${low}, and a tie counts against the caller` : `${v.names[best]} is lighter with ${low}`;
    } else if (decided) {
      title = `${caller} wins round ${v.round}`;
      sub = `${own} is the lightest hand. The others add their weight as points.`;
    }
    const size = Math.min(30, B.head.h * 0.5);
    label(g, title, w / 2, B.head.y + B.head.h * 0.33, size, { font: TITLE, color: decided ? (rr.wrongShow ? C.red : C.pine) : C.ink, max: B.head.w });
    label(g, sub, w / 2, B.head.y + B.head.h * 0.8, Math.min(15.5, B.head.h * 0.27), { max: B.head.w });

    order.forEach((s, i) => {
      const b = B.rows[i]!;
      const u = B.u;
      const t0 = weighStart + (calm ? 0 : WEIGH_LEAD + i * WEIGH_STEP);
      const open = now >= t0;
      const won = decided && !rr.wrongShow && s === rr.caller;
      const bad = decided && rr.wrongShow && s === rr.caller;
      if (won || bad) {
        roundRect(g, b.row.x - 2, b.row.y - 2, b.row.w + 4, b.row.h + 4, 11);
        g.fillStyle = won ? C.pine : C.red;
        g.fill();
      }
      roundRect(g, b.row.x, b.row.y, b.row.w, b.row.h, 9);
      g.fillStyle = won ? '#dff3e6' : bad ? '#fbe0d8' : 'rgba(255,253,246,.9)';
      g.fill();
      g.lineWidth = 1.5;
      g.strokeStyle = C.slate;
      g.stroke();
      if (!open) return;
      const cy = b.row.y + b.row.h / 2;
      const nx = b.name.x + 8 * u;
      const max = b.name.w - 12 * u;
      const isCaller = s === rr.caller;
      g.beginPath();
      g.arc(nx + 4 * u, cy - 9 * u, 4.5 * u, 0, Math.PI * 2);
      g.fillStyle = seatColor(s);
      g.fill();
      g.lineWidth = 1;
      g.stroke();
      label(g, v.names[s]!, nx + 12 * u, cy - 9 * u, 13.5 * u, { align: 'left', weight: 800, max: max - 12 * u });
      if (isCaller) drawBell(g, nx + 6 * u, cy + 8 * u, 11 * u);
      label(g, `${isCaller ? 'Show' : ''}`, nx + 15 * u, cy + 9 * u, 11.5 * u, { align: 'left', color: C.dim, max: max - 15 * u });

      const cards = sortHand(v.hands[s] as Card[], { aceHigh: false, bySuit: false });
      const st = stepFor(cards.length, b.cardW, b.cards.w, 0.72);
      cards.forEach((c, k) => {
        const p: Placed = { x: b.cards.x + b.cardW / 2 + k * st, y: cy, angle: 0, w: b.cardW };
        motion.from(`w${epoch}:${s}:${k}`, { ...p, y: p.y - 26 * u });
        face(g, v, c, motion.at(`w${epoch}:${s}:${k}`, p, now, 200));
      });

      const t = calm ? 1 : Math.min(1, (now - t0) / COUNT_MS);
      const tx = b.total.x + b.total.w / 2;
      label(g, String(Math.round(rr.handTotals[s]! * t)), tx, cy - 9 * u, 25 * u, { font: TITLE, color: won || (decided && rr.wrongShow && s !== rr.caller && rr.handTotals[s]! <= own) ? C.pine : bad ? C.red : C.ink });
      if (!decided) return;
      const pts = rr.roundPoints[s]!;
      const out = v.eliminated[s]!;
      const line = [`${pts ? `+${pts}` : 'No'} points${out ? ', out!' : ''}`, `+${pts}${out ? ', out!' : ''}`];
      const text = line.find((x) => measure(g, x, 12 * u) <= b.total.w - 8) ?? line[1]!;
      label(g, text, tx, cy + 9.5 * u, 12 * u, { weight: 800, color: pts ? '#a12a14' : C.pine, max: b.total.w - 8 });
      if (v.settings.elim !== 'off') drawShare(g, b.total.x + 6, b.row.y + b.row.h - 7 * u, b.total.w - 14, 3.2 * u, v.scores[s]! / v.settings.elim, (v.scores[s]! - pts) / v.settings.elim);
    });
  }

  // ------------------------------------------------------------------ table, touch and buttons

  const table = new CardTable(ctx.mount, drawTable, { skin: SKIN, drawStatic: (g, w, ht) => w >= 80 && ht >= 80 && paintShop(g, w, ht, layoutFor(w, ht), ended(view)) });
  Promise.all([document.fonts?.load(`400 24px ${TITLE}`), ...[700, 800].map((k) => document.fonts?.load(`${k} 14px ${HUD}`))]).then(
    () => table.pc.redraw(),
    () => undefined,
  );
  const coach = createCoach(table.pc.box, 'cg.least-count.coach', COACH);
  table.pc.box.append(h('button', { class: 'lh-tips', text: '?', attrs: { type: 'button', 'aria-label': 'Show the tips', title: 'Tips' }, on: { click: coach.show } }));

  const refresh = () => {
    updateBar();
    table.pc.redraw();
  };
  const mayPlay = (step: 'discard' | 'pick'): boolean => {
    const v = view;
    return !!v && canAct && v.phase === 'play' && v.turn === seatOfMine() && !v.eliminated[v.turn] && v.subPhase === step;
  };
  const throwChosen = () => {
    if (mayPlay('discard') && chosen.length) ctx.act({ t: 'discard', cards: chosen.map((i) => hand[i]!) });
  };
  const takeDeck = () => {
    if (mayPlay('pick') && (view!.deck > 0 || view!.discardCount > 0)) ctx.act({ t: 'pickDeck' });
  };
  const takeThrown = (i = 0) => {
    const c = mayPlay('pick') ? view!.prevDiscard[i] : undefined;
    if (c) ctx.act({ t: 'pickDiscard', card: c });
  };
  const show = () => {
    if (mayPlay('discard') && canShow(view!, seatOfMine())) ctx.act({ t: 'show' });
  };
  /** The first tap raises every card of the rank, the next taps fine-tune. */
  const tapCard = (i: number) => {
    if (!mayPlay('discard')) return;
    const rank = rankKey(hand[i]!);
    if (chosen.length && rankKey(hand[chosen[0]!]!) === rank) chosen = chosen.includes(i) ? chosen.filter((k) => k !== i) : [...chosen, i];
    else chosen = hand.flatMap((c, k) => (rankKey(c) === rank ? [k] : []));
    sounds.pick();
    refresh();
  };

  function updateBar() {
    const v = view;
    if (!v || !canAct || v.phase === 'over') return table.bar.set([]);
    if (v.phase === 'roundOver') {
      if (performance.now() < verdictAt(v)) return table.bar.set([]);
      const buttons: BarButton[] = [{ label: 'Next round', primary: true, hint: 'Enter', onClick: () => ctx.act({ t: 'next' }) }];
      if (v.canSkip) buttons.unshift({ label: 'Skip to the result', onClick: () => ctx.act({ t: 'skip' }) });
      return table.bar.set(buttons);
    }
    const me = seatOfMine();
    if (v.canSkip) return table.bar.set(v.eliminated[me] ? [{ label: 'Skip to the result', primary: true, onClick: () => ctx.act({ t: 'skip' }) }] : []);
    if (mayPlay('discard')) {
      const cards = chosen.map((i) => hand[i]!);
      const off = handValue(cards, v.settings, v.cutJoker);
      const name = cards.length > 2 ? `${cards.length} × ${cardLabel(cards[0]!).replace(/[♠♥♦♣]/u, '')}` : cards.map(cardLabel).join(' ');
      const legal = canShow(v, me);
      const early = (v.turnsPlayed[me] ?? 0) < 1;
      return table.bar.set([
        { label: cards.length ? `Throw ${name} (−${off})` : 'Throw', primary: cards.length > 0, disabled: !cards.length, hint: 'Enter', onClick: throwChosen },
        { label: legal ? `Show with ${v.myTotal}` : early ? 'Show from turn 2' : 'Too heavy to Show', primary: legal && !cards.length, disabled: !legal, hint: legal ? 'S' : undefined, onClick: show },
      ]);
    }
    if (mayPlay('pick')) {
      const buttons: BarButton[] = [{ label: v.deck > 0 ? 'Take from the deck' : 'Shuffle and take', primary: true, disabled: !v.deck && !v.discardCount, hint: 'D', onClick: takeDeck }];
      if (v.prevDiscard.length) buttons.push({ label: `Take ${cardLabel(v.prevDiscard[0]!)}`, hint: 'T', onClick: () => takeThrown() });
      return table.bar.set(buttons);
    }
    table.bar.set([]);
  }

  const onDown = (e: PointerEvent) => {
    const v = view;
    if (!v || !L || v.phase !== 'play') return;
    const p = table.pc.point(e);
    const slot = (i: number): Rect => ({ x: L!.slots[i]!.x - L!.slotW / 2, y: L!.counter.y, w: L!.slotW, h: L!.counter.h });
    if (mayPlay('pick')) {
      if (inside(p, slot(1))) return takeDeck();
      if (inside(p, slot(2)) && v.prevDiscard.length) {
        const n = v.prevDiscard.length;
        const st = stepFor(n, L.pileW, L.slotW - 2, 0.42);
        const left = L.slots[2]!.x - ((n - 1) * st) / 2 - L.pileW / 2;
        takeThrown(st ? Math.max(0, Math.min(n - 1, Math.floor((p.x - left) / st))) : 0);
      }
      return;
    }
    if (!mayPlay('discard')) return;
    if (chosen.length && inside(p, slot(3))) return throwChosen();
    const i = hitCard(handAt, p, 5);
    if (i >= 0) tapCard(i);
  };
  table.pc.canvas.addEventListener('pointerdown', onDown);

  const onKey = (e: KeyboardEvent) => {
    const v = view;
    if (!canAct || !v || !coach.el.hidden || document.querySelector('.modal')) return;
    const tag = (e.target as HTMLElement | null)?.tagName;
    if (tag === 'INPUT' || tag === 'TEXTAREA' || tag === 'SELECT' || e.ctrlKey || e.metaKey || e.altKey) return;
    const k = e.key.toLowerCase();
    if (k === 'enter' && tag !== 'BUTTON') {
      if (v.phase === 'roundOver') {
        if (performance.now() >= verdictAt(v)) ctx.act({ t: 'next' });
      } else if (mayPlay('pick')) takeDeck();
      else throwChosen();
    } else if (k === 's') show();
    else if (k === 'd') takeDeck();
    else if (k === 't') takeThrown();
    else if (/^[1-9]$/.test(k) && hand[Number(k) - 1]) tapCard(Number(k) - 1);
    else return;
    e.preventDefault();
  };
  window.addEventListener('keydown', onKey);

  // ------------------------------------------------------------------ what changed since the last view

  const animateChange = (p: LCView | null, v: LCView) => {
    const now = performance.now();
    const newDeal = v.phase === 'play' && v.last === null && v.subPhase === 'discard' && v.turnsPlayed.every((t) => t === 0);
    if (newDeal && (!p || p.moves !== v.moves || p.round !== v.round)) {
      epoch++;
      moves.clear();
      fresh = null;
      const alive = v.eliminated.filter((x) => !x).length;
      dealStart = calm ? now - 9999 : now + 60;
      needle.from = needle.to = 0;
      sounds.deal(alive * v.settings.deal, DEAL_GAP);
      return;
    }
    if (!p || p.moves === v.moves) return;
    if (v.phase === 'play' && v.subPhase === 'pick' && v.currentDiscard.length) {
      const c = v.currentDiscard;
      sounds.throw(c.length, weight(c[0]!, v));
      const names = c.length > 2 ? `${c.length} × ${cardLabel(c[0]!).replace(/[♠♥♦♣]/u, '')}` : c.map(cardLabel).join(' ');
      moves.set(v.turn, [`Threw ${names}`, names]);
    }
    if (v.last?.type === 'turn' && v.phase === 'play' && v.subPhase === 'discard') {
      const c = v.last.discarded;
      const names = c.length > 2 ? `${c.length} × ${cardLabel(c[0]!).replace(/[♠♥♦♣]/u, '')}` : c.map(cardLabel).join(' ');
      const took = v.last.pickedCard ? cardLabel(v.last.pickedCard) : 'deck card';
      moves.set(v.last.seat, [`Threw ${names}, took ${took}`, `${names}, took ${took}`, `Threw ${names}`, names]);
      sounds.take();
    }
    if (ended(v) && !ended(p)) {
      weighStart = calm ? now - 9999 : now;
      sounds.show();
      const order = weighOrder(v);
      if (!calm) order.forEach((s, i) => later(WEIGH_LEAD + i * WEIGH_STEP, () => sounds.weigh(v.roundResult!.handTotals[s]!)));
      later(Math.max(0, verdictAt(v) - now), () => {
        if (v.roundResult!.wrongShow) sounds.wrong();
        else sounds.won();
        if (v.eliminated.some((x, i) => x && !p.eliminated[i])) sounds.out();
        refresh();
      });
    }
  };

  return {
    update(v, who, act) {
      // Several people on one device: the weigh-in stays with whoever played last.
      const stay = who !== null && viewer !== null && ended(v) && ctx.localSeats.length > 1;
      const next = stay ? viewer : (who ?? viewer);
      const moved = next !== viewer;
      const prev = view;
      const before = hand;
      const oldTotal = prev?.myTotal ?? null;
      viewer = next;
      if (v !== prev) animateChange(prev, v);
      const now = performance.now();
      if (moved || !prev || prev.moves !== v.moves || !act) chosen = [];
      view = v;
      canAct = act;
      const mine = v.hands[seatOfMine()];
      hand = Array.isArray(mine) ? sortHand(mine, { aceHigh: false, bySuit: false }) : [];
      if (chosen.some((i) => i >= hand.length)) chosen = [];
      if (moved) fresh = null;
      else if (prev && prev.moves !== v.moves && v.phase === 'play' && hand.length === before.length + 1) {
        const old = new Set(keysFor(before, `${epoch}m:`));
        const key = keysFor(hand, `${epoch}m:`).find((k) => !old.has(k));
        if (key) fresh = { key, until: now + 1700 };
      }
      if (v.myTotal !== null && (v.myTotal !== needle.to || moved)) {
        const dealing = now < dealStart + 10;
        Object.assign(needle, { from: moved ? v.myTotal : needleAt(now), to: v.myTotal, start: moved ? -1e9 : now + (dealing ? 500 : 180) });
        if (!moved && oldTotal !== null && v.phase === 'play') sounds.needle(Math.abs(v.myTotal - oldTotal), 0.2);
      }
      if (ended(v) !== ended(prev) || moved) table.pc.invalidateStatic();
      refresh();
    },
    destroy() {
      for (const t of timers) clearTimeout(t);
      window.removeEventListener('keydown', onKey);
      table.pc.canvas.removeEventListener('pointerdown', onDown);
      table.destroy();
    },
  };
}
