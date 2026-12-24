/** Eights Parade: the Crazy Eights street. Layout in layout.ts, artwork in art.ts. */
import { keysFor, Motion } from '../../cards/anim';
import { seatColor } from '../../cards/colors';
import { CardTable, type BarButton } from '../../cards/controls';
import type { Placed } from '../../cards/layout';
import { CARD_RATIO, drawCard, drawCustomCard, roundRect, type CardOpts } from '../../cards/render';
import { createCoach } from '../../ui/coach';
import { h } from '../../ui/dom';
import type { GameUI, Seat, UICtx } from '../types';
import { C, drawBurst, drawHint, drawMarch, drawPlate, drawShape, drawTag, drawWay, label, measure, paintFace, paintStreet, SKIN, TITLE, UI } from './art';
import { COLORS, COLOR_META, cardColor, cardName, cardValue, isWild, sortHand, type CECard, type CardColor } from './cards';
import { canPlayOnView, endReason, type CEAction, type CESettings, type CEView } from './engine';
import { computeLayout, handSlots, type Layout, type Rect, type Slot } from './layout';
import { leftovers } from './results';
import { shapeEl } from './shapes';
import { sounds } from './sounds';

const FLY_MS = 240;
const DRAW_MS = 330;
const DRAW_GAP = 90;
const BURST_MS = 340;
const TAG_MS = 1700;
const SHAKE_MS = 950;
const WHY_MS = 2600;
/** The round board waits until the last card has been seen. */
const BOARD_MS = 1500;
const COACH = [
  { title: 'Match the card', text: 'Play a card of the same colour or with the same sign. Every colour has its own shape as well. Nothing fits? Draw one.' },
  { title: 'Eights always fit', text: 'Play an eight on anything and choose the colour that goes on. There is no other eight in the deck.' },
  { title: 'Call your last card', text: 'Two cards left? Press “Last card!” before you play. If you forget, the others can catch you, and you draw two.' },
];

const inside = (p: { x: number; y: number }, r: Rect) => p.x >= r.x && p.x <= r.x + r.w && p.y >= r.y && p.y <= r.y + r.h;
/** Same small mess every time. */
const jitter = (i: number) => Math.sin(i * 12.9898) * 0.5;
const cards = (n: number) => `${n} ${n === 1 ? 'card' : 'cards'}`;

interface Tag {
  seat: Seat;
  text: string;
  bg: string;
  fg: string;
  at: number;
}

