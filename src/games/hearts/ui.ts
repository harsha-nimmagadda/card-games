/** Thorn Queen: the Hearts album page. Layout in layout.ts, artwork in art.ts. */
import { Motion } from '../../cards/anim';
import { seatColor } from '../../cards/colors';
import { CardTable, type BarButton } from '../../cards/controls';
import { cardLabel, sortHand, suitOf, type Card, type Suit } from '../../cards/deck';
import { hitCard, type Placed } from '../../cards/layout';
import { CARD_RATIO, drawCustomCard, type CardOpts } from '../../cards/render';
import { createCoach } from '../../ui/coach';
import { h } from '../../ui/dom';
import type { GameUI, Seat, UICtx } from '../types';
import { C, drawArrow, drawBloom, drawPetals, drawPlace, drawSeat, drawSlip, HUD, label, measure, paintAlbum, paintFace, SKIN, TITLE } from './art';
import { legalPlays, passTarget, whyNot, type HeartsAction, type HeartsSettings, type HeartsView } from './engine';
import { computeLayout, handStep, pagesLayout, passSpots, trickSpot, type Layout, type Rect } from './layout';
import { sounds } from './sounds';

const FLY_MS = 280;
const DEAL_GAP = 45;
/** The finished trick lies still this long, then goes to the page of whoever took it. */
const SWEEP_AT = 850;
const SWEEP_MS = 380;
const POP_MS = 450;
const DUSK_MS = 1300;
const WHY_MS = 2600;
const BLOOM_MS = 1700;
const PETAL_GAP = 70;
const COACH = [
  { title: 'Leave the roses alone', text: 'Every heart you take is 1 point and the queen of spades is 13. The lowest score wins.' },
  { title: 'Follow the suit', text: 'Play a card of the suit that was led if you have one. The highest card of that suit takes all four cards, and leads the next trick.' },
  { title: 'Or take them all', text: 'Shooting the moon: take all 13 hearts and the queen in one hand, and everyone else gets 26 points instead of you.' },
];
const SUIT_NAME: Record<Suit, string> = { S: 'spade', H: 'heart', D: 'diamond', C: 'club' };

const inside = (p: { x: number; y: number }, r: Rect) => p.x >= r.x && p.x <= r.x + r.w && p.y >= r.y && p.y <= r.y + r.h;
const mid = (r: Rect, w: number): Placed => ({ x: r.x + r.w / 2, y: r.y + r.h / 2, angle: 0, w });

