/** Neon River: the Texas Hold'em table. Layout in layout.ts, artwork in art.ts, moving chips in kits/chips.ts. */
import { keysFor, Motion } from '../../cards/anim';
import { seatColor } from '../../cards/colors';
import { CardTable, type BarButton, type SliderSpec } from '../../cards/controls';
import type { Card } from '../../cards/deck';
import type { Placed } from '../../cards/layout';
import { drawCard, drawCustomCard, formatChips, roundRect, type CardOpts } from '../../cards/render';
import { ChipFlights, drawChipPiles, pilesWidth, reducedMotion, type Pt } from '../../kits/chips';
import { createCoach } from '../../ui/coach';
import { h } from '../../ui/dom';
import type { GameUI, Seat, UICtx } from '../types';
import { C, cardHeight, CHIPS, drawSeat, drawTag, label, NeonRail, neonText, paintFace, paintTable, SIGN, SKIN } from './art';
import { showdownOdds } from './bot';
import type { THAction, THSettings, THView } from './engine';
import { evaluateHand } from './handEval';
import { computeLayout, type Layout } from './layout';
import { sounds } from './sounds';

const POT_SHOW_MS = 2100;
const FLIP_MS = 260;
const COACH = [
  { title: 'Your cards', text: 'Your two cards are at the bottom. Mix them with the five shared cards: your best five count, and the name of your hand is written beside them.' },
  { title: 'Betting', text: 'Call to stay in, Raise to make it dearer, Fold to give up. Slide or tap ½ Pot, Pot or Max to choose the amount, then press Raise.' },
  { title: 'Reading the table', text: 'A glowing tag shows whose turn it is, and the line under each player is their last move. D marks the dealer. The neon burns brighter as the pot grows.' },
];

