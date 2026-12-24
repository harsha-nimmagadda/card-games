/** Diya Night: the Teen Patti table. Layout in layout.ts, artwork in art.ts, moving coins in kits/chips.ts. */
import { Motion } from '../../cards/anim';
import { seatColor } from '../../cards/colors';
import { CardTable, type BarButton } from '../../cards/controls';
import type { Card } from '../../cards/deck';
import type { Placed } from '../../cards/layout';
import { drawCard, drawCustomCard, formatChips, roundRect, type CardOpts } from '../../cards/render';
import { ChipFlights, drawChipPiles, reducedMotion, type Pt } from '../../kits/chips';
import { createCoach } from '../../ui/coach';
import { h } from '../../ui/dom';
import type { GameUI, Seat, UICtx } from '../types';
import { C, cardHeight, COINS, coreRadius, drawSeat, drawTag, heading, HUD, label, paintCourtyard, paintFace, Rangoli, RINGS, SKIN, TITLE } from './art';
import { activeSeats, betOptions, POT_SHOW_MS, type TPAction, type TPSettings, type TPView } from './engine';
import { CARD_STEP, computeLayout, type Layout } from './layout';
import { evaluateHand } from './ranking';
import { sounds } from './sounds';

const FLIP_MS = 260;
const BLOOM_MS = 700;
const PEEL_MS = 1150;
const PETAL_MS = 1100;
const COACH = [
  { title: 'Blind or seen', text: 'Your three cards start face down. Play blind and every bet costs half. Tap the cards to look, or drag up from them to peel them open slowly.' },
  { title: 'The stake', text: 'Chaal keeps you in. Raising doubles the stake for everyone, and the rangoli grows a new ring each time. Pack to give up the hand.' },
  { title: 'Show and sideshow', text: 'With two players left you can pay for a Show, but not if you have looked and the other player is still blind. With more players, a sideshow compares your hand in private with the player before you: the lower one packs.' },
];