export function createUI(ctx: UICtx<HeartsAction, HeartsSettings>): GameUI<HeartsView> {
  let view: HeartsView | null = null;
  let viewer: Seat | null = null;
  let canAct = false;
  let toPass: Card[] = [];
  /** The raised card. */
  let pick: Card | null = null;
  let showLast = false;
  let hand: Card[] = [];
  let handAt: (Placed & { card: Card })[] = [];
  let dealStart = -1e9;
  let trickAt = -1e9;
  let popped: { seat: Seat; at: number } | null = null;
  let duskAt = -1e9;
  let pagesAt = -1e9;
  let why: { text: string; until: number } | null = null;
  const calm = !!window.matchMedia?.('(prefers-reduced-motion: reduce)').matches;
  const motion = new Motion(calm ? 0 : FLY_MS);
  const timers = new Set<ReturnType<typeof setTimeout>>();

  let L: Layout | null = null;
  let Lkey = '';
  const seatOfMine = (): Seat => viewer ?? ctx.localSeats[0] ?? 0;
  const layoutFor = (w: number, ht: number): Layout => {
    const key = `${w}|${ht}|${seatOfMine()}`;
    if (!L || key !== Lkey) {
      L = computeLayout(w, ht, seatOfMine());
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
  const onPages = (v: HeartsView | null) => !!v && (v.phase === 'handOver' || v.phase === 'over');
  const mayPlay = (): boolean => !!view && canAct && view.turn === seatOfMine() && (view.phase === 'play' || (view.phase === 'trickDone' && hand.length > 0));
  const mayPass = (): boolean => !!view && canAct && view.phase === 'pass' && !view.passReady[seatOfMine()];
  /** What lies on the table for the next card: nothing once the trick is complete. */
  const open = (v: HeartsView) => (v.phase === 'trickDone' ? { trick: [], num: v.trickNum + 1 } : { trick: v.trick, num: v.trickNum });
  const legalNow = (v: HeartsView): Card[] => {
    const t = open(v);
    return legalPlays(hand, t.trick, t.num, v.heartsBroken, v.settings);
  };

  // ------------------------------------------------------------------ drawing

  const face = (g: CanvasRenderingContext2D, c: Card, p: Placed, o: CardOpts = {}, pale = false) =>
    drawCustomCard(g, pale ? `pale${c}` : c, (k, w, ht) => paintFace(k, c, w, ht, pale), p.x, p.y, p.w, { angle: p.angle, ...o });

  const drawTable = (g: CanvasRenderingContext2D, w: number, ht: number, now: number) => {
    const v = view;
    if (!v || w < 80 || ht < 80) return;
    const l = layoutFor(w, ht);
    const heartsText = v.heartsBroken ? 'Hearts are broken' : 'Hearts not broken yet';
    const parts = onPages(v) || v.phase === 'pass' ? [[`Hand ${v.handNum + 1}`, `Ends at ${v.settings.target} points`]] : [[`Hand ${v.handNum + 1}`, `Trick ${v.trickNum + 1} of 13`, heartsText, `Ends at ${v.settings.target}`], [`Hand ${v.handNum + 1}`, `Trick ${v.trickNum + 1} of 13`, heartsText]];
    const lines = parts.map((p) => p.join('  ·  '));
    label(g, lines.find((t) => measure(g, t, 14) <= l.info.w) ?? lines[lines.length - 1]!, w / 2, l.info.h / 2, 14, { color: C.page, max: l.info.w });
    if (onPages(v)) drawPages(g, v, w, ht, now);
    else drawPlay(g, v, l, now);
    if (!calm && now < duskAt + DUSK_MS && !onPages(v)) {
      g.fillStyle = `rgba(42,26,46,${(0.34 * (1 - (now - duskAt) / DUSK_MS)).toFixed(3)})`;
      g.fillRect(0, 0, w, ht);
    }
    motion.endFrame();
    const left = Math.max(
      motion.remaining(now),
      why ? why.until - now : 0,
      calm ? 0 : Math.max(duskAt + DUSK_MS - now, popped ? popped.at + POP_MS - now : 0, onPages(v) ? pagesAt + BLOOM_MS - now : 0),
    );
    if (left > 0) table.pc.animate(left + 20);
  };

  function drawPlay(g: CanvasRenderingContext2D, v: HeartsView, l: Layout, now: number) {
    const u = l.u;
    const me = seatOfMine();
    const passing = v.phase === 'pass';
    const target = passing ? passTarget(me, v.passDir) : -1;
    const swept = v.phase === 'trickDone' && now >= trickAt + SWEEP_AT;
    const landed = v.phase === 'trickDone' && now >= trickAt + SWEEP_AT + (calm ? 0 : SWEEP_MS);

    // ---- names, scores and petals
    v.names.forEach((name, s) => {
      // Points of the finished trick count once its cards have arrived.
      const wait = v.phase === 'trickDone' && !landed && v.turn === s;
      const hearts = v.heartsTaken[s]! - (wait ? v.trick.filter((p) => suitOf(p.card) === 'H').length : 0);
      const queen = v.qsTakenBy === s && !(wait && v.trick.some((p) => p.card === 'QS'));
      drawSeat(g, l.plates[s]!, u, {
        name,
        score: v.scores[s]!,
        color: seatColor(s),
        turn: passing ? !v.passReady[s] && s === me : v.phase === 'play' && v.turn === s,
        note: passing ? (v.passReady[s] ? 'Has passed' : 'Choosing') : null,
        hearts,
        queen,
        pop: popped?.seat === s && !calm ? Math.max(0, 1 - (now - popped.at) / POP_MS) : 0,
        target: s === target,
      });
    });

    if (passing) drawPassing(g, v, l, target, now);
    else drawTrick(g, v, l, swept, now);

    // ---- what to do now
    const loud = mayPlay() || mayPass();
    if (why && now < why.until) {
      const size = Math.max(13, 14.5 * u);
      drawSlip(g, why.text, l.trick.x, l.compact ? l.hand.y - 2 : l.hint.y + l.hint.h / 2, size, l.compact ? l.hand.w : l.hint.w + 6, { bg: C.rose, fg: C.paper });
    } else {
      why = null;
      drawHint(g, hint(v, me), l, loud);
    }

    // ---- my cards
    const away = passing ? (v.myPassed ?? toPass) : [];
    const cards = hand.filter((c) => !away.includes(c));
    const n = cards.length;
    const step = handStep(l, n);
    const legal = mayPlay() ? new Set(legalNow(v)) : null;
    const news = !passing && v.trickNum === 0 && n === 13 && v.myReceived ? v.myReceived : [];
    const giver = [0, 1, 2, 3].find((s) => passTarget(s, v.passDir) === me)!;
    const deck: Placed = { x: l.trick.x, y: l.trick.y, angle: 0, w: l.trick.w };
    handAt = cards.map((c, i) => {
      const up = c === pick && !!legal;
      const goal: Placed = { x: l.hand.x + l.hand.w / 2 + (i - (n - 1) / 2) * step, y: l.hand.y + l.lift + (l.handW * CARD_RATIO) / 2 - (up ? l.lift : 0), angle: 0, w: l.handW };
      const key = `${v.handNum}m:${c}`;
      if (now < dealStart + 1500) motion.from(key, deck, Math.max(0, dealStart + i * DEAL_GAP - now));
      else if (news.includes(c)) motion.from(key, mid(l.plates[giver]!, l.handW * 0.6));
      const p = motion.at(key, goal, now, motion.last(key, now)?.x === goal.x ? 110 : undefined);
      if (p.x !== deck.x || p.y !== deck.y) face(g, c, p, { highlight: up ? C.rose : news.includes(c) ? C.gold : null }, !!legal && !legal.has(c));
      return { ...goal, card: c };
    });
  }

  function drawPassing(g: CanvasRenderingContext2D, v: HeartsView, l: Layout, target: Seat, now: number) {
    const spots = passSpots(l);
    const done = v.myPassed;
    const cards = done ?? toPass;
    const t = l.trick;
    const half = (t.w * CARD_RATIO) / 2;
    spots.forEach((s, i) => {
      drawPlace(g, s.x, s.y, t.w, !done && i === cards.length);
      const c = cards[i];
      if (c) face(g, c, motion.at(`${v.handNum}m:${c}`, { ...s, angle: 0, w: t.w }, now));
    });
    const plate = l.plates[target]!;
    const top = (l.trickBox.y + t.y - half) / 2;
    const size = Math.max(12.5, 14 * l.u);
    const text = `For ${v.names[target]}`;
    const tw = Math.min(t.dx * 2, measure(g, text, size));
    const ax = t.x - (tw + 30) / 2;
    label(g, text, ax + 34, top, size, { align: 'left', max: tw });
    drawArrow(g, ax + 10, top, 22, Math.atan2(plate.y + plate.h / 2 - top, plate.x + plate.w / 2 - ax - 10));
  }

  function drawTrick(g: CanvasRenderingContext2D, v: HeartsView, l: Layout, swept: boolean, now: number) {
    const me = seatOfMine();
    if (showLast && v.lastTrick) {
      for (const p of v.lastTrick.plays) face(g, p.card, { ...trickSpot(l, (p.seat - me + 4) % 4), angle: 0, w: l.trick.w }, { highlight: p.seat === v.lastTrick.winner ? C.gold : null });
      return;
    }
    if (swept && calm) return;
    const page = mid(l.plates[v.turn]!, l.trick.w * 0.3);
    v.trick.forEach((p) => {
      const key = `${v.handNum}t:${p.card}`;
      const home: Placed = { ...trickSpot(l, (p.seat - me + 4) % 4), angle: 0, w: l.trick.w };
      motion.handoff(`${v.handNum}m:${p.card}`, key, now);
      if (p.seat !== me) motion.from(key, mid(l.plates[p.seat]!, l.trick.w * 0.6));
      const at = motion.at(key, swept ? page : home, now, swept ? SWEEP_MS : undefined);
      if (swept && at.x === page.x && at.y === page.y) return;
      face(g, p.card, at, { highlight: v.phase === 'trickDone' && p.seat === v.turn && !swept ? C.gold : null });
    });
  }

  function hint(v: HeartsView, me: Seat): string {
    if (showLast && v.lastTrick) return `Last trick, taken by ${v.names[v.lastTrick.winner]}`;
    if (v.phase === 'pass') {
      if (mayPass()) return toPass.length === 3 ? 'Press Pass, or tap a card to take it back' : `Choose ${3 - toPass.length} ${toPass.length ? 'more ' : ''}${toPass.length === 2 ? 'card' : 'cards'} for ${v.names[passTarget(me, v.passDir)]}`;
      const late = v.names.filter((_, s) => !v.passReady[s]);
      return `Waiting for ${late.length === 1 ? late[0] : `${late.length} players`}`;
    }
    if (v.phase === 'trickDone') {
      const pts = v.trick.reduce((a, p) => a + (suitOf(p.card) === 'H' ? 1 : p.card === 'QS' ? 13 : 0), 0);
      return `${v.names[v.turn]} takes ${pts ? `${pts} ${pts === 1 ? 'point' : 'points'}` : 'the trick, no points'}`;
    }
    if (!mayPlay()) return v.trick.length ? `${v.names[v.turn]} is choosing` : `${v.names[v.turn]} leads`;
    if (!v.trick.length) {
      if (v.trickNum === 0) return `You open the hand with ${cardLabel('2C')}`;
      return v.heartsBroken ? 'You lead: play any card' : 'You lead: any card but a heart';
    }
    const led = suitOf(v.trick[0]!.card)!;
    return hand.some((c) => suitOf(c) === led) ? `Your turn: play a ${SUIT_NAME[led]}` : `No ${SUIT_NAME[led]}s: play ${v.trickNum === 0 && v.settings.noPointsFirstTrick ? 'something else' : 'anything'}`;
  }

  function drawHint(g: CanvasRenderingContext2D, text: string, l: Layout, loud: boolean) {
    const r = l.hint;
    const size = Math.max(13, 15 * l.u);
    const rows = [text];
    if (l.compact && measure(g, text, size) > r.w) {
      const words = text.split(' ');
      const cut = (i: number) => [words.slice(0, i).join(' '), words.slice(i).join(' ')];
      const wide = (i: number) => Math.max(...cut(i).map((t) => measure(g, t, size)));
      let at = 1;
      for (let i = 2; i < words.length; i++) if (wide(i) < wide(at)) at = i;
      rows.splice(0, 1, ...cut(at));
    }
    const lines = rows.filter(Boolean);
    lines.forEach((t, i) => label(g, t, r.x + r.w / 2, r.y + r.h / 2 + (i - (lines.length - 1) / 2) * size * 1.15, size, { weight: loud ? 800 : 700, color: loud ? C.wineHi : C.dim, max: r.w }));
  }

  /** After a hand: one strip of the album per player, with what they had to press. */
  function drawPages(g: CanvasRenderingContext2D, v: HeartsView, w: number, ht: number, now: number) {
    const P = pagesLayout(w, ht);
    const t = calm ? 1e9 : now - pagesAt;
    const moon = v.moonShooter;
    if (moon !== null) {
      g.save();
      g.beginPath();
      g.rect(3, 23, w - 6, ht - 26);
      g.clip();
      drawBloom(g, w, ht, Math.min(1, t / BLOOM_MS));
      g.restore();
    }
    const raw = v.heartsTaken.map((n, s) => n + (v.qsTakenBy === s ? 13 : 0));
    const title = moon !== null ? `${v.names[moon]} shot the moon` : `Hand ${v.handNum + 1} is over`;
    const final = Math.max(...v.scores) >= v.settings.target;
    const clean = raw.filter((n) => n === 0).length;
    const sub = moon !== null ? 'All 26 points in one hand: everyone else gets 26' : final ? `${v.settings.target} points reached, the lowest score wins` : clean ? 'A clean page: no points this hand' : 'Everybody picked something this time';
    const size = Math.min(34, P.head.h * 0.52);
    const hx = w / 2;
    if (moon !== null) {
      g.font = `700 ${size}px ${TITLE}`;
      const bw = Math.min(P.head.w, Math.max(g.measureText(title).width, measure(g, sub, Math.min(16, P.head.h * 0.27))) + 28);
      g.fillStyle = C.paper;
      g.fillRect(hx - bw / 2, P.head.y, bw, P.head.h);
      g.strokeStyle = C.gold;
      g.lineWidth = 1.5;
      g.strokeRect(hx - bw / 2 + 2, P.head.y + 2, bw - 4, P.head.h - 4);
    }
    label(g, title, hx, P.head.y + P.head.h * 0.34, size, { font: TITLE, color: C.wine, max: P.head.w - 16 });
    label(g, sub, hx, P.head.y + P.head.h * 0.76, Math.min(16, P.head.h * 0.27), { color: C.dim, max: P.head.w - 16 });
    const best = Math.min(...v.scores);
    P.rows.forEach((r, s) => {
      const u = P.u;
      const lead = v.scores[s] === best;
      if (lead) {
        g.fillStyle = C.gold;
        g.fillRect(r.x - 2, r.y - 2, r.w + 4, r.h + 4);
      }
      g.fillStyle = C.paper;
      g.fillRect(r.x, r.y, r.w, r.h);
      g.strokeStyle = C.wine;
      g.lineWidth = 1.2;
      g.strokeRect(r.x + 0.5, r.y + 0.5, r.w - 1, r.h - 1);
      g.fillStyle = seatColor(s);
      g.fillRect(r.x + 1, r.y + 1, 6 * u, r.h - 2);
      const x = r.x + 14 * u;
      const right = r.x + r.w - 10 * u;
      const y1 = r.y + r.h * 0.29;
      const y2 = r.y + r.h * 0.7;
      const delta = v.handDelta?.[s] ?? 0;
      const sideW = 82 * u;
      label(g, v.names[s]!, x, y1, 15.5 * u, { align: 'left', weight: 800, max: r.w - sideW - 20 * u });
      const shown = Math.max(0, Math.floor(t / PETAL_GAP));
      const settled = shown >= 14;
      if (raw[s] === 0) label(g, moon !== null ? 'Took nothing' : 'Clean page', x, y2, 14 * u, { align: 'left', color: C.stem });
      else drawPetals(g, x, y2, r.w - sideW - 26 * u, 14.5 * u, Math.min(shown, v.heartsTaken[s]!), v.qsTakenBy === s && settled);
      if (!settled) return;
      label(g, `+${delta}`, right, y1 + 1, 24 * u, { align: 'right', font: TITLE, color: delta ? C.wineHi : C.stem });
      label(g, `${v.scores[s]} in all`, right, y2 + 1, 13.5 * u, { align: 'right', color: lead ? C.ink : C.dim });
    });
  }

  // ------------------------------------------------------------------ table, touch and buttons

  const table = new CardTable(ctx.mount, drawTable, { skin: SKIN, drawStatic: (g, w, ht) => w >= 80 && ht >= 80 && paintAlbum(g, w, ht, layoutFor(w, ht), onPages(view)) });
  Promise.all([document.fonts?.load(`700 24px ${TITLE}`), ...[500, 700, 800].map((k) => document.fonts?.load(`${k} 14px ${HUD}`))]).then(
    () => table.pc.redraw(),
    () => undefined,
  );
  const coach = createCoach(table.pc.box, 'cg.hearts.coach', COACH);
  table.pc.box.append(h('button', { class: 'tq-tips', text: '?', attrs: { type: 'button', 'aria-label': 'Show the tips', title: 'Tips' }, on: { click: coach.show } }));

  const refresh = () => {
    updateBar();
    table.pc.redraw();
  };
  const refuse = (text: string) => {
    why = { text, until: performance.now() + WHY_MS };
    sounds.no();
    refresh();
  };
  const play = (c: Card | null = pick) => {
    const v = view;
    if (!v || !c || !mayPlay()) return;
    const t = open(v);
    const no = whyNot(hand, c, t.trick, t.num, v.heartsBroken, v.settings);
    if (no) return refuse(no);
    ctx.act({ t: 'play', card: c });
  };
  const pass = () => {
    if (mayPass() && toPass.length === 3) ctx.act({ t: 'pass', cards: toPass.slice() });
  };
  const togglePass = (c: Card) => {
    if (toPass.includes(c)) toPass = toPass.filter((k) => k !== c);
    else if (toPass.length === 3) return refuse('Three are enough: tap one to take it back');
    else toPass = [...toPass, c];
    sounds.pick();
    refresh();
  };
  /** Fingers are bigger than cards: the first tap raises a card, the second one plays it. */
  const tap = (c: Card, sure: boolean) => {
    const v = view!;
    why = null;
    showLast = false;
    if (sure || pick === c) return play(c);
    const t = open(v);
    const no = whyNot(hand, c, t.trick, t.num, v.heartsBroken, v.settings);
    if (no) return refuse(no);
    pick = c;
    sounds.pick();
    refresh();
  };

  function updateBar() {
    const v = view;
    if (!v || !canAct || v.phase === 'over') return table.bar.set([]);
    if (v.phase === 'handOver') {
      const final = Math.max(...v.scores) >= v.settings.target;
      return table.bar.set([{ label: final ? 'See the result' : 'Next hand', primary: true, hint: 'Enter', onClick: () => ctx.act({ t: 'next' }) }]);
    }
    if (mayPass()) {
      const full = toPass.length === 3;
      return table.bar.set([{ label: full ? `Pass to ${v.names[passTarget(seatOfMine(), v.passDir)]}` : `Pass (${toPass.length} of 3 chosen)`, primary: full, disabled: !full, hint: full ? 'Enter' : undefined, onClick: pass }]);
    }
    if (!mayPlay()) return table.bar.set([]);
    const buttons: BarButton[] = [{ label: pick ? `Play ${cardLabel(pick)}` : 'Choose a card', primary: !!pick, disabled: !pick, hint: pick ? 'Enter' : undefined, onClick: () => play() }];
    if (v.lastTrick && v.phase === 'play')
      buttons.push({
        label: showLast ? 'Back' : 'Last trick',
        hint: 'L',
        onClick: () => {
          showLast = !showLast;
          refresh();
        },
      });
    table.bar.set(buttons);
  }

  const onDown = (e: PointerEvent) => {
    const v = view;
    if (!v || !L || onPages(v)) return;
    const p = table.pc.point(e);
    const i = hitCard(handAt, p, 5);
    // The picture may be one frame older than the hand.
    if (i >= 0 && !hand.includes(handAt[i]!.card)) return;
    if (mayPass()) {
      const spot = passSpots(L).findIndex((s) => inside(p, { x: s.x - L!.trick.w / 2, y: s.y - (L!.trick.w * CARD_RATIO) / 2, w: L!.trick.w, h: L!.trick.w * CARD_RATIO }));
      if (spot >= 0 && toPass[spot]) togglePass(toPass[spot]!);
      else if (i >= 0) togglePass(handAt[i]!.card);
    } else if (mayPlay() && i >= 0) tap(handAt[i]!.card, e.pointerType === 'mouse');
  };
  const onMove = (e: PointerEvent) => {
    if (e.pointerType !== 'mouse' || !mayPlay()) return;
    const i = hitCard(handAt, table.pc.point(e), 5);
    const c = i >= 0 ? handAt[i]!.card : null;
    table.pc.canvas.style.cursor = c ? 'pointer' : '';
    if (!c || c === pick || !legalNow(view!).includes(c)) return;
    pick = c;
    refresh();
  };
  table.pc.canvas.addEventListener('pointerdown', onDown);
  table.pc.canvas.addEventListener('pointermove', onMove);

  const onKey = (e: KeyboardEvent) => {
    const v = view;
    if (!canAct || !v || !coach.el.hidden || document.querySelector('.modal')) return;
    const tag = (e.target as HTMLElement | null)?.tagName;
    if (tag === 'INPUT' || tag === 'TEXTAREA' || tag === 'SELECT' || e.ctrlKey || e.metaKey || e.altKey) return;
    const k = e.key;
    if (k === 'Enter' && tag !== 'BUTTON') {
      if (v.phase === 'handOver') ctx.act({ t: 'next' });
      else if (mayPass()) pass();
      else play();
    } else if ((k === 'ArrowLeft' || k === 'ArrowRight') && mayPlay()) {
      const legal = legalNow(v);
      const i = pick ? legal.indexOf(pick) : k === 'ArrowRight' ? -1 : legal.length;
      pick = legal[(i + (k === 'ArrowRight' ? 1 : legal.length - 1)) % legal.length] ?? null;
      refresh();
    } else if (k.toLowerCase() === 'l' && mayPlay() && v.lastTrick && v.phase === 'play') {
      showLast = !showLast;
      refresh();
    } else return;
    e.preventDefault();
  };
  window.addEventListener('keydown', onKey);

  // ------------------------------------------------------------------ what changed since the last view

  const animateChange = (p: HeartsView | null, v: HeartsView) => {
    const now = performance.now();
    if (p && p.moves === v.moves) return;
    if ((!p && !v.played.length && !onPages(v)) || (p && p.handNum !== v.handNum)) {
      dealStart = calm ? -1e9 : now + 60;
      popped = null;
      sounds.deal();
      return;
    }
    if (!p) {
      pagesAt = now;
      trickAt = now;
      return;
    }
    if (v.played.length > p.played.length) {
      sounds.card();
      if (v.played.includes('QS') && !p.played.includes('QS')) {
        duskAt = now;
        sounds.queen();
      }
    } else if (v.phase === 'play' && p.phase === 'pass') sounds.card();
    if (v.phase === 'trickDone' && p.phase !== 'trickDone') {
      trickAt = now;
      const seat = v.turn;
      const hearts = v.trick.filter((x) => suitOf(x.card) === 'H').length;
      const queen = v.trick.some((x) => x.card === 'QS');
      later(SWEEP_AT, () => {
        sounds.trick();
        if (hearts) sounds.petals(hearts);
        if (hearts || queen) popped = { seat, at: performance.now() + (calm ? 0 : SWEEP_MS) };
        table.pc.redraw();
      });
      later(SWEEP_AT + SWEEP_MS + 20, () => table.pc.redraw());
    }
    if (onPages(v) && !onPages(p)) {
      pagesAt = now;
      if (v.moonShooter !== null) sounds.moon();
      else sounds.hand();
    }
  };

  return {
    update(v, who, act) {
      // Several people on one device: the pages stay with whoever played last.
      const stay = who !== null && viewer !== null && onPages(v) && ctx.localSeats.length > 1;
      const next = stay ? viewer : (who ?? viewer);
      const moved = next !== viewer;
      const prev = view;
      viewer = next;
      animateChange(prev, v);
      view = v;
      const mine = v.hands[seatOfMine()];
      hand = Array.isArray(mine) ? sortHand(mine) : [];
      const fresh = moved || !prev || prev.moves !== v.moves || act !== canAct;
      canAct = act;
      if (moved) handAt = [];
      if (moved || !mayPass()) toPass = [];
      toPass = toPass.filter((c) => hand.includes(c));
      if (fresh) {
        showLast = false;
        why = null;
        const legal = mayPlay() ? legalNow(v) : [];
        pick = legal.length === 1 ? legal[0]! : null;
      }
      if (onPages(v) !== onPages(prev) || moved) table.pc.invalidateStatic();
      refresh();
    },
    destroy() {
      for (const t of timers) clearTimeout(t);
      window.removeEventListener('keydown', onKey);
      table.pc.canvas.removeEventListener('pointerdown', onDown);
      table.pc.canvas.removeEventListener('pointermove', onMove);
      table.destroy();
    },
  };
}
