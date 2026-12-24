/** Late Set: the Spades record sleeve. Layout in layout.ts, artwork in art.ts. */
import { Motion } from '../../cards/anim';
import { CardTable, type BarButton } from '../../cards/controls';
import { cardLabel, sortHand, suitOf, type Card, type Suit } from '../../cards/deck';
import { hitCard, type Placed } from '../../cards/layout';
import { CARD_RATIO, drawCustomCard, type CardOpts } from '../../cards/render';
import { createCoach } from '../../ui/coach';
import { h } from '../../ui/dom';
import type { GameUI, Seat, UICtx } from '../types';
import { C, drawBackSide, drawBid, drawBoard, drawCut, drawPlate, drawSlip, HUD, label, measure, paintFace, paintSleeve, SKIN, TITLE, type Side } from './art';
import { contractOf, isGameOver, legalCards, partnerOf, teamOf, whyNot, type SpadesAction, type SpadesSettings, type SpadesView, type TeamHandBreakdown } from './engine';
import { backLayout, bidCells, computeLayout, handStep, trickSpot, type Layout, type Rect } from './layout';
import { sounds } from './sounds';

const FLY_MS = 280;
const DEAL_GAP = 45;
/** The finished trick lies still this long, then goes to whoever took it. */
const SWEEP_AT = 850;
const SWEEP_MS = 380;
const CUT_MS = 700;
const WHY_MS = 2600;
const COACH = [
  { title: 'Two against two', text: 'Your partner sits across from you. Your side is orange with stripes, the others are navy with dots.' },
  { title: 'Say how many', text: 'Everyone bids how many tricks they will take. Your bid and your partner’s are added up. Keep it for 10 points a trick, miss it and lose the same.' },
  { title: 'Spades beat everything', text: 'Follow the suit that was led if you can. If you can’t, a spade wins the trick, whatever the others play.' },
  { title: 'Mind the bags', text: 'Every trick beyond your bid is a bag, worth 1 point. When all ten boxes are full, you lose 100 points.' },
];
const SUIT_NAME: Record<Suit, string> = { S: 'spade', H: 'heart', D: 'diamond', C: 'club' };

const inside = (p: { x: number; y: number }, r: Rect) => p.x >= r.x && p.x <= r.x + r.w && p.y >= r.y && p.y <= r.y + r.h;
const mid = (r: Rect, w: number): Placed => ({ x: r.x + r.w / 2, y: r.y + r.h / 2, angle: 0, w });
const signed = (n: number) => `${n >= 0 ? '+' : '−'}${Math.abs(n)}`;