export function createUI(ctx: UICtx<THAction, THSettings>): GameUI<THView> {
  let view: THView | null = null;
  let viewer: Seat | null = null;
  let canAct = false;
  let raiseVal = 0;
  let turnStart = 0;
  let turnKey = '';
  let timerId: ReturnType<typeof setInterval> | null = null;
  let resultAt = 0;
  let allInAt = -1e9;
  let odds: (number | null)[] = [];
  const calm = reducedMotion();
  const motion = new Motion(calm ? 0 : 320);
  const flights = new ChipFlights();
  /** When a card was turned face up. */
  const flips = new Map<string, number>();
  const rail = new NeonRail();
  const timers = new Set<ReturnType<typeof setTimeout>>();

  let L: Layout | null = null;
  let Lkey = '';
  const layoutFor = (w: number, ht: number): Layout => {
    const me = viewer ?? ctx.localSeats[0] ?? 0;
    const key = `${w}|${ht}|${me}`;
    if (!L || key !== Lkey) {
      L = computeLayout(w, ht, ctx.players.length, me);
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

  /** Which pot is being paid out right now (they are shown one after the other, then again from the start). */
  const potIndex = (v: THView, now: number): number => {
    const n = v.handResult?.pots.length ?? 1;
    return Math.max(0, Math.floor((now - resultAt) / POT_SHOW_MS)) % n;
  };

  const spot = (l: Layout, place: string): Pt | null => {
    if (place === 'pot') return { x: l.pot.x - 26 * l.u, y: l.pot.y + 4 * l.u };
    const [kind, id] = place.split(':');
    const s = Number(id);
    const o = l.opp.find((q) => q.seat === s);
    const box = o ? o.plate : l.me;
    const tag = o ? o.tag : l.myTag;
    return kind === 'seat' ? { x: box.x + box.w / 2, y: box.y + box.h / 2 } : { x: tag.x + 16 * l.u, y: tag.y + tag.h * 0.55 };
  };

  // ------------------------------------------------------------------ drawing

  const face = (g: CanvasRenderingContext2D, key: string, card: Card | null, p: Placed, now: number, o: CardOpts = {}) => {
    const t0 = flips.get(key);
    const t = card && t0 !== undefined && !calm ? (now - t0) / FLIP_MS : 1;
    if (t >= 1 || !card) {
      if (card) drawCustomCard(g, card, (k, w, ht) => paintFace(k, card, w, ht), p.x, p.y, p.w, { angle: p.angle, ...o });
      else drawCard(g, null, p.x, p.y, p.w, { angle: p.angle, ...o });
      return;
    }
    const turn = t <= 0 ? 0 : t;
    g.save();
    g.translate(p.x, p.y);
    g.scale(Math.max(0.04, Math.abs(Math.cos(turn * Math.PI))), 1);
    if (turn < 0.5) drawCard(g, null, 0, 0, p.w, o);
    else drawCustomCard(g, card, (k, w, ht) => paintFace(k, card, w, ht), 0, 0, p.w, o);
    g.restore();
  };

  const stackOf = (v: THView, s: Seat, now: number): number => {
    // Winnings appear on the plate when the chips get there.
    let coming = 0;
    const res = v.handResult;
    if (res && !calm) coming = flights.waiting('pot', now) > 0 || flights.incoming(`seat:${s}`, now) > 0 ? flights.incoming(`seat:${s}`, now) : 0;
    return Math.max(0, v.stacks[s]! - coming);
  };

  const draw = (g: CanvasRenderingContext2D, w: number, ht: number, now: number) => {
    const v = view;
    if (!v || w < 80 || ht < 80) return; // hidden behind the hand-off screen
    const l = layoutFor(w, ht);
    const u = l.u;
    const me = viewer ?? ctx.localSeats[0] ?? 0;
    const res = v.phase === 'play' ? null : v.handResult;
    const pi = res ? potIndex(v, now) : 0;
    const shownPot = res?.pots[pi];
    const winCards = new Set<Card>(res?.showdown && shownPot ? shownPot.winningCards : []);
    const winSeats = new Set<Seat>(shownPot?.winners ?? []);
    const potNow = v.totalBets.reduce((a, b) => a + b, 0);

    // The light in the room follows the pot; an all-in makes the tube stutter, a win holds it steady.
    let light = 0.22 + 0.6 * Math.min(1, Math.sqrt((res ? res.pots.reduce((a, p) => a + p.amount, 0) : potNow) / (v.bb * 40)));
    if (v.runout || res) light = 1;
    const since = now - allInAt;
    if (!calm && since < 620) light *= since < 90 || (since > 210 && since < 300) ? 0.45 : 1;
    rail.draw(g, w, ht, l, light);

    label(g, `Hand ${v.handNum}  ·  Blinds ${formatChips(v.sb)}/${formatChips(v.bb)}`, w / 2, l.info.h / 2, 14, { color: C.dim, weight: 500 });

    const deck: Placed = { x: w / 2, y: l.pot.y, angle: 0, w: l.boardW * 0.6 };

    // ---- opponents
    for (const o of l.opp) {
      const s = o.seat;
      const hc = v.holeCards[s]!;
      const count = typeof hc === 'number' ? hc : hc.length;
      const folded = v.folded[s]!;
      const shown = Array.isArray(hc) && !folded;
      if (count > 0 && !v.busted[s] && !(folded && !Array.isArray(hc))) {
        for (let i = 0; i < count; i++) {
          const key = `o:${s}:${i}`;
          motion.from(key, deck, i * 90 + ((s - v.dealer + v.names.length) % v.names.length) * 45);
          const card = shown ? (hc as Card[])[i]! : null;
          const best = card !== null && winCards.has(card);
          const ch = cardHeight(o.cardW);
          const p = motion.at(key, { x: o.cards.x + o.cardW * (0.5 + i * 0.96), y: o.cards.y + ch / 2 - (best ? 5 * u : 0), angle: i ? 0.05 : -0.05, w: o.cardW }, now);
          if (!folded) face(g, `${key}:${card ?? ''}`, card, p, now, { highlight: best ? C.amber : null, dim: winCards.size > 0 && card !== null && !best });
        }
      }
      const isTurn = v.phase === 'play' && v.turn === s;
      drawSeat(
        g,
        o.plate,
        {
          name: v.names[s]!,
          stack: v.busted[s] ? 'Out' : formatChips(stackOf(v, s, now)),
          color: seatColor(s),
          dealer: s === v.dealer,
          turn: isTurn,
          won: winSeats.has(s),
          faded: folded || v.busted[s]!,
          bot: ctx.players[s]?.kind === 'bot',
          timer: isTurn && v.turnLimit > 0 ? 1 - (now - turnStart) / (v.turnLimit * 1000) : undefined,
        },
        u,
      );
      drawAction(g, v, s, o.tag, u, now, winSeats);
    }

    // ---- pot
    const side = v.pots.length > 1 && !res;
    const landed = res ? flights.waiting('pot', now) : v.pots.reduce((a, p) => a + p.amount, 0) - flights.incoming('pot', now);
    const total = res ? landed : potNow;
    if (total > 0) {
      const size = 16 * u;
      const plain = `Pot ${formatChips(total)}`;
      const text = !side ? plain : v.pots.length === 2 && l.potBox.w > 190 * u ? `Main ${formatChips(v.pots[0]!.amount)} + side ${formatChips(v.pots[1]!.amount)}` : `${plain} in ${v.pots.length} parts`;
      if (landed > 0) {
        const r = 6.5 * u;
        const pw = pilesWidth(landed, r, CHIPS);
        g.font = `600 ${size}px ${SKIN.font}`;
        const tw = Math.min(l.potBox.w - pw - 6 * u, g.measureText(text).width);
        const x0 = l.pot.x - (pw + tw + 6 * u) / 2;
        drawChipPiles(g, landed, x0 + pw / 2, l.pot.y + 4 * u, r, CHIPS);
        label(g, text, x0 + pw + 6 * u, l.pot.y, size, { align: 'left', color: C.amber, weight: 700, max: tw });
      } else label(g, text, l.pot.x, l.pot.y, size, { color: C.amber, weight: 700 });
    }

    // ---- shared cards
    const keys = keysFor(v.community, 'b:');
    v.community.forEach((card, i) => {
      const key = keys[i]!;
      const x = l.board.x + l.boardW / 2 + i * (l.boardW + l.gap);
      const y = l.board.y + l.board.h / 2;
      motion.from(key, deck, i < 3 && flips.has(key) ? i * 130 : 0);
      const best = winCards.has(card);
      const p = motion.at(key, { x, y: y - (best ? 7 * u : 0), angle: 0, w: l.boardW }, now);
      face(g, key, card, p, now, { highlight: best ? C.amber : null, dim: winCards.size > 0 && !best });
    });

    // ---- line under the board: my bet, "All in!", or who won
    const by = l.banner.y + l.banner.h / 2;
    if (res && shownPot) {
      const who = shownPot.winners.map((s) => (s === me && ctx.localSeats.length === 1 ? 'You' : v.names[s]!)).join(' & ');
      const you = who === 'You';
      const verb = shownPot.winners.length > 1 ? 'split' : you ? 'win' : 'wins';
      const head = `${who} ${verb} ${formatChips(shownPot.amount)}`;
      neonText(g, head, w / 2, l.banner.y + l.banner.h * 0.36, 23 * u, w - 40);
      const potName = res.pots.length > 1 ? (pi === 0 ? 'Main pot: ' : res.pots.length > 2 ? `Side pot ${pi}: ` : 'Side pot: ') : '';
      drawTag(g, potName + (res.showdown ? shownPot.handName : 'everyone else folded'), w / 2, l.banner.y + l.banner.h * 0.92, 12.5 * u, w - 20);
    } else if (v.runout) {
      neonText(g, 'All in!', w / 2, by, 27 * u, w - 40);
    }

    // ---- me
    const mine = v.holeCards[me];
    const cards = Array.isArray(mine) ? mine : [];
    const myKeys = keysFor(cards, 'me:');
    cards.forEach((card, i) => {
      motion.from(myKeys[i]!, deck, i * 110);
      const best = winCards.has(card);
      const target = { x: l.hand.x + l.handW * (0.5 + i * 0.96), y: l.hand.y + l.hand.h - cardHeight(l.handW) / 2 - (best ? 7 * u : 0), angle: i ? 0.04 : -0.04, w: l.handW };
      const p = motion.at(myKeys[i]!, target, now);
      face(g, myKeys[i]!, card, p, now, { highlight: best ? C.amber : null, dim: v.folded[me] || (winCards.size > 0 && !best) });
    });
    const myTurn = v.phase === 'play' && v.turn === me;
    drawSeat(
      g,
      l.me,
      {
        name: v.names[me]!,
        stack: v.busted[me] ? 'Out' : formatChips(stackOf(v, me, now)),
        color: seatColor(me),
        dealer: me === v.dealer,
        turn: myTurn,
        won: winSeats.has(me),
        faded: v.folded[me]! || v.busted[me]!,
        bot: false,
        timer: myTurn && v.turnLimit > 0 ? 1 - (now - turnStart) / (v.turnLimit * 1000) : undefined,
      },
      u,
    );
    drawAction(g, v, me, l.myTag, u, now, winSeats);
    drawReading(g, v, me, cards, l);

    flights.draw(now, (p) => spot(l, p), (amount, p) => drawChipPiles(g, amount, p.x, p.y, 6.5 * u, CHIPS));

    motion.endFrame();
    const flipping = [...flips.values()].reduce((m, t) => Math.max(m, t + FLIP_MS - now), 0);
    const left = Math.max(motion.busy(now) ? motion.remaining(now) : 0, flights.remaining(now), flipping, calm ? 0 : 620 - since);
    if (left > 0) table.pc.animate(left + 20);
  };

  /** The line under a plate: chips with the last action, the chance to win during an all-in, or the shown hand. */
  function drawAction(g: CanvasRenderingContext2D, v: THView, s: Seat, r: { x: number; y: number; w: number; h: number }, u: number, now: number, winners: Set<Seat>) {
    const cx = r.x + r.w / 2;
    const cy = r.y + r.h / 2 + 1;
    const size = 12.5 * u;
    if (v.busted[s]) return;
    if (v.phase !== 'play') {
      const hand = v.handResult?.showdown ? v.handResult.seatHands[s] : null;
      if (hand) drawTag(g, hand, cx, cy, size, r.w, winners.has(s) ? { bg: C.amber, fg: C.night } : {});
      else if (winners.has(s)) drawTag(g, 'Wins', cx, cy, size, r.w, { bg: C.amber, fg: C.night });
      else if (v.folded[s]) drawTag(g, 'Folded', cx, cy, size, r.w, { fg: C.dim });
      return;
    }
    if (v.runout && !v.folded[s]) {
      const p = odds[s];
      if (typeof p === 'number') drawTag(g, `${Math.round(p * 100)}% to win`, cx, cy, size, r.w, { line: C.neon });
      return;
    }
    const act = v.lastAction[s];
    if (!act) return;
    const bet = v.bets[s]! - flights.incoming(`bet:${s}`, now);
    const strong = /^(Bet|Raise|All-in)/.test(act);
    const text = act.replace(/^SB /, 'Small blind ').replace(/^BB /, 'Big blind ').replace(/\d+/, (d) => formatChips(Number(d)));
    const look = act === 'Fold' ? { fg: C.dim } : strong ? { line: C.neon } : {};
    if (bet <= 0) return void drawTag(g, act === 'Fold' ? 'Folded' : text, cx, cy, size, r.w, look);
    const rr = 5.5 * u;
    const pw = pilesWidth(bet, rr, CHIPS, 2);
    g.font = `600 ${size}px ${SKIN.font}`;
    const tw = Math.min(r.w - pw - 4 * u, g.measureText(text).width + size * 0.9);
    const x0 = cx - (pw + 4 * u + tw) / 2;
    drawChipPiles(g, bet, x0 + pw / 2, cy + 3 * u, rr, CHIPS, 2);
    drawTag(g, text, x0 + pw + 4 * u + tw / 2, cy, size, tw + 1, look);
  }

  /** What I am holding, in words, beside my cards. */
  function drawReading(g: CanvasRenderingContext2D, v: THView, me: Seat, cards: Card[], l: Layout) {
    const u = l.u;
    const r = l.read;
    const line = (t: string, y: number, size: number, color: string, weight = 600) => label(g, t, r.x, y, size, { align: 'left', color, weight, max: r.w });
    const mid = r.y + r.h / 2;
    if (v.busted[me]) return line('Out of chips', mid, 14 * u, C.dim);
    if (cards.length < 2) return;
    if (v.folded[me]) return line('You folded', mid, 14 * u, C.dim);
    const pair = cards[0]![0] === cards[1]![0];
    const name = v.community.length >= 3 ? evaluateHand([...cards, ...v.community]).name : pair ? 'Pocket pair' : cards[0]![1] === cards[1]![1] ? 'Two suited cards' : 'Two cards';
    const [a, b] = name.split(', ');
    g.font = `700 ${17 * u}px ${SKIN.font}`;
    const wide = g.measureText(a!).width;
    g.font = `500 ${14 * u}px ${SKIN.font}`;
    const bw = Math.min(r.w, Math.max(wide, b ? g.measureText(b).width : 0, 46 * u)) + 10;
    const bh = (b ? 56 : 40) * u;
    g.fillStyle = 'rgba(20,26,38,.72)';
    roundRect(g, r.x - 5, mid - bh / 2 - (b ? 1 : 2) * u, bw, bh, 5);
    g.fill();
    line('You have', mid - (b ? 18 : 10) * u, 12.5 * u, C.dim, 500);
    line(a!, mid + (b ? -1 : 7) * u, 17 * u, C.cream, 700);
    if (b) line(b, mid + 16 * u, 14 * u, C.cream, 500);
  }

  // ------------------------------------------------------------------ table and buttons

  const table = new CardTable(ctx.mount, draw, { skin: SKIN, drawStatic: (g, w, ht) => w >= 80 && ht >= 80 && paintTable(g, w, ht, layoutFor(w, ht)) });
  document.fonts?.load(`400 24px ${SIGN}`).then(
    () => table.pc.redraw(),
    () => undefined,
  );
  const coach = createCoach(table.pc.box, 'cg.texas-holdem.coach', COACH);
  table.pc.box.append(h('button', { class: 'nr-tips', text: '?', attrs: { type: 'button', 'aria-label': 'Show the tips', title: 'Tips' }, on: { click: coach.show } }));

  /** Sliders move in small blinds, but the smallest and largest raise can always be reached. */
  const snap = (v: THView, val: number): number => {
    if (val >= v.maxRaiseTo - v.sb / 2) return v.maxRaiseTo;
    return Math.max(v.minRaiseTo, Math.min(v.maxRaiseTo, Math.round(val / v.sb) * v.sb));
  };
  const raiseText = (v: THView) => (raiseVal >= v.maxRaiseTo ? `All-in ${formatChips(raiseVal)}` : `${Math.max(...v.bets) === 0 ? 'Bet' : 'Raise to'} ${formatChips(raiseVal)}`);
  const showRaise = () => {
    const b = table.bar.el.querySelector<HTMLButtonElement>('button[title="R"]');
    if (b && view) b.textContent = raiseText(view);
  };
  const setSlider = (val: number) => {
    if (!view) return;
    raiseVal = snap(view, val);
    const inp = table.bar.el.querySelector<HTMLInputElement>('input[type="range"]');
    if (inp) {
      inp.value = String(raiseVal);
      inp.dispatchEvent(new Event('input'));
    }
    sounds.chips(0);
  };

  const updateBar = () => {
    const v = view;
    if (!v || !canAct || v.phase === 'over') return table.bar.set([]);
    if (v.phase === 'handOver') return table.bar.set([{ label: 'Next hand', primary: true, onClick: () => ctx.act({ t: 'next' }) }]);
    const me = viewer ?? 0;
    const pot = v.totalBets.reduce((a, b) => a + b, 0);
    const high = Math.max(...v.bets);
    const buttons: BarButton[] = [];
    if (v.toCall === 0) buttons.push({ label: 'Check', primary: true, hint: 'C', onClick: () => ctx.act({ t: 'check' }) });
    else {
      buttons.push(
        { label: 'Fold', danger: true, hint: 'F', onClick: () => ctx.act({ t: 'fold' }) },
        { label: `${v.toCall >= v.stacks[me]! ? 'All-in' : 'Call'} ${formatChips(v.toCall)}`, primary: true, hint: 'C', onClick: () => ctx.act({ t: 'call' }) },
      );
    }
    let slider: SliderSpec | null = null;
    if (v.canRaise) {
      raiseVal = snap(v, raiseVal || v.minRaiseTo);
      buttons.push({ label: 'Raise', hint: 'R', onClick: () => ctx.act({ t: 'raise', to: raiseVal }) });
      if (v.minRaiseTo < v.maxRaiseTo) {
        const call = high + pot + v.toCall;
        buttons.push(
          { label: '½ Pot', onClick: () => setSlider(high + (pot + v.toCall) / 2) },
          { label: 'Pot', onClick: () => setSlider(call) },
          { label: 'Max', onClick: () => setSlider(v.maxRaiseTo) },
        );
        slider = {
          min: v.minRaiseTo,
          max: v.maxRaiseTo,
          step: 1,
          value: raiseVal,
          format: () => `of ${formatChips(v.maxRaiseTo)}`,
          onChange: (val) => {
            raiseVal = snap(v, val);
            showRaise();
          },
        };
      }
    }
    table.bar.set(buttons, slider);
    table.bar.el.classList.toggle('can-fold', v.toCall > 0);
    showRaise();
  };

  const onKey = (e: KeyboardEvent) => {
    const v = view;
    if (!canAct || !v || !coach.el.hidden || document.querySelector('.modal')) return;
    const tag = (e.target as HTMLElement | null)?.tagName;
    if (tag === 'INPUT' || tag === 'TEXTAREA' || e.ctrlKey || e.metaKey || e.altKey) return;
    const k = e.key.toLowerCase();
    let a: THAction | null = null;
    if (v.phase === 'handOver') {
      if (k === 'n' || ((k === ' ' || k === 'enter') && tag !== 'BUTTON')) a = { t: 'next' };
    } else if (v.phase === 'play') {
      if (k === 'f' && v.toCall > 0) a = { t: 'fold' };
      else if (k === 'c') a = v.toCall === 0 ? { t: 'check' } : { t: 'call' };
      else if (k === 'r' && v.canRaise) a = { t: 'raise', to: raiseVal || v.minRaiseTo };
    }
    if (!a) return;
    e.preventDefault();
    ctx.act(a);
  };
  window.addEventListener('keydown', onKey);

  const syncTimer = () => {
    const v = view;
    const need = !!v && ((v.phase === 'play' && v.turnLimit > 0) || (v.phase !== 'play' && (v.handResult?.pots.length ?? 0) > 1));
    if (need && !timerId) timerId = setInterval(() => table.pc.redraw(), 200);
    else if (!need && timerId) {
      clearInterval(timerId);
      timerId = null;
    }
  };

  // ------------------------------------------------------------------ what changed since the last view

  const animateChange = (p: THView | null, v: THView, me: Seat, samePlayer: boolean) => {
    const now = performance.now();
    const ms = calm ? 0 : 380;
    const newHand = !p || p.handNum !== v.handNum;
    if (newHand) {
      flights.clear();
      flips.clear();
      allInAt = -1e9;
      if (samePlayer && v.moves === 0 && !p) return; // joined or just opened: no replay
      v.bets.forEach((b, s) => flights.add(b, `seat:${s}`, `bet:${s}`, now + 350, ms));
      for (let i = 0; i < Math.min(6, v.names.length * 2); i++) sounds.card(i * 0.07);
      return;
    }
    // chips
    const closed = v.phase !== 'play' || v.runout || v.community.length !== p.community.length;
    let lastCaller = false;
    v.stacks.forEach((_, s) => {
      const put = v.phase === 'play' && !v.runout ? v.totalBets[s]! - p.totalBets[s]! : Math.max(0, p.stacks[s]! - v.stacks[s]!);
      if (put > 0) {
        lastCaller = true;
        flights.add(put, `seat:${s}`, closed ? 'pot' : `bet:${s}`, now, ms);
        const share = put / Math.max(1, p.stacks[s]!);
        if (share > 0.95) sounds.shove();
        else sounds.chips(share);
      }
      if (closed && p.bets[s]! > 0) flights.add(p.bets[s]!, `bet:${s}`, 'pot', now + (lastCaller ? 120 : 0), ms);
    });
    if (!lastCaller && v.moves !== p.moves && v.phase === 'play') {
      if (v.folded.some((f, s) => f && !p.folded[s])) sounds.fold();
      else sounds.check();
    }
    // shared cards turn over one at a time
    const keys = keysFor(v.community, 'b:');
    for (let i = p.community.length; i < v.community.length; i++) {
      const k = i - p.community.length;
      flips.set(keys[i]!, now + 170 + k * 130);
      sounds.card(0.12 + k * 0.13);
    }
    // hands shown
    v.holeCards.forEach((hc, s) => {
      if (s !== me && Array.isArray(hc) && !Array.isArray(p.holeCards[s])) hc.forEach((c, i) => flips.set(`o:${s}:${i}:${c}`, now + 120 + i * 90));
    });
    const wasAllIn = p.allIn.filter(Boolean).length;
    if (v.phase === 'play' && v.allIn.filter(Boolean).length > wasAllIn) {
      allInAt = now;
      sounds.neon();
    }
    if (v.runout) {
      odds = showdownOdds(v);
      if (v.community.length < 5) later(700, sounds.beat);
    }
    if (v.phase !== 'play' && p.phase === 'play') {
      resultAt = now;
      const res = v.handResult!;
      res.pots.forEach((pot, i) => {
        const share = Math.floor(pot.amount / pot.winners.length);
        pot.winners.forEach((s, k) => flights.add(k ? share : pot.amount - share * (pot.winners.length - 1), 'pot', `seat:${s}`, now + 650 + i * POT_SHOW_MS, calm ? 0 : 520));
        if (!calm || i === 0) later(700 + i * POT_SHOW_MS, () => sounds.chips(0.7));
      });
      if (v.phase === 'handOver') {
        if (res.winners.includes(me)) sounds.win(0.25);
        else if (res.showdown && !v.folded[me]) sounds.lose();
      }
    }
  };

  return {
    update(v, who, act) {
      const me = who ?? ctx.localSeats[0] ?? 0;
      const samePlayer = who === viewer;
      const prev = view;
      if (v !== prev) animateChange(prev, v, me, samePlayer);
      const key = `${v.handNum}:${v.turnSeq}`;
      if (key !== turnKey) {
        turnKey = key;
        turnStart = performance.now();
        raiseVal = v.minRaiseTo;
      }
      const moved = !samePlayer;
      view = v;
      viewer = who ?? viewer;
      canAct = act;
      if (moved) table.pc.invalidateStatic();
      syncTimer();
      updateBar();
      table.pc.redraw();
    },
    destroy() {
      if (timerId) clearInterval(timerId);
      for (const t of timers) clearTimeout(t);
      window.removeEventListener('keydown', onKey);
      table.destroy();
    },
  };
}