export function createUI(ctx: UICtx<TPAction, TPSettings>): GameUI<TPView> {
  let view: TPView | null = null;
  let viewer: Seat | null = null;
  let canAct = false;
  let resultAt = 0;
  let bloomAt = -1e9;
  let petalsAt = -1e9;
  let petalSeat: Seat = 0;
  const calm = reducedMotion();
  const motion = new Motion(calm ? 0 : 320);
  const flights = new ChipFlights();
  const flips = new Map<string, number>();
  const rangoli = new Rangoli();
  const timers = new Set<ReturnType<typeof setTimeout>>();

  /** Peeling my cards open: 0..3 cards. While a finger is down it follows the finger, otherwise it finishes by itself. */
  let peel = 3;
  let peelFrom = 0;
  let peelStart = 0;
  let drag: { id: number; x: number; y: number; asked: boolean } | null = null;
  let peelSounds = 3;

  let L: Layout | null = null;
  let Lkey = '';
  const seatOfMine = () => viewer ?? ctx.localSeats[0] ?? 0;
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

  const ringsOf = (v: TPView) => Math.min(RINGS, 1 + Math.round(Math.log2(Math.max(1, v.stake / v.settings.boot))));
  const middle = (l: Layout): Pt => ({ x: l.core.x + l.core.w / 2, y: l.core.y + l.core.h / 2 });
  const spot = (l: Layout, place: string): Pt | null => {
    if (place === 'pot') return { x: middle(l).x, y: l.core.y + l.core.h * 0.32 };
    const s = Number(place.split(':')[1]);
    const box = l.opp.find((o) => o.seat === s)?.plate ?? l.me;
    return { x: box.x + box.w / 2, y: box.y + box.h / 2 };
  };
  const nameOf = (v: TPView, s: Seat): string => (s === seatOfMine() && ctx.localSeats.length === 1 ? 'You' : (v.names[s] ?? `Player ${s + 1}`));

  // ------------------------------------------------------------------ drawing

  const paintCard = (g: CanvasRenderingContext2D, card: Card | null, p: Placed, o: CardOpts = {}) => {
    if (card) drawCustomCard(g, card, (k, w, ht) => paintFace(k, card, w, ht), p.x, p.y, p.w, { angle: p.angle, ...o });
    else drawCard(g, null, p.x, p.y, p.w, { angle: p.angle, ...o });
  };

  const face = (g: CanvasRenderingContext2D, key: string, card: Card | null, p: Placed, now: number, o: CardOpts = {}) => {
    const t0 = flips.get(key);
    const t = card && t0 !== undefined && !calm ? (now - t0) / FLIP_MS : 1;
    if (t >= 1 || !card) return paintCard(g, card, p, o);
    const turn = Math.max(0, t);
    g.save();
    g.translate(p.x, p.y);
    g.scale(Math.max(0.04, Math.abs(Math.cos(turn * Math.PI))), 1);
    paintCard(g, turn < 0.5 ? null : card, { x: 0, y: 0, angle: 0, w: p.w }, o);
    g.restore();
  };

  /** The back of the card rolls up from the bottom: first the suit, the rank last. */
  const peeled = (g: CanvasRenderingContext2D, card: Card, p: Placed, t: number) => {
    paintCard(g, card, p);
    const w = p.w;
    const ht = cardHeight(w);
    const edge = ht / 2 - ht * t;
    g.save();
    g.translate(p.x, p.y);
    g.rotate(p.angle);
    g.beginPath();
    g.rect(-w, -ht, w * 2, ht + edge);
    g.clip();
    drawCard(g, null, 0, 0, w, { shadow: false });
    g.restore();
    g.save();
    g.translate(p.x, p.y);
    g.rotate(p.angle);
    const roll = Math.min(ht * t * 0.5, ht * 0.13);
    g.fillStyle = 'rgba(34,8,42,.28)';
    g.fillRect(-w / 2, edge, w, roll * 0.8);
    g.fillStyle = '#e9d8bd';
    g.fillRect(-w / 2 - 1, edge - roll, w + 2, roll);
    g.fillStyle = C.cream;
    g.fillRect(-w / 2 - 1, edge - roll * 0.8, w + 2, roll * 0.35);
    g.restore();
  };

  const peelNow = (now: number): number => {
    if (peel >= 3 || drag?.asked) return peel;
    const t = Math.min(1, (now - peelStart) / PEEL_MS);
    const p = peelFrom + (3 - peelFrom) * t;
    if (t >= 1) peel = 3;
    return p;
  };

  const chipsOf = (v: TPView, s: Seat, now: number): number => {
    const coming = v.handResult && !calm ? flights.incoming(`seat:${s}`, now) : 0;
    return Math.max(0, v.chips[s]! - coming);
  };

  const drawTable = (g: CanvasRenderingContext2D, w: number, ht: number, now: number) => {
    const v = view;
    if (!v || w < 80 || ht < 80) return; // hidden behind the hand-off screen
    const l = layoutFor(w, ht);
    const u = l.u;
    const me = seatOfMine();
    const mid = middle(l);
    const res = v.handResult;
    const over = v.phase === 'handOver' || v.phase === 'over';
    const pi = res && over ? Math.max(0, Math.floor((now - resultAt) / POT_SHOW_MS)) % res.pots.length : 0;
    const shownPot = over ? res?.pots[pi] : undefined;
    const winners = new Set<Seat>(shownPot?.winners ?? []);
    const pair = v.pendingSideshow;
    const inPair = (s: Seat) => !pair || pair.requester === s || pair.target === s;
    const iCompare = v.phase === 'compare' && !!pair && inPair(me);

    const bloom = calm ? 1 : Math.min(1, (now - bloomAt) / BLOOM_MS);
    rangoli.draw(g, l, ringsOf(v), bloom);

    const st = v.settings;
    const handTxt = st.matchLength > 0 ? `Hand ${v.hand} of ${st.matchLength}` : `Hand ${v.hand}`;
    label(g, st.potLimit > 0 ? `${handTxt}  ·  Pot limit ${formatChips(st.potLimit * st.boot)}` : handTxt, w / 2, l.info.h / 2, 13.5, { color: C.dim, max: w - 80 });

    // ---- middle of the rangoli
    const cr = coreRadius(l);
    if (!iCompare) {
      const landed = over ? flights.waiting('pot', now) : v.pot - flights.incoming('pot', now);
      if (landed > 0) drawChipPiles(g, landed, mid.x, l.core.y + l.core.h * 0.34, 9 * u, COINS);
      if (over && res) {
        label(g, res.pots.length > 1 ? (pi === 0 ? 'Main pot' : `Side pot${res.pots.length > 2 ? ` ${pi}` : ''}`) : 'Pot', mid.x, mid.y + 6 * u, 13 * u, { color: C.dim });
        label(g, formatChips(shownPot!.amount), mid.x, mid.y + 25 * u, 24 * u, { font: TITLE, weight: 400, color: C.flame, max: cr * 1.6 });
      } else {
        label(g, `Pot ${formatChips(v.pot)}`, mid.x, mid.y + 7 * u, 22 * u, { font: TITLE, weight: 400, color: C.flame, max: cr * 1.7 });
        label(g, `Blind ${formatChips(v.stake)}`, mid.x, mid.y + 26 * u, 13 * u, { max: cr * 1.5 });
        label(g, `Seen ${formatChips(v.stake * 2)}`, mid.x, mid.y + 42 * u, 13 * u, { max: cr * 1.3 });
      }
    }

    // ---- opponents
    const deck: Placed = { x: mid.x, y: mid.y, angle: 0, w: 30 * u };
    let compareSeat: Seat | null = null;
    if (iCompare) compareSeat = pair!.requester === me ? pair!.target : pair!.requester;
    for (const o of l.opp) {
      const s = o.seat;
      const cards = v.hands[s]!;
      const count = typeof cards === 'number' ? cards : cards.length;
      const dim = !inPair(s);
      g.globalAlpha = dim ? 0.4 : 1;
      const big = compareSeat === s;
      if (count > 0 && (!v.packed[s] || big)) {
        const open = Array.isArray(cards) && (v.publicRevealed[s] || big);
        for (let i = 0; i < count; i++) {
          const key = `${v.hand}:${s}:${i}`;
          motion.from(key, deck, i * 110 + ((s - v.dealer + v.names.length) % v.names.length) * 45);
          const bw = Math.min(56 * u, l.core.h / 1.45);
          const target: Placed = big
            ? { x: mid.x + (i - 1) * bw * 0.86, y: mid.y, angle: (i - 1) * 0.06, w: bw }
            : { x: o.cards.x + o.cardW * (0.5 + i * CARD_STEP), y: o.cards.y + cardHeight(o.cardW) / 2 - (winners.has(s) && open ? 5 * u : 0), angle: (i - 1) * 0.04, w: o.cardW };
          const card = open ? (cards as Card[])[i]! : null;
          face(g, key, card, motion.at(key, target, now), now, { highlight: winners.has(s) && open ? C.flame : null, alpha: dim ? 0.4 : 1 });
        }
      }
      drawSeat(g, o.plate, seatLook(v, s, now, winners.has(s)), u);
      drawAction(g, v, s, o.tag, u, winners);
      g.globalAlpha = 1;
    }

    // ---- line under the rangoli
    const b = l.banner;
    const big = (t: string, color?: string) => {
      g.font = `400 ${22 * u}px ${TITLE}`;
      const bw = Math.min(b.w, g.measureText(t).width + 34 * u);
      g.fillStyle = 'rgba(34,8,42,.9)';
      roundRect(g, w / 2 - bw / 2, b.y - 1, bw, b.h + 1, 14 * u);
      g.fill();
      heading(g, t, w / 2, b.y + b.h * 0.33, 22 * u, b.w - 20, color);
    };
    const small = (t: string, line?: string) => drawTag(g, t, w / 2, b.y + b.h * 0.8, 12.5 * u, b.w, { line });
    if (over && res && shownPot) {
      const who = shownPot.winners.map((s) => nameOf(v, s)).join(' & ');
      big(`${who} ${shownPot.winners.length > 1 ? 'split' : who === 'You' ? 'win' : 'wins'} ${formatChips(shownPot.amount)}`);
      const why = res.reason === 'potLimit' ? 'Pot limit reached. ' : res.reason === 'allIn' ? 'All in. ' : '';
      small(shownPot.handName ? why + shownPot.handName : 'Everyone else packed');
    } else if (iCompare && v.last?.type === 'sideshowRes') {
      const them = v.hands[compareSeat!];
      const iLost = v.last.loser === me;
      big(iLost ? 'You pack' : `${v.names[compareSeat!]} packs`, iLost ? C.gulalHi : C.flame);
      small(Array.isArray(them) ? `${v.names[compareSeat!]} has ${evaluateHand(them).name}` : 'Sideshow', C.marigold);
    } else if (v.phase === 'compare' && v.last?.type === 'sideshowRes') {
      big(`${nameOf(v, v.last.loser!)} packs`);
      small(`Sideshow: ${nameOf(v, pair!.requester)} and ${nameOf(v, pair!.target)} compared cards`);
    } else if (v.phase === 'sideshow' && pair) {
      big(pair.target === me ? `${v.names[pair.requester]} asks for a sideshow` : `Sideshow?`);
      small(pair.target === me ? 'Compare in private: the lower hand packs' : `${nameOf(v, pair.requester)} asked ${nameOf(v, pair.target)}`);
    } else if (canAct && v.turn === me && betOptions(v, me).showBlocked) {
      const other = activeSeats(v).find((s) => s !== me)!;
      small(`No Show while ${v.names[other]} is playing blind`);
    }

    // ---- me
    const mine = v.hands[me]!;
    const count = typeof mine === 'number' ? mine : mine.length;
    const open = Array.isArray(mine) && (v.seen[me] || v.publicRevealed[me]) ? mine : null;
    const pn = peelNow(now);
    const lift = v.packed[me] && !iCompare ? 0 : 1;
    for (let i = 0; i < count; i++) {
      const key = `${v.hand}:${me}:${i}`;
      motion.from(key, deck, i * 130);
      const won = winners.has(me) && !!open;
      const p = motion.at(key, { x: l.hand.x + l.handW / 2 + i * l.handStep, y: l.hand.y + l.hand.h - cardHeight(l.handW) / 2 - (won ? 6 * u : 0) + Math.abs(i - 1) * 2 * u, angle: (i - 1) * 0.05, w: l.handW }, now);
      const t = Math.max(0, Math.min(1, pn - i));
      if (open && t > 0 && t < 1) peeled(g, open[i]!, p, t);
      else face(g, key, open && t >= 1 ? open[i]! : null, p, now, { dim: lift === 0, highlight: won ? C.flame : null });
    }
    if (canAct && !v.seen[me] && betOptions(v, me).canSee && !drag) {
      drawTag(g, 'Tap or drag up to look', l.hand.x + l.hand.w / 2, l.hand.y + l.hand.h * 0.55, 12 * u, l.hand.w + 20, { bg: C.flame, fg: C.plumLo });
    }
    drawSeat(g, l.me, seatLook(v, me, now, winners.has(me)), l.mu);
    drawAction(g, v, me, l.myTag, l.mu, winners);
    drawReading(g, v, me, pn >= 3 ? open : null, !!open, l);

    flights.draw(now, (p) => spot(l, p), (amount, p) => drawChipPiles(g, amount, p.x, p.y, 7 * u, COINS));
    const petals = calm ? 1 : (now - petalsAt) / PETAL_MS;
    if (petals < 1) drawPetals(g, spot(l, `seat:${petalSeat}`)!, petals, u);

    motion.endFrame();
    const flipping = [...flips.values()].reduce((m, t) => Math.max(m, t + FLIP_MS - now), 0);
    const left = Math.max(motion.busy(now) ? motion.remaining(now) : 0, flights.remaining(now), flipping, calm ? 0 : bloomAt + BLOOM_MS - now, calm ? 0 : petalsAt + PETAL_MS - now, pn < 3 && !drag?.asked ? peelStart + PEEL_MS - now + 30 : 0);
    if (left > 0) table.pc.animate(left + 20);
  };

  function seatLook(v: TPView, s: Seat, now: number, won: boolean) {
    const out = v.packed[s]! || v.busted[s]!;
    const turn = (v.phase === 'play' || v.phase === 'sideshow') && v.turn === s;
    return {
      name: v.names[s]!,
      chips: v.busted[s] ? 'Out' : formatChips(chipsOf(v, s, now)),
      color: seatColor(s),
      dealer: s === v.dealer,
      flame: out ? 0 : turn || won ? 1.35 : 0.62,
      turn,
      won,
      faded: out,
    };
  }

  /** Blind or seen in words, and the last bet; after a Show, the hand. */
  function drawAction(g: CanvasRenderingContext2D, v: TPView, s: Seat, r: { x: number; y: number; w: number; h: number }, u: number, winners: Set<Seat>) {
    if (v.busted[s]) return;
    const cx = r.x + r.w / 2;
    const cy = r.y + r.h / 2 + 1;
    const size = 12 * u;
    if (v.phase === 'handOver' || v.phase === 'over') {
      const hand = v.handResult?.seatHands[s];
      const look = winners.has(s) ? { bg: C.flame, fg: C.plumLo } : {};
      if (hand) return void drawTag(g, hand, cx, cy, size, r.w, look);
      if (winners.has(s)) return void drawTag(g, 'Wins', cx, cy, size, r.w, look);
    }
    if (v.packed[s]) return void drawTag(g, 'Packed', cx, cy, size, r.w, { fg: C.dim });
    const act = v.acts[s];
    const text = `${v.seen[s] ? 'Seen' : 'Blind'}${act && act !== 'Boot paid' ? ` · ${act}` : ''}`;
    drawTag(g, text, cx, cy, size, r.w, { bg: v.seen[s] ? '#0c5c58' : undefined, line: act?.startsWith('Raised') || act?.startsWith('All-in') ? C.marigold : v.seen[s] ? C.peacock : 'rgba(255,244,220,.4)' });
  }

  /** What I am holding, in words, beside my cards. */
  function drawReading(g: CanvasRenderingContext2D, v: TPView, me: Seat, cards: Card[] | null, peeling: boolean, l: Layout) {
    const u = l.mu;
    const r = l.read;
    const mid = r.y + r.h / 2;
    const line = (t: string, y: number, size: number, color: string, weight = 500) => label(g, t, r.x, y, size, { align: 'left', color, weight, max: r.w });
    if (v.busted[me]) return line('Out of chips', mid, 14 * u, C.dim);
    if (!cards && v.packed[me]) return line('You packed', mid, 14 * u, C.dim);
    if (!cards) {
      if (peeling) return;
      line('Playing blind', mid - 8 * u, 15 * u, C.cream, 700);
      line('Bets cost half', mid + 10 * u, 12.5 * u, C.dim);
      return;
    }
    const m = /^(.*?)(?: \((.*)\))?$/.exec(evaluateHand(cards).name)!;
    const words = m[1]!.split(' of ');
    line(v.packed[me] ? 'You packed' : 'You have', mid - 21 * u, 12.5 * u, C.dim);
    line(words[0]!, mid - 3 * u, 16.5 * u, v.packed[me] ? C.dim : C.flame, 700);
    const rest = words[1] ? `of ${words[1]}` : words[0] === 'High Card' ? `${m[2]} high` : m[2];
    if (rest) line(rest, mid + 15 * u, 14 * u, v.packed[me] ? C.dim : C.cream, 600);
  }

  /** Marigold petals thrown over the winner. */
  function drawPetals(g: CanvasRenderingContext2D, at: Pt, t: number, u: number) {
    if (t < 0) return;
    g.save();
    g.globalAlpha = Math.min(1, (1 - t) * 2);
    for (let i = 0; i < 22; i++) {
      const a = i * 2.4;
      const d = (26 + ((i * 37) % 50)) * u * (1 - Math.pow(1 - t, 2));
      const x = at.x + Math.cos(a) * d * 1.4;
      const y = at.y + Math.sin(a) * d * 0.7 - Math.sin(Math.PI * t) * 26 * u + t * t * 30 * u;
      g.fillStyle = [C.marigold, C.gulal, C.flame, C.cream][i % 4]!;
      g.beginPath();
      g.ellipse(x, y, 4.4 * u, 2.3 * u, a + t * 5, 0, Math.PI * 2);
      g.fill();
    }
    g.restore();
  }

  // ------------------------------------------------------------------ table and buttons

  const table = new CardTable(ctx.mount, drawTable, { skin: SKIN, drawStatic: (g, w, ht) => w >= 80 && ht >= 80 && paintCourtyard(g, w, ht, layoutFor(w, ht)) });
  Promise.all([document.fonts?.load(`400 24px ${TITLE}`), document.fonts?.load(`600 14px ${HUD}`)]).then(
    () => table.pc.redraw(),
    () => undefined,
  );
  const coach = createCoach(table.pc.box, 'cg.teen-patti.coach', COACH);
  table.pc.box.append(h('button', { class: 'dn-tips', text: '?', attrs: { type: 'button', 'aria-label': 'Show the tips', title: 'Tips' }, on: { click: coach.show } }));

  const updateBar = () => {
    const v = view;
    if (!v || !canAct || v.phase === 'over') return table.bar.set([]);
    const me = seatOfMine();
    if (v.phase === 'handOver') return table.bar.set([{ label: 'Next hand', primary: true, hint: 'N', onClick: () => ctx.act({ t: 'next' }) }]);
    if (v.phase === 'compare') return table.bar.set([{ label: 'Continue', primary: true, onClick: () => ctx.act({ t: 'ok' }) }]);
    if (v.phase === 'sideshow') {
      return table.bar.set([
        { label: 'Decline', onClick: () => ctx.act({ t: 'sideshow', accept: false }) },
        { label: 'Accept', primary: true, onClick: () => ctx.act({ t: 'sideshow', accept: true }) },
      ]);
    }
    const o = betOptions(v, me);
    const allIn = o.callAmt >= v.chips[me]!;
    const buttons: BarButton[] = [
      { label: 'Pack', danger: true, hint: 'P', onClick: () => ctx.act({ t: 'pack' }) },
      { label: `${allIn ? 'All-in' : o.isBlind ? 'Blind' : 'Chaal'} ${formatChips(o.callAmt)}`, primary: true, hint: 'C', onClick: () => ctx.act({ t: 'call' }) },
    ];
    if (o.canSee) buttons.push({ label: 'See cards', hint: 'S', onClick: () => ctx.act({ t: 'see' }) });
    if (o.canRaise) buttons.push({ label: `Raise ${formatChips(o.raiseAmt)}`, hint: 'R', onClick: () => ctx.act({ t: 'raise' }) });
    if (o.canShow) buttons.push({ label: `Show ${formatChips(o.showAmt)}`, hint: 'W', onClick: () => ctx.act({ t: 'show' }) });
    if (o.sideshowTarget !== null) buttons.push({ label: `Sideshow ${formatChips(o.callAmt)}`, hint: 'D', onClick: () => ctx.act({ t: 'sideshow' }) });
    table.bar.set(buttons);
  };

  const canPeel = () => {
    const v = view;
    return !!v && canAct && betOptions(v, seatOfMine()).canSee;
  };
  const overHand = (p: Pt) => !!L && p.x > L.hand.x - 8 && p.x < L.hand.x + L.hand.w + 8 && p.y > L.hand.y - 10 && p.y < L.hand.y + L.hand.h + 10;
  const onDown = (e: PointerEvent) => {
    if (drag || !canPeel()) return;
    const p = table.pc.point(e);
    if (!overHand(p)) return;
    drag = { id: e.pointerId, x: p.x, y: p.y, asked: false };
    table.pc.canvas.setPointerCapture?.(e.pointerId);
    table.pc.redraw();
  };
  const onMove = (e: PointerEvent) => {
    if (!drag || e.pointerId !== drag.id || !L) return;
    const p = table.pc.point(e);
    const up = drag.y - p.y;
    if (!drag.asked) {
      if (up < 10 || !canPeel()) return;
      drag.asked = true;
      ctx.act({ t: 'see' });
    }
    if (!view?.seen[seatOfMine()]) return; // online: the cards are still on their way
    peel = Math.max(0, Math.min(3, ((up - 8) / (L.hand.h * 1.1)) * 3));
    while (peelSounds < Math.floor(peel)) {
      peelSounds++;
      sounds.peel();
    }
    table.pc.redraw();
  };
  const onUp = (e: PointerEvent) => {
    if (!drag || e.pointerId !== drag.id) return;
    const d = drag;
    drag = null;
    if (d.asked) finishPeel();
    else if (e.type === 'pointerup' && canPeel()) ctx.act({ t: 'see' });
    table.pc.redraw();
  };
  /** Opens whatever is still closed. */
  function finishPeel() {
    if (peel >= 3) return;
    if (calm) {
      peel = 3;
      return;
    }
    peelFrom = peel;
    peelStart = performance.now();
    for (let k = Math.max(peelSounds, Math.floor(peel)); k < 3; k++) sounds.peel(((k + 0.4 - peel) / (3 - peel)) * (PEEL_MS / 1000));
    peelSounds = 3;
    table.pc.animate(PEEL_MS + 60);
  }
  const cv = table.pc.canvas;
  cv.addEventListener('pointerdown', onDown);
  cv.addEventListener('pointermove', onMove);
  cv.addEventListener('pointerup', onUp);
  cv.addEventListener('pointercancel', onUp);

  const onKey = (e: KeyboardEvent) => {
    const v = view;
    if (!canAct || !v || !coach.el.hidden || document.querySelector('.modal')) return;
    const tag = (e.target as HTMLElement | null)?.tagName;
    if (tag === 'INPUT' || tag === 'TEXTAREA' || e.ctrlKey || e.metaKey || e.altKey) return;
    const k = e.key.toLowerCase();
    const go = k === 'n' || ((k === ' ' || k === 'enter') && tag !== 'BUTTON');
    let a: TPAction | null = null;
    if (v.phase === 'handOver') a = go ? { t: 'next' } : null;
    else if (v.phase === 'compare') a = go ? { t: 'ok' } : null;
    else if (v.phase === 'play') {
      const o = betOptions(v, seatOfMine());
      if (k === 's' && o.canSee) a = { t: 'see' };
      else if (k === 'p') a = { t: 'pack' };
      else if (k === 'c' && o.canCall) a = { t: 'call' };
      else if (k === 'r' && o.canRaise) a = { t: 'raise' };
      else if (k === 'w' && o.canShow) a = { t: 'show' };
      else if (k === 'd' && o.sideshowTarget !== null) a = { t: 'sideshow' };
    }
    if (!a) return;
    e.preventDefault();
    ctx.act(a);
  };
  window.addEventListener('keydown', onKey);

  // Several pots are shown one after the other.
  let potTimer: ReturnType<typeof setInterval> | null = null;
  const syncTimer = () => {
    const need = (view?.handResult?.pots.length ?? 0) > 1;
    if (need && !potTimer) potTimer = setInterval(() => table.pc.redraw(), 250);
    else if (!need && potTimer) {
      clearInterval(potTimer);
      potTimer = null;
    }
  };

  // ------------------------------------------------------------------ what changed since the last view

  const animateChange = (p: TPView | null, v: TPView, me: Seat, samePlayer: boolean) => {
    const now = performance.now();
    const ms = calm ? 0 : 420;
    if (!p || p.hand !== v.hand) {
      flights.clear();
      flips.clear();
      bloomAt = -1e9;
      peel = 3;
      if (!p && v.moves > 0) return; // joined in the middle: no replay
      v.contrib.forEach((c, s) => flights.add(c, `seat:${s}`, 'pot', now + 250, ms));
      sounds.deal(v.names.length * 3);
      sounds.coins(0.2, 0.3);
      return;
    }
    if (v.stake > p.stake) {
      bloomAt = now;
      sounds.raise();
    }
    v.contrib.forEach((c, s) => {
      const put = c - p.contrib[s]!;
      if (put <= 0) return;
      flights.add(put, `seat:${s}`, 'pot', now, ms);
      sounds.coins(put / Math.max(1, p.chips[s]!));
    });
    if (v.packed.some((x, s) => x && !p.packed[s])) sounds.pack();
    if (v.phase === 'sideshow' && p.phase !== 'sideshow') sounds.sideshow();

    // cards turned up by a Show or a sideshow
    v.hands.forEach((cards, s) => {
      const showNow = Array.isArray(cards) && (v.publicRevealed[s] || (v.phase === 'compare' && samePlayer));
      const shownBefore = Array.isArray(p.hands[s]) && (p.publicRevealed[s] || p.phase === 'compare');
      if (s !== me && showNow && !shownBefore) for (let i = 0; i < 3; i++) flips.set(`${v.hand}:${s}:${i}`, now + 150 + i * 120);
    });
    if (samePlayer && Array.isArray(v.hands[me]) && !Array.isArray(p.hands[me])) {
      if (v.seen[me]) {
        peel = 0;
        peelSounds = 0;
        if (!drag?.asked) finishPeel();
      } else for (let i = 0; i < 3; i++) flips.set(`${v.hand}:${me}:${i}`, now + 150 + i * 120); // a blind hand at the Show
    }

    if (v.handResult && !p.handResult) {
      resultAt = now;
      if (v.handResult.reason !== 'fold') sounds.reveal();
      v.handResult.pots.forEach((pot, i) => {
        const share = Math.floor(pot.amount / pot.winners.length);
        const at = 750 + i * POT_SHOW_MS;
        pot.winners.forEach((s, k) => flights.add(k ? share : pot.amount - share * (pot.winners.length - 1), 'pot', `seat:${s}`, now + at, calm ? 0 : 560));
        later(at, () => {
          sounds.coins(0.6);
          petalSeat = pot.winners[0]!;
          petalsAt = performance.now() + 420;
          table.pc.animate(PETAL_MS + 500);
        });
      });
      if (v.phase === 'handOver') {
        if (v.handResult.winners.includes(me)) sounds.win(0.5);
        else if (v.publicRevealed[me]) sounds.lose();
      }
    }
  };

  return {
    update(v, who, act) {
      const me = who ?? viewer ?? ctx.localSeats[0] ?? 0;
      const samePlayer = who === viewer || who === null;
      const prev = view;
      if (!samePlayer) {
        drag = null;
        peel = 3;
      }
      if (v !== prev) animateChange(prev, v, me, samePlayer);
      view = v;
      viewer = who ?? viewer;
      canAct = act;
      if (!samePlayer) table.pc.invalidateStatic();
      syncTimer();
      updateBar();
      table.pc.redraw();
    },
    destroy() {
      if (potTimer) clearInterval(potTimer);
      for (const t of timers) clearTimeout(t);
      window.removeEventListener('keydown', onKey);
      table.destroy();
    },
  };
}