export function createUI(ctx: UICtx<SpadesAction, SpadesSettings>): GameUI<SpadesView> {
  let view: SpadesView | null = null;
  let viewer: Seat | null = null;
  let canAct = false;
  /** The raised card, and the bid being considered. */
  let pick: Card | null = null;
  let bid: number | null = null;
  let showLast = false;
  let hand: Card[] = [];
  let handAt: (Placed & { card: Card })[] = [];
  let dealStart = -1e9;
  let trickAt = -1e9;
  let cutAt = -1e9;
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
  const onBack = (v: SpadesView | null) => !!v && (v.phase === 'handOver' || v.phase === 'over');
  const mayPlay = (): boolean => !!view && canAct && view.phase === 'play' && view.turn === seatOfMine();
  const mayBid = (): boolean => !!view && canAct && view.phase === 'bid' && view.turn === seatOfMine();
  const legalNow = (v: SpadesView): Card[] => legalCards(hand, v.trick, v.spadesBroken);
  const sideOf = (s: Seat): Side => (teamOf(s) === teamOf(seatOfMine()) ? 0 : 1);
  const lowestBid = (v: SpadesView) => (v.settings.nil ? 0 : 1);

  // ------------------------------------------------------------------ drawing

  const face = (g: CanvasRenderingContext2D, c: Card, p: Placed, o: CardOpts = {}, pale = false) =>
    drawCustomCard(g, pale ? `pale${c}` : c, (k, w, ht) => paintFace(k, c, w, ht, pale), p.x, p.y, p.w, { angle: p.angle, ...o });

  const drawTable = (g: CanvasRenderingContext2D, w: number, ht: number, now: number) => {
    const v = view;
    if (!v || w < 80 || ht < 80) return;
    const l = layoutFor(w, ht);
    const played = v.tricksWon.reduce((a, b) => a + b, 0) + (v.phase === 'trickDone' ? 0 : 1);
    const parts = onBack(v)
      ? [[`Hand ${v.handNumber}`, `First to ${v.settings.target} wins`]]
      : v.phase === 'bid'
        ? [[`Hand ${v.handNumber}`, 'Bidding', `First to ${v.settings.target} wins`]]
        : [
            [`Hand ${v.handNumber}`, `Trick ${played} of 13`, v.spadesBroken ? 'Spades are open' : 'Spades not open yet', `First to ${v.settings.target} wins`],
            [`Hand ${v.handNumber}`, `Trick ${played} of 13`, v.spadesBroken ? 'Spades are open' : 'Spades not open yet'],
          ];
    const lines = parts.map((p) => p.join('  ·  '));
    label(g, lines.find((t) => measure(g, t, 14) <= l.info.w) ?? lines[lines.length - 1]!, w / 2, l.info.h / 2, 14, { color: C.sleeve, max: l.info.w });
    if (onBack(v)) drawBack(g, v, w, ht);
    else drawPlay(g, v, l, now);
    motion.endFrame();
    const left = Math.max(motion.remaining(now), why ? why.until - now : 0, calm ? 0 : cutAt + CUT_MS - now);
    if (left > 0) table.pc.animate(left + 20);
  };

  function drawPlay(g: CanvasRenderingContext2D, v: SpadesView, l: Layout, now: number) {
    const u = l.u;
    const me = seatOfMine();
    const bidding = v.phase === 'bid';
    const swept = v.phase === 'trickDone' && now >= trickAt + SWEEP_AT;
    const landed = v.phase === 'trickDone' && now >= trickAt + SWEEP_AT + (calm ? 0 : SWEEP_MS);
    // A finished trick counts once its cards have arrived.
    const won = v.tricksWon.map((n, s) => (v.phase === 'trickDone' && !landed && v.trickWinner === s ? n - 1 : n));
    const shown = { bids: v.bids, tricksWon: won };

    // ---- the two scoreboards
    for (const side of [0, 1] as const) {
      const team = (side === 0 ? teamOf(me) : 1 - teamOf(me)) as 0 | 1;
      const seats = [team, team + 2];
      const c = contractOf(shown, team);
      const full = seats.every((s) => v.bids[s] !== null);
      const spill = seats.reduce((a, s) => a + (v.bids[s] === 0 ? won[s]! : 0), 0);
      const extra = bidding ? 0 : (c.state === 'made' ? c.won - c.bid : 0) + spill;
      const total = v.teamBags[team] + extra;
      const warn = v.settings.bagsPenalty && total >= 7 && (bidding || c.state === 'made');
      const line = warn
        ? total >= 10
          ? 'Ten bags: −100'
          : `${10 - total} more ${total === 9 ? 'bag' : 'bags'}: −100`
        : bidding
          ? full
            ? 'Bids are in'
            : 'Bidding'
          : c.state === 'made'
            ? extra
              ? `Made, ${extra} ${extra === 1 ? 'bag' : 'bags'}`
              : 'Bid made'
            : c.state === 'set'
              ? 'Bid missed'
              : c.state === 'none'
                ? 'No tricks'
                : `${c.bid - c.won} to go`;
      drawBoard(g, side === 0 ? l.us : l.them, u, side, {
        title: side === 0 ? 'Us' : 'Them',
        score: v.teamScores[team],
        won: c.won,
        bid: full ? c.bid : null,
        bags: Math.min(10, v.teamBags[team]),
        extra,
        penalty: v.settings.bagsPenalty,
        line,
        warn,
      });
    }

    // ---- names, with everybody's own tricks
    v.names.forEach((name, s) => {
      const b = v.bids[s] ?? null;
      const n = won[s]!;
      drawPlate(g, l.plates[s]!, u, {
        name,
        note: s === partnerOf(me) ? 'partner' : '',
        tally: b === null ? (bidding && v.turn === s ? '?' : '–') : b === 0 ? (n ? `Nil, took ${n}` : 'Nil') : bidding ? `Bid ${b}` : `${n}/${b}`,
        side: sideOf(s),
        turn: (bidding || v.phase === 'play') && v.turn === s,
      });
    });

    if (!calm && now < cutAt + CUT_MS) drawCut(g, l, (now - cutAt) / CUT_MS);
    if (bidding) {
      if (mayBid()) for (const c of bidCells(l, lowestBid(v))) drawBid(g, c, c.n, c.n === bid);
    } else drawTrick(g, v, l, swept, now);

    // ---- what to do now
    if (why && now < why.until) drawSlip(g, why.text, l.trick.x, l.compact ? l.hand.y - 2 : l.hint.y + l.hint.h / 2, Math.max(13, 14.5 * u), l.compact ? l.hand.w : l.hint.w + 6);
    else {
      why = null;
      drawHint(g, hint(v, me), l, mayPlay() || mayBid());
    }

    // ---- my cards
    const n = hand.length;
    const step = handStep(l, n);
    const legal = mayPlay() ? new Set(legalNow(v)) : null;
    const deck: Placed = { x: l.trick.x, y: l.trick.y, angle: 0, w: l.trick.w };
    handAt = hand.map((c, i) => {
      const up = c === pick && !!legal;
      const goal: Placed = { x: l.hand.x + l.hand.w / 2 + (i - (n - 1) / 2) * step, y: l.hand.y + l.lift + (l.handW * CARD_RATIO) / 2 - (up ? l.lift : 0), angle: 0, w: l.handW };
      const key = `${v.handNumber}m:${c}`;
      if (now < dealStart + 1500) motion.from(key, deck, Math.max(0, dealStart + i * DEAL_GAP - now));
      const p = motion.at(key, goal, now, motion.last(key, now)?.x === goal.x ? 110 : undefined);
      if (p.x !== deck.x || p.y !== deck.y) face(g, c, p, { highlight: up ? C.orange : null }, !!legal && !legal.has(c));
      return { ...goal, card: c };
    });
  }

  function drawTrick(g: CanvasRenderingContext2D, v: SpadesView, l: Layout, swept: boolean, now: number) {
    const me = seatOfMine();
    if (showLast && v.lastTrick) {
      for (const p of v.lastTrick.cards) face(g, p.card, { ...trickSpot(l, (p.seat - me + 4) % 4), angle: 0, w: l.trick.w }, { highlight: p.seat === v.lastTrick.winner ? C.orange : null });
      return;
    }
    if (swept && calm) return;
    const winner = v.trickWinner ?? 0;
    const page = mid(l.plates[winner]!, l.trick.w * 0.3);
    v.trick.forEach((p) => {
      const key = `${v.handNumber}t:${p.card}`;
      const home: Placed = { ...trickSpot(l, (p.seat - me + 4) % 4), angle: 0, w: l.trick.w };
      motion.handoff(`${v.handNumber}m:${p.card}`, key, now);
      if (p.seat !== me) motion.from(key, mid(l.plates[p.seat]!, l.trick.w * 0.6));
      const at = motion.at(key, swept ? page : home, now, swept ? SWEEP_MS : undefined);
      if (swept && at.x === page.x && at.y === page.y) return;
      face(g, p.card, at, { highlight: v.phase === 'trickDone' && p.seat === winner && !swept ? C.orange : null });
    });
  }

  function hint(v: SpadesView, me: Seat): string {
    if (showLast && v.lastTrick) return `Last trick, taken by ${v.names[v.lastTrick.winner]}`;
    if (v.phase === 'bid') {
      if (!mayBid()) return `${v.names[v.turn]} is bidding`;
      const mate = v.bids[partnerOf(me)] ?? null;
      if (bid === 0) return 'Nil: take no trick at all, for 100 points';
      return mate === null ? 'How many tricks will you take?' : `Your partner bid ${mate === 0 ? 'Nil' : mate}. And you?`;
    }
    if (v.phase === 'trickDone') return `${v.names[v.trickWinner ?? 0]} takes the trick`;
    if (!mayPlay()) return v.trick.length ? `${v.names[v.turn]} is choosing` : `${v.names[v.turn]} leads`;
    if (!v.trick.length) return v.spadesBroken || hand.every((c) => suitOf(c) === 'S') ? 'You lead: play any card' : 'You lead: any card but a spade';
    const led = suitOf(v.trick[0]!.card)!;
    if (hand.some((c) => suitOf(c) === led)) return `Your turn: play a ${SUIT_NAME[led]}`;
    return hand.some((c) => suitOf(c) === 'S') ? `No ${SUIT_NAME[led]}s: spades win, or play anything` : `No ${SUIT_NAME[led]}s: play anything`;
  }

  function drawHint(g: CanvasRenderingContext2D, text: string, l: Layout, loud: boolean) {
    const r = l.hint;
    let size = Math.max(13, 15 * l.u);
    const rows = [text];
    if (l.compact && measure(g, text, size) > r.w * 1.08) {
      size = Math.min(size, r.h * 0.5);
      const words = text.split(' ');
      const cut = (i: number) => [words.slice(0, i).join(' '), words.slice(i).join(' ')];
      const wide = (i: number) => Math.max(...cut(i).map((t) => measure(g, t, size)));
      let at = 1;
      for (let i = 2; i < words.length; i++) if (wide(i) < wide(at)) at = i;
      rows.splice(0, 1, ...cut(at));
    }
    rows.forEach((t, i) => label(g, t, r.x + r.w / 2, r.y + r.h / 2 + (i - (rows.length - 1) / 2) * size * 1.1, size, { weight: loud ? 700 : 600, color: loud ? C.ink : C.dim, max: r.w }));
  }

  /** After a hand: how both sides' points came about. */
  function drawBack(g: CanvasRenderingContext2D, v: SpadesView, w: number, ht: number) {
    const bd = v.handBreakdown;
    if (!bd) return;
    const B = backLayout(w, ht);
    const us = teamOf(seatOfMine());
    const oneSide = ctx.localSeats.every((s) => teamOf(s) === us);
    const kept = (t: TeamHandBreakdown) => (t.contract === 0 || t.tricks >= t.contract) && t.nils.every((n) => n.made);
    const title = !oneSide ? `Hand ${v.handNumber} is over` : kept(bd[us]) ? 'You made it' : 'You missed it';
    const over = isGameOver(v.teamScores, v.settings.target);
    const lead = v.teamScores[us] - v.teamScores[1 - us]!;
    const size = Math.min(44, B.head.h * 0.62);
    label(g, title, w / 2, B.head.y + B.head.h * 0.35, size, { font: TITLE, color: C.navy, max: B.head.w });
    label(g, over ? 'That decides the match' : lead === 0 ? 'Both sides are level' : `${lead > 0 ? 'Orange leads' : 'Navy leads'} by ${Math.abs(lead)}`, w / 2, B.head.y + B.head.h * 0.82, Math.min(16.5, B.head.h * 0.28), { color: C.dim, max: B.head.w });
    for (const side of [0, 1] as const) {
      const team = (side === 0 ? us : 1 - us) as 0 | 1;
      const t = bd[team];
      const lines: { text: string; value: string; bad?: boolean }[] = [];
      if (t.contract > 0) {
        const ok = t.tricks >= t.contract;
        lines.push({ text: `Bid ${t.contract}, took ${t.tricks}`, value: signed(ok ? t.contract * 10 : -t.contract * 10), bad: !ok });
        if (t.overtricks) lines.push({ text: `${t.overtricks} ${t.overtricks === 1 ? 'bag' : 'bags'}`, value: signed(t.overtricks) });
      }
      for (const n of t.nils) lines.push({ text: `${v.names[n.seat]}: Nil ${n.made ? 'kept' : `lost, took ${n.tricks}`}`, value: signed(n.made ? 100 : -100), bad: !n.made });
      if (t.bagPenalty) lines.push({ text: 'Ten bags full', value: signed(t.bagPenalty), bad: true });
      drawBackSide(g, side === 0 ? B.us : B.them, B.u, side, { title: side === 0 ? 'Us' : 'Them', names: `${v.names[team]} & ${v.names[team + 2]}`, lines, delta: t.delta, score: t.scoreAfter, bags: t.bagsAfter, penalty: v.settings.bagsPenalty });
    }
  }

  // ------------------------------------------------------------------ table, touch and buttons

  const table = new CardTable(ctx.mount, drawTable, { skin: SKIN, drawStatic: (g, w, ht) => w >= 80 && ht >= 80 && paintSleeve(g, w, ht, layoutFor(w, ht), !!view?.spadesBroken, onBack(view)) });
  Promise.all([document.fonts?.load(`400 24px ${TITLE}`), ...[500, 600, 700].map((k) => document.fonts?.load(`${k} 14px ${HUD}`))]).then(
    () => table.pc.redraw(),
    () => undefined,
  );
  const coach = createCoach(table.pc.box, 'cg.spades.coach', COACH);
  table.pc.box.append(h('button', { class: 'ls-tips', text: '?', attrs: { type: 'button', 'aria-label': 'Show the tips', title: 'Tips' }, on: { click: coach.show } }));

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
    const no = whyNot(hand, c, v.trick, v.spadesBroken);
    if (no) return refuse(no);
    ctx.act({ t: 'play', card: c });
  };
  const sendBid = () => {
    if (mayBid() && bid !== null) ctx.act({ t: 'bid', n: bid });
  };
  const chooseBid = (n: number) => {
    bid = n;
    sounds.pick();
    refresh();
  };
  /** Fingers are bigger than cards: the first tap raises a card, the second one plays it. */
  const tap = (c: Card, sure: boolean) => {
    const v = view!;
    why = null;
    showLast = false;
    if (sure || pick === c) return play(c);
    const no = whyNot(hand, c, v.trick, v.spadesBroken);
    if (no) return refuse(no);
    pick = c;
    sounds.pick();
    refresh();
  };

  function updateBar() {
    const v = view;
    if (!v || !canAct || v.phase === 'over') return table.bar.set([]);
    if (v.phase === 'handOver') {
      const over = isGameOver(v.teamScores, v.settings.target);
      return table.bar.set([{ label: over ? 'See the result' : 'Next hand', primary: true, hint: 'Enter', onClick: () => ctx.act({ t: 'next' }) }]);
    }
    if (mayBid()) return table.bar.set([{ label: bid === null ? 'Choose your bid' : bid === 0 ? 'Bid Nil' : `Bid ${bid}`, primary: bid !== null, disabled: bid === null, hint: bid === null ? undefined : 'Enter', onClick: sendBid }]);
    if (!mayPlay()) return table.bar.set([]);
    const buttons: BarButton[] = [{ label: pick ? `Play ${cardLabel(pick)}` : 'Choose a card', primary: !!pick, disabled: !pick, hint: pick ? 'Enter' : undefined, onClick: () => play() }];
    if (v.lastTrick)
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
    if (!v || !L || onBack(v)) return;
    const p = table.pc.point(e);
    if (mayBid()) {
      const c = bidCells(L, lowestBid(v)).find((r) => inside(p, { x: r.x - 1.5, y: r.y - 1.5, w: r.w + 3, h: r.h + 3 }));
      if (c) chooseBid(c.n);
      return;
    }
    const i = hitCard(handAt, p, 5);
    // The picture may be one frame older than the hand.
    if (mayPlay() && i >= 0 && hand.includes(handAt[i]!.card)) tap(handAt[i]!.card, e.pointerType === 'mouse');
  };
  const onMove = (e: PointerEvent) => {
    if (e.pointerType !== 'mouse' || !view || !L) return;
    const p = table.pc.point(e);
    if (mayBid()) {
      table.pc.canvas.style.cursor = bidCells(L, lowestBid(view)).some((r) => inside(p, r)) ? 'pointer' : '';
      return;
    }
    const i = mayPlay() ? hitCard(handAt, p, 5) : -1;
    const c = i >= 0 ? handAt[i]!.card : null;
    table.pc.canvas.style.cursor = c ? 'pointer' : '';
    if (!c || c === pick || !legalNow(view).includes(c)) return;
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
    const step = k === 'ArrowRight' ? 1 : k === 'ArrowLeft' ? -1 : 0;
    if (k === 'Enter' && tag !== 'BUTTON') {
      if (v.phase === 'handOver') ctx.act({ t: 'next' });
      else if (mayBid()) sendBid();
      else play();
    } else if (mayBid() && (step || /^\d$/.test(k))) {
      // "1" and then "2" is a bid of 12.
      const n = step ? (bid ?? 3 - step) + step : bid === 1 && Number(k) <= 3 ? 10 + Number(k) : Number(k);
      if (n >= lowestBid(v) && n <= 13) chooseBid(n);
    } else if (step && mayPlay()) {
      const legal = legalNow(v);
      const i = pick ? legal.indexOf(pick) : step > 0 ? -1 : legal.length;
      pick = legal[(i + step + legal.length) % legal.length] ?? null;
      refresh();
    } else if (k.toLowerCase() === 'l' && mayPlay() && v.lastTrick) {
      showLast = !showLast;
      refresh();
    } else return;
    e.preventDefault();
  };
  window.addEventListener('keydown', onKey);

  // ------------------------------------------------------------------ what changed since the last view

  const animateChange = (p: SpadesView | null, v: SpadesView) => {
    const now = performance.now();
    if (p && p.moves === v.moves) return;
    if ((!p && v.phase === 'bid' && v.bids.every((b) => b === null)) || (p && p.handNumber !== v.handNumber)) {
      dealStart = calm ? -1e9 : now + 60;
      sounds.deal();
      return;
    }
    if (!p) {
      trickAt = now;
      return;
    }
    if (v.playedCards.length > p.playedCards.length) {
      const last = v.trick[v.trick.length - 1];
      const led = v.trick[0];
      if (last && led && last.card[1] === 'S' && led.card[1] !== 'S') {
        cutAt = now;
        sounds.cymbal();
      } else sounds.card();
    } else if (v.phase !== 'handOver' && v.bids.some((b, i) => b !== p.bids[i])) sounds.bid();
    if (v.phase === 'trickDone' && p.phase !== 'trickDone') {
      trickAt = now;
      const us = teamOf(seatOfMine());
      const ours = teamOf(v.trickWinner ?? 0) === us;
      const n = v.tricksWon[us]! + v.tricksWon[us + 2]!;
      later(SWEEP_AT, () => {
        if (ours) sounds.groove(n);
        else sounds.theirs();
        table.pc.redraw();
      });
      later(SWEEP_AT + SWEEP_MS + 20, () => table.pc.redraw());
    }
    if (onBack(v) && !onBack(p) && v.handBreakdown) {
      const t = v.handBreakdown[teamOf(seatOfMine())];
      if (t.contract > 0 && t.tricks < t.contract) sounds.set();
      else sounds.made();
    }
  };

  return {
    update(v, who, act) {
      // Several people on one device: the back of the sleeve stays with whoever played last.
      const stay = who !== null && viewer !== null && onBack(v) && ctx.localSeats.length > 1;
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
      if (fresh) {
        showLast = false;
        why = null;
        bid = null;
        const legal = mayPlay() ? legalNow(v) : [];
        pick = legal.length === 1 ? legal[0]! : null;
      }
      if (onBack(v) !== onBack(prev) || moved || v.spadesBroken !== prev?.spadesBroken) table.pc.invalidateStatic();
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