export function createUI(ctx: UICtx<CEAction, CESettings>): GameUI<CEView> {
  let view: CEView | null = null;
  let viewer: Seat | null = null;
  let canAct = false;
  let hand: CECard[] = [];
  let keys: string[] = [];
  /** Cards that have just come, marked for a moment. */
  let news = new Set<string>();
  let newsUntil = 0;
  let slots: Slot[] = [];
  let armed = false;
  /** An eight waiting for its colour. */
  let picking: CECard | null = null;
  /** The card under the finger, or chosen with the arrow keys. */
  let hot = -1;
  let pressing = false;
  let sentAt = -1;
  /** The top of the played pile, with a number per card so each flies in once. */
  let stack: { id: number; card: CECard }[] = [];
  let serial = 0;
  let fromHand: Placed | null = null;
  let slapAt = -1e9;
  let slapInk: string[] = [];
  let tint: CardColor | null = null;
  let flights: { to: Seat; n: number; at: number }[] = [];
  let tags: Tag[] = [];
  let march: { from: number; to: number; at: number; ms: number; color: string } | null = null;
  let shake: { seat: Seat; at: number } | null = null;
  let boardAt = 0;
  let why: { text: string; until: number } | null = null;
  const calm = !!window.matchMedia?.('(prefers-reduced-motion: reduce)').matches;
  const motion = new Motion(calm ? 0 : FLY_MS);
  const timers = new Set<ReturnType<typeof setTimeout>>();

  let L: Layout | null = null;
  let Lkey = '';
  const seatOfMine = (): Seat => viewer ?? ctx.localSeats[0] ?? 0;
  const layoutFor = (w: number, ht: number): Layout => {
    const n = view?.names.length ?? 4;
    const key = `${w}|${ht}|${n}|${seatOfMine()}`;
    if (!L || key !== Lkey) {
      L = computeLayout(w, ht, n, seatOfMine());
      Lkey = key;
      placeOver(L);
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

  // ------------------------------------------------------------------ what may be done now

  const myTurn = (): boolean => !!view && canAct && view.phase === 'play' && view.turn === seatOfMine() && sentAt !== view.moves;
  const fits = (c: CECard): boolean => !!view && canPlayOnView(view, seatOfMine(), c);
  const legal = (): CECard[] => (myTurn() ? hand.filter(fits) : []);
  const mayCatch = (v: CEView): boolean => canAct && v.phase === 'play' && v.catchable !== null && v.catchable !== seatOfMine() && sentAt !== v.moves;
  /** Pass & play: the others around this device who may catch the one who has just played. */
  const watchers = (v: CEView): Seat[] => (!canAct && v.phase === 'play' && v.catchable !== null && ctx.localSeats.length > 1 ? ctx.localSeats.filter((s) => s !== v.catchable) : []);
  const mustCall = (): boolean => hand.length === 2 && legal().length > 0;
  /** What the next card has to match, in words. */
  const wanted = (v: CEView): string => {
    if (v.pendingDraw > 0) return v.pendingKind === 'draw2' ? 'a +2' : 'an eight +4';
    if (v.currentColor === null) return 'any card';
    const color = COLOR_META[v.currentColor].name;
    const val = cardValue(v.discardTop);
    return isWild(v.discardTop) ? color : `${color} or ${signWord(val)}`;
  };

  // ------------------------------------------------------------------ drawing

  const face = (g: CanvasRenderingContext2D, c: CECard, p: Placed, o: CardOpts = {}) => drawCustomCard(g, `ep:${c}`, (k, w, ht) => paintFace(k, c, w, ht), p.x, p.y, p.w, { angle: p.angle, ...o });

  const drawTable = (g: CanvasRenderingContext2D, w: number, ht: number, now: number) => {
    const v = view;
    if (!v || w < 80 || ht < 80) return;
    const l = layoutFor(w, ht);
    drawWay(g, l, v.dir);
    drawSign(g, v, l);
    drawPiles(g, v, l, now);
    if (march) {
      const t = (now - march.at) / march.ms;
      if (t >= 1) march = null;
      else if (t >= 0) drawMarch(g, l, march.from, march.to, t, march.color);
    }
    drawPlates(g, v, l, now);
    drawHand(g, v, l, now);
    drawFlights(g, l, now);
    drawTags(g, l, w, now);
    if (why && now >= why.until) why = null;
    const loud = !!why || myTurn() || mayCatch(v);
    drawHint(g, why?.text ?? hint(v), l.hint, Math.max(13.5, Math.min(19, 15 * l.u)), loud ? C.ink : C.dim);
    motion.endFrame();
    const left = Math.max(
      motion.remaining(now),
      slapAt + FLY_MS + BURST_MS - now,
      why ? why.until - now : 0,
      newsUntil - now,
      march ? march.at + march.ms - now : 0,
      shake && !calm ? shake.at + SHAKE_MS - now : 0,
      ...tags.map((t) => t.at + TAG_MS - now),
      ...flights.map((f) => f.at + DRAW_MS + f.n * DRAW_GAP - now),
    );
    // Standing tags do not need a new picture every frame.
    if (left > 0) table.pc.animate(left + 20);
  };

  /** Top line: the colour in play as a word and a shape, and the sign that fits as well. */
  function drawSign(g: CanvasRenderingContext2D, v: CEView, l: Layout) {
    const size = 14.5;
    const y = l.info.h / 2;
    const c = v.currentColor;
    const mid = l.info.x + l.info.w / 2;
    if (v.phase !== 'play') return label(g, v.phase === 'over' ? 'The parade is over' : `Round ${v.round} is over`, mid, y, size, { color: C.paper });
    const parts = v.pendingDraw > 0 ? `Answer with ${wanted(v)}, or draw ${v.pendingDraw}` : c === null ? 'Any card fits' : 'Match';
    const text = v.pendingDraw > 0 || c === null ? '' : wanted(v);
    const a = measure(g, parts, size);
    const b = text ? measure(g, text, size) : 0;
    const s = 15;
    const all = a + (text ? 8 + s + 7 + b : 0);
    let x = mid - all / 2;
    label(g, parts, x, y, size, { align: 'left', color: C.paper, max: l.info.w });
    if (!text || !c) return;
    x += a + 8;
    drawShape(g, c, x + s / 2, y, s);
    label(g, text, x + s + 7, y, size, { align: 'left', color: C.paper });
  }

  function drawPiles(g: CanvasRenderingContext2D, v: CEView, l: Layout, now: number) {
    const w = l.pileW;
    const ch = w * CARD_RATIO;
    // The colour in play, printed large behind the piles.
    if (v.currentColor) {
      g.save();
      g.globalAlpha = 0.3;
      drawShape(g, v.currentColor, l.pile.x, l.pile.y, Math.min(ch * 1.42, l.stage.h * 1.08));
      g.restore();
    }
    const mayDraw = myTurn() && !v.drew && !picking;
    const push = mayDraw && !legal().length;
    if (v.drawCount > 0) {
      const layers = Math.min(4, Math.ceil(v.drawCount / 20));
      for (let i = 0; i < layers; i++) drawCard(g, null, l.deck.x - i * 1.4, l.deck.y - i * 1.8, w, { shadow: i === 0, highlight: i === layers - 1 && push ? C.amber : null });
    } else {
      g.strokeStyle = C.ink;
      g.setLineDash([6, 5]);
      g.lineWidth = 2;
      g.strokeRect(l.deck.x - w / 2, l.deck.y - ch / 2, w, ch);
      g.setLineDash([]);
      label(g, v.pile.length > 1 ? 'Shuffle' : 'Empty', l.deck.x, l.deck.y, w * 0.2, { color: C.dim });
    }
    const size = Math.max(11.5, w * 0.17);
    const text = String(v.drawCount);
    const tw = measure(g, text, size) + size;
    g.fillStyle = C.white;
    g.fillRect(l.deck.x - tw / 2, l.deck.y + ch / 2 - size * 1.7, tw, size * 1.35);
    label(g, text, l.deck.x, l.deck.y + ch / 2 - size * 1.02, size);

    const show = stack.slice(-Math.min(4, v.pile.length));
    show.forEach((c, i) => {
      const top = i === show.length - 1;
      const goal: Placed = { x: l.pile.x + jitter(c.id) * w * 0.12, y: l.pile.y + jitter(c.id + 31) * w * 0.1, angle: jitter(c.id + 77) * 0.32, w };
      const p = motion.at(`p${c.id}`, goal, now);
      const t = calm ? 1 : (now - slapAt) / FLY_MS;
      const grow = top && t >= 0 && t < 1 ? 1 + 0.34 * Math.sin(Math.PI * Math.min(1, t * 1.05)) : 1;
      if (top && t >= 1 && now - slapAt - FLY_MS < BURST_MS && !calm) drawBurst(g, goal.x, goal.y, w * 0.72, (now - slapAt - FLY_MS) / BURST_MS, slapInk);
      if (grow === 1) face(g, c.card, p);
      else {
        // Scaled as a picture, so the flight does not fill the card cache with sizes.
        g.save();
        g.translate(p.x, p.y);
        g.scale((grow * p.w) / w, (grow * p.w) / w);
        face(g, c.card, { x: 0, y: 0, angle: p.angle, w });
        g.restore();
      }
    });
  }

  function drawPlates(g: CanvasRenderingContext2D, v: CEView, l: Layout, now: number) {
    v.names.forEach((name, s) => {
      const r = l.plates[s]!;
      const n = v.hands[s]!;
      const count = typeof n === 'number' ? n : n.length;
      const t = shake && shake.seat === s && !calm ? (now - shake.at) / SHAKE_MS : 1;
      const dx = t >= 0 && t < 1 ? Math.sin(t * 58) * 5 * (1 - t) : 0;
      drawPlate(g, { ...r, x: r.x + dx }, {
        name,
        cards: count,
        score: v.settings.scoring === '500' ? `${v.scores[s]} pts` : '',
        color: seatColor(s),
        turn: v.phase === 'play' && v.turn === s,
        last: v.phase === 'play' && count === 1 && v.catchable !== s,
        won: v.phase !== 'play' && v.roundWinner === s,
      });
    });
  }

  function drawFlights(g: CanvasRenderingContext2D, l: Layout, now: number) {
    flights = flights.filter((f) => now < f.at + DRAW_MS + f.n * DRAW_GAP);
    for (const f of flights) {
      const r = l.plates[f.to]!;
      for (let i = 0; i < Math.min(f.n, 10); i++) {
        const t = (now - f.at - i * DRAW_GAP) / DRAW_MS;
        if (t <= 0 || t >= 1) continue;
        const e = t * t * (3 - 2 * t);
        const k = 1 - 0.55 * e;
        g.save();
        g.translate(l.deck.x + (r.x + r.w / 2 - l.deck.x) * e, l.deck.y + (r.y + r.h / 2 - l.deck.y) * e);
        g.rotate(e * 0.5);
        g.scale(k, k);
        drawCard(g, null, 0, 0, l.pileW);
        g.restore();
      }
    }
  }

  function drawTags(g: CanvasRenderingContext2D, l: Layout, w: number, now: number) {
    tags = tags.filter((t) => now < t.at + TAG_MS);
    for (const t of tags) {
      const age = now - t.at;
      if (age < 0) continue;
      const r = l.plates[t.seat]!;
      const size = 14 * Math.min(1.25, l.u);
      const tw = measure(g, t.text, size, true) + size * 1.1;
      // At the right end, so the number of cards stays readable.
      const x = Math.max(tw / 2 + 4, Math.min(w - tw / 2 - 4, r.x + r.w - tw / 2 + 5));
      const grow = calm || age > 160 ? 1 : 1.7 - 0.7 * (age / 160);
      drawTag(g, t.text, x, r.y + r.h * 0.92, size, t.bg, t.fg, { grow });
    }
  }

  function drawHand(g: CanvasRenderingContext2D, v: CEView, l: Layout, now: number) {
    slots = handSlots(l, hand.length);
    const mine = myTurn();
    // While everybody may look at the screen, my cards are turned over.
    const hidden = watchers(v).length > 0;
    const marked = now < newsUntil;
    hand.forEach((c, i) => {
      const s = slots[i]!;
      const ok = mine && fits(c);
      const up = i === hot || (picking === c && hand.indexOf(c) === i) || (v.drew && mine && c === v.drawnCard && hand.lastIndexOf(c) === i);
      const y = s.y - (up ? l.lift : ok ? l.lift * 0.42 : 0);
      const p = motion.at(`${seatOfMine()}:${v.round}:${keys[i]}`, { x: s.x, y, angle: 0, w: s.w }, now, up || ok ? 110 : FLY_MS);
      if (hidden) return drawCard(g, null, p.x, p.y, p.w);
      face(g, c, p, { highlight: up && ok ? C.ink : marked && news.has(keys[i]!) ? C.amber : null });
      if (mine && !ok) {
        // Washed out like a poor print: cannot be played now.
        roundRect(g, p.x - p.w / 2, p.y - (p.w * CARD_RATIO) / 2, p.w, p.w * CARD_RATIO, p.w * 0.09);
        g.fillStyle = 'rgba(255,246,224,.58)';
        g.fill();
      }
    });
    if (!hand.length && v.phase === 'play') label(g, 'No cards left', l.hand.x + l.hand.w / 2, l.hand.y + l.hand.h / 2, 16 * l.u, { color: C.dim });
  }

  function hint(v: CEView): string {
    const me = seatOfMine();
    const e = v.last;
    if (v.phase !== 'play') return v.roundWinner === me ? (v.phase === 'over' ? 'You are out of cards: you win!' : 'You are out of cards!') : `${v.names[v.roundWinner ?? 0]} is out of cards`;
    if (watchers(v).length) return `${v.names[v.catchable!]} did not call the last card! Who noticed?`;
    if (picking) return 'Which colour goes on?';
    if (myTurn()) {
      if (mayCatch(v)) return `${v.names[v.catchable!]} did not call the last card!`;
      if (v.drew && v.drawnCard) return fits(v.drawnCard) ? `You drew ${cardName(v.drawnCard)}. Play it?` : `You drew ${cardName(v.drawnCard)}. It does not fit`;
      if (v.pendingDraw > 0) return legal().length ? `Answer with ${wanted(v)}, or draw ${v.pendingDraw}` : `Nothing to answer with: draw ${v.pendingDraw}`;
      if (!legal().length) return 'Nothing fits: draw a card';
      if (hand.length === 2) return armed ? 'Called! Now play a card' : 'Two left: call your last card, then play';
      return v.currentColor === null ? 'Your turn: any card fits' : `Your turn: play ${wanted(v)}`;
    }
    if (mayCatch(v)) return `${v.names[v.catchable!]} did not call the last card!`;
    if (v.catchable === me) return 'You did not call your last card…';
    if (e?.t === 'play' && e.penalty?.seat === me) return `You draw ${e.penalty.count} and miss a turn`;
    if (e?.t === 'play' && e.skipped === me && v.turn !== me) return 'You are skipped';
    if (e?.t === 'flip' && e.affected === me && v.turn !== me) return e.drew ? `You draw ${e.drew} and miss a turn` : 'You are skipped';
    if (e?.t === 'catch' && e.target === me) return `Caught! ${cards(e.count)} more for you`;
    return v.turn === me ? 'Your turn' : `${v.names[v.turn]}’s turn`;
  }

  // ------------------------------------------------------------------ table, touch and buttons

  const table = new CardTable(ctx.mount, drawTable, { skin: SKIN, drawStatic: (g, w, ht) => w >= 80 && ht >= 80 && paintStreet(g, w, ht, layoutFor(w, ht)) });
  const box = table.pc.box;
  box.classList.add('ep-street');
  const picker = h('div', { class: 'ep-pick', attrs: { hidden: '', role: 'group', 'aria-label': 'Choose the colour' } });
  const board = h('div', { class: 'ep-board', attrs: { hidden: '' } });
  box.append(picker, board);
  Promise.all([document.fonts?.load(`400 24px ${TITLE}`), document.fonts?.load(`600 14px ${UI}`)]).then(
    () => table.pc.redraw(),
    () => undefined,
  );
  const coach = createCoach(box, 'cg.crazy-eights.coach', COACH);
  box.append(h('button', { class: 'ep-tips', text: '?', attrs: { type: 'button', 'aria-label': 'Show the tips', title: 'Tips' }, on: { click: coach.show } }));

  function placeOver(l: Layout) {
    // The picker covers the piles only: never the hand or a name.
    const s = l.stage;
    picker.style.cssText = `left:${s.x}px;top:${s.y}px;width:${s.w}px;height:${s.h}px`;
  }

  const refresh = () => {
    updateBar();
    table.pc.redraw();
  };
  const refuse = (text: string) => {
    why = { text, until: performance.now() + WHY_MS };
    sounds.no();
    refresh();
  };
  const send = (a: CEAction) => {
    if (!view) return;
    sentAt = view.moves;
    hot = -1;
    setPicking(null);
    ctx.act(a);
    // Refused or lost on the way: let the player try again.
    const at = view?.moves;
    later(2500, () => {
      if (view?.moves === at && sentAt === at) {
        sentAt = -1;
        refresh();
      }
    });
  };
  const setPicking = (c: CECard | null) => {
    picking = c;
    picker.hidden = !c;
    if (!c) return;
    const left = hand.slice();
    left.splice(left.indexOf(c), 1);
    picker.replaceChildren(
      ...COLORS.map((x) => {
        const n = left.filter((y) => cardColor(y) === x).length;
        const b = h('button', { class: 'ep-ink', attrs: { type: 'button' }, on: { click: () => choose(x) } }, shapeEl(x, COLOR_META[x].ink), h('b', { text: COLOR_META[x].name }), h('small', { text: n ? `you have ${n}` : 'you have none' }));
        b.style.background = COLOR_META[x].hex;
        b.style.color = COLOR_META[x].ink;
        return b;
      }),
    );
  };
  const choose = (color: CardColor) => {
    if (picking && myTurn()) playNow(picking, color);
  };
  const playNow = (card: CECard, color?: CardColor) => {
    const i = v0Index(card);
    const s = slots[i];
    fromHand = s ? { x: s.x, y: s.y - (L?.lift ?? 0), angle: 0, w: s.w } : null;
    send({ t: 'play', card, ...(color ? { color } : {}), ...(hand.length === 2 && armed ? { call: true } : {}) });
  };
  const v0Index = (card: CECard) => (hot >= 0 && hand[hot] === card ? hot : hand.indexOf(card));
  const whyNot = (v: CEView, c: CECard): string => {
    if (v.phase !== 'play') return 'The round is over';
    if (v.turn !== seatOfMine() || !canAct) return `It is ${v.names[v.turn]}’s turn`;
    if (v.drew) return 'Only the card you have just drawn may be played now';
    if (v.pendingDraw > 0) return `Only ${wanted(v)} helps now, or draw ${v.pendingDraw}`;
    if (c === 'W4') return `The eight +4 is only allowed when you have no ${COLOR_META[v.currentColor!].name}`;
    return `${cardName(c)} does not fit: ${wanted(v)}, or an eight`;
  };
  const tapCard = (i: number) => {
    const v = view!;
    const c = hand[i];
    if (!c || sentAt === v.moves) return;
    why = null;
    if (!myTurn() || !fits(c)) {
      setPicking(null);
      return refuse(whyNot(v, c));
    }
    if (isWild(c)) {
      sounds.pick();
      setPicking(picking === c ? null : c);
      return refresh();
    }
    playNow(c);
  };
  const drawOne = () => {
    if (myTurn() && !view!.drew) send({ t: 'draw' });
  };
  const keep = () => {
    if (myTurn() && view!.drew) send({ t: 'pass' });
  };
  const arm = () => {
    if (!mustCall()) return;
    armed = !armed;
    if (armed) sounds.call();
    refresh();
  };
  const catchIt = () => {
    const v = view;
    if (v && mayCatch(v)) send({ t: 'catch', target: v.catchable! });
  };
  const next = () => {
    if (view?.phase === 'roundOver' && canAct && performance.now() >= boardAt) ctx.act({ t: 'next' });
  };

  function updateBar() {
    table.bar.set(buttons());
    for (const b of table.bar.el.querySelectorAll('button')) {
      const t = b.textContent ?? '';
      b.classList.toggle('ep-last', t.startsWith('Last card'));
      b.classList.toggle('ep-called', t.startsWith('Last card called'));
      b.classList.toggle('ep-catch', t.startsWith('Catch') || t.endsWith('catches!'));
    }
  }

  function buttons(): BarButton[] {
    const v = view;
    if (!v || v.phase === 'over') return [];
    if (v.phase === 'roundOver') return canAct && performance.now() >= boardAt ? [{ label: 'Next round', primary: true, hint: 'Enter', onClick: next }] : [];
    const who = watchers(v);
    if (who.length) return who.map((s) => ({ label: `${v.names[s]} catches!`, danger: true, onClick: () => ctx.actAs(s, { t: 'catch', target: v.catchable! }) }));
    const out: BarButton[] = [];
    if (mayCatch(v)) out.push({ label: myTurn() ? 'Catch!' : `Catch ${v.names[v.catchable!]}!`, danger: true, hint: 'C', onClick: catchIt });
    if (!myTurn()) return out;
    if (picking) return [...out, { label: 'Another card', hint: 'Esc', onClick: () => { setPicking(null); refresh(); } }];
    const can = legal();
    const call: BarButton[] = mustCall() ? [{ label: armed ? 'Last card called' : 'Last card!', danger: !armed, hint: 'L', onClick: arm }] : [];
    if (v.drew) {
      out.push({ label: 'Keep it', primary: !can.length, hint: 'K', onClick: keep }, ...call);
      if (can.length) out.push({ label: 'Play it', primary: true, hint: 'Enter', onClick: () => tapCard(hand.lastIndexOf(v.drawnCard!)) });
      return out;
    }
    out.push(...call, { label: v.pendingDraw > 0 ? `Draw ${v.pendingDraw}` : 'Draw a card', primary: !can.length, hint: 'D', onClick: drawOne });
    return out;
  }

  const slotUnder = (p: { x: number; y: number }): number => {
    for (let i = slots.length - 1; i >= 0; i--) {
      const s = slots[i]!;
      const ch = s.w * CARD_RATIO;
      if (Math.abs(p.x - s.x) <= s.w / 2 + 2 && p.y >= s.y - ch / 2 - (L?.lift ?? 0) && p.y <= s.y + ch / 2 + 8) return i;
    }
    return -1;
  };
  const overDeck = (p: { x: number; y: number }): boolean => {
    if (!L) return false;
    const ch = L.pileW * CARD_RATIO;
    return inside(p, { x: L.deck.x - L.pileW / 2 - 6, y: L.deck.y - ch / 2 - 6, w: L.pileW + 12, h: ch + 12 });
  };
  const setHot = (i: number) => {
    if (i === hot) return;
    hot = i;
    table.pc.redraw();
  };
  const canvas = table.pc.canvas;
  // The card under the finger comes up; letting go plays it, sliding off the hand does not.
  const onDown = (e: PointerEvent) => {
    if (!view || view.phase !== 'play') return;
    const p = table.pc.point(e);
    const i = slotUnder(p);
    if (i >= 0) {
      pressing = true;
      setHot(i);
      try {
        canvas.setPointerCapture(e.pointerId);
      } catch {
        /* a made-up event in tests */
      }
    } else if (overDeck(p) && !picking) {
      if (myTurn()) drawOne();
    } else if (picking) {
      setPicking(null);
      refresh();
    }
  };
  const onMove = (e: PointerEvent) => {
    if (!view) return;
    const p = table.pc.point(e);
    if (pressing) return setHot(slotUnder(p));
    if (e.pointerType !== 'mouse') return;
    const i = view.phase === 'play' ? slotUnder(p) : -1;
    const ok = i >= 0 && myTurn() && fits(hand[i]!);
    setHot(ok ? i : -1);
    canvas.style.cursor = ok || (myTurn() && !view.drew && overDeck(p)) ? 'pointer' : '';
  };
  const onUp = (e: PointerEvent) => {
    if (!pressing) return;
    pressing = false;
    const i = slotUnder(table.pc.point(e));
    if (i >= 0) tapCard(i);
    setHot(-1);
  };
  const onCancel = () => {
    pressing = false;
    setHot(-1);
  };
  canvas.addEventListener('pointerdown', onDown);
  canvas.addEventListener('pointermove', onMove);
  canvas.addEventListener('pointerup', onUp);
  canvas.addEventListener('pointercancel', onCancel);
  canvas.addEventListener('pointerleave', () => !pressing && setHot(-1));

  const onKey = (e: KeyboardEvent) => {
    const v = view;
    if (!v || v.phase === 'over' || !coach.el.hidden || box.offsetParent === null || document.querySelector('.modal')) return;
    const tag = (e.target as HTMLElement | null)?.tagName;
    if (tag === 'INPUT' || tag === 'TEXTAREA' || tag === 'SELECT' || e.ctrlKey || e.metaKey || e.altKey) return;
    const k = e.key.toLowerCase();
    if (k === 'enter') {
      if (tag === 'BUTTON') return;
      if (v.phase === 'roundOver') next();
      else if (hot >= 0) tapCard(hot);
      else if (myTurn() && v.drew) (fits(v.drawnCard!) ? tapCard(hand.lastIndexOf(v.drawnCard!)) : keep());
      else if (!myTurn() && sentAt < 0) return;
    } else if (k === 'escape' && picking) {
      setPicking(null);
      refresh();
    } else if (k === 'c' && mayCatch(v)) catchIt();
    else if (!myTurn()) return;
    else if (picking && '1234'.includes(k)) choose(COLORS[Number(k) - 1]!);
    else if (k === 'd') drawOne();
    else if (k === 'k') keep();
    else if (k === 'l') arm();
    else if (k === 'arrowright' || k === 'arrowleft') {
      const can = hand.map((c, i) => (fits(c) ? i : -1)).filter((i) => i >= 0);
      if (!can.length) return;
      const step = k === 'arrowright' ? 1 : -1;
      const at = can.indexOf(hot);
      setHot(can[at < 0 ? (step > 0 ? 0 : can.length - 1) : (at + step + can.length) % can.length]!);
    } else return;
    e.preventDefault();
    // Online, Enter also opens the chat; not when it has just played a card.
    e.stopImmediatePropagation();
  };
  window.addEventListener('keydown', onKey, true);

  // ------------------------------------------------------------------ what changed since the last view

  const setTint = (c: CardColor | null) => {
    tint = c;
    box.dataset.ink = c ?? 'none';
  };
  const restack = (v: CEView) => {
    stack = v.pile.slice(-4).map((card) => ({ id: ++serial, card }));
  };
  const tagOn = (seat: Seat, text: string, bg: string, fg: string, at: number) => tags.push({ seat, text, bg, fg, at });
  /** Arrows from one seat to another, the way the turn goes; the same seat means once all the way round. */
  const marchTo = (v: CEView, from: Seat, to: Seat, at: number, color: string) => {
    if (calm || !L) return;
    const a = L.stops[from]!;
    const b = L.stops[to]!;
    const far = ((((b - a) * v.dir) % 1) + 1) % 1 || 1;
    march = { from: a, to: a + far * v.dir, at, ms: 650 + 650 * far, color };
  };
  const drew = (seat: Seat, n: number, at: number) => {
    if (n <= 0) return;
    if (seat !== seatOfMine() && !calm) flights.push({ to: seat, n, at });
    later(at - performance.now(), () => sounds.draw(n));
  };

  const animateChange = (p: CEView | null, v: CEView, moved: boolean) => {
    const now = performance.now();
    if (p && p.moves === v.moves && p.round === v.round) return;
    if (!p || v.moves < p.moves || v.round !== p.round) {
      // First look, next round or a rematch.
      restack(v);
      setTint(v.currentColor);
      flights = [];
      tags = [];
      march = shake = null;
      slapAt = -1e9;
      if (!p || !moved) sounds.deal();
      if (v.last?.t === 'flip' && v.last.affected !== undefined) tagOn(v.last.affected, v.last.drew ? `+${v.last.drew}` : cardValue(v.last.card) === 'D' ? '+2' : 'SKIPPED', C.amber, C.ink, now + 500);
      return;
    }
    const e = v.last;
    if (!e) return;
    const land = now + (calm ? 0 : FLY_MS);
    if (e.t === 'play') {
      tags = tags.filter((t) => t.seat !== e.seat);
      if (v.moves - p.moves > 1) restack(v);
      else {
        stack = [...stack.slice(-3), { id: ++serial, card: e.card }];
        const r = L?.plates[e.seat];
        const mine = e.seat === seatOfMine() && !moved;
        if (L && r) motion.from(`p${serial}`, mine && fromHand ? fromHand : { x: r.x + r.w / 2, y: r.y + r.h / 2, angle: 0.4, w: L.pileW * 0.5 });
      }
      slapAt = now;
      const wild = isWild(e.card);
      slapInk = wild ? COLORS.map((c) => COLOR_META[c].hex) : [COLOR_META[e.color].hex, C.ink];
      later(land - now, () => {
        sounds.stamp(cardValue(e.card) > '9' || wild);
        if (wild) sounds.eight();
        setTint(v.currentColor);
      });
      const val = cardValue(e.card);
      const hex = COLOR_META[e.color].hex;
      if (val === 'R' && v.names.length > 2) {
        marchTo(v, e.seat, e.seat, land, hex);
        later(land - now, sounds.reverse);
      } else if (e.skipped !== undefined) {
        marchTo(v, e.seat, v.turn, land, hex);
        tagOn(e.skipped, 'SKIPPED', C.amber, C.ink, land + 150);
        later(land - now, sounds.skip);
      } else if (e.penalty) {
        marchTo(v, e.seat, e.penalty.seat, land, hex);
        tagOn(e.penalty.seat, `+${e.penalty.count}`, C.coral, C.white, land + 350);
        drew(e.penalty.seat, e.penalty.count, land + 250);
      } else if (v.pendingDraw > 0) {
        marchTo(v, e.seat, v.turn, land, hex);
        tagOn(v.turn, `+${v.pendingDraw}?`, C.coral, C.white, land + 250);
      }
      if (e.calledLast) {
        shake = { seat: e.seat, at: land };
        later(land - now + 80, sounds.roll);
      }
    } else if (e.t === 'draw') {
      drew(e.seat, e.count, now);
      if (e.stacked) tagOn(e.seat, `+${e.count}`, C.coral, C.white, now + 200);
      if (v.pile.length < p.pile.length) restack(v);
    } else if (e.t === 'catch') {
      drew(e.target, e.count, now + 250);
      tagOn(e.target, `CAUGHT +${e.count}`, C.coral, C.white, now);
      shake = { seat: e.target, at: now };
      sounds.caught();
    }
    if (v.phase !== 'play') {
      boardAt = land + (calm ? 600 : BOARD_MS);
      later(land - now, sounds.finish);
      if (v.phase === 'roundOver') later(boardAt - now + 10, showBoard);
    }
    fromHand = null;
  };

  /** Round over: everybody's cards, on top of the street. */
  const showBoard = () => {
    const v = view;
    if (!v || v.phase !== 'roundOver') return;
    board.replaceChildren(h('h3', { text: `${v.names[v.roundWinner!]} wins round ${v.round}` }), h('p', { text: endReason(v) }), leftovers(v, v.names, ctx.localSeats.length === 1 ? ctx.localSeats[0]! : null));
    board.hidden = false;
    refresh();
  };

  return {
    update(v, who, act) {
      // At the end the screen stays with whoever held the device.
      const seat = who ?? viewer;
      const moved = seat !== viewer;
      const prev = view;
      viewer = seat;
      if (moved) L = null;
      const h0 = v.hands[seatOfMine()];
      const mine = Array.isArray(h0) ? sortHand(h0) : [];
      const ks = keysFor(mine);
      const fresh = moved || !prev || prev.moves !== v.moves || prev.round !== v.round;
      if (box.clientWidth >= 80 && box.clientHeight >= 80) {
        view = v; // the layout needs the number of players
        layoutFor(box.clientWidth, box.clientHeight);
      }
      animateChange(prev, v, moved);
      if (fresh) {
        const had = new Set(keys);
        const came = moved || !prev || prev.round !== v.round || v.moves < prev.moves ? [] : ks.filter((k) => !had.has(k));
        if (came.length && L) {
          const wait = v.last?.t === 'play' ? FLY_MS + 250 : 0;
          came.forEach((k, i) => motion.from(`${seatOfMine()}:${v.round}:${k}`, { ...L!.deck, angle: 0, w: L!.pileW }, calm ? 0 : wait + i * DRAW_GAP));
          news = new Set(came);
          newsUntil = performance.now() + wait + 2200;
        }
        why = null;
        hot = -1;
        pressing = false;
        sentAt = -1;
        setPicking(null);
        if (mine.length !== 2 || moved) armed = false;
      }
      view = v;
      hand = mine;
      keys = ks;
      canAct = act;
      // Taps are checked against this hand, also before it has been painted.
      if (L) slots = handSlots(L, hand.length);
      if (v.turn !== seatOfMine()) armed = false;
      if (v.phase !== 'roundOver') board.hidden = true;
      else if (performance.now() >= boardAt && board.hidden) showBoard();
      if (moved) table.pc.invalidateStatic();
      if (performance.now() > slapAt + FLY_MS) {
        if (tint !== v.currentColor) setTint(v.currentColor);
        if (stack[stack.length - 1]?.card !== v.discardTop) restack(v);
      }
      refresh();
    },
    destroy() {
      for (const t of timers) clearTimeout(t);
      window.removeEventListener('keydown', onKey, true);
      table.destroy();
    },
  };
}

/** The sign on a card as part of a sentence. */
function signWord(v: string): string {
  return v === 'S' ? 'a skip' : v === 'R' ? 'a reverse' : v === 'D' ? 'a +2' : `a ${v}`;
}
