/** Tall Story: the Bluff interview desk. Layout in layout.ts, artwork in art.ts. */
import { Motion } from '../../cards/anim';
import { seatColor } from '../../cards/colors';
import { CardTable, type BarButton } from '../../cards/controls';
import { RANKS, sortHand, type Card } from '../../cards/deck';
import type { Placed } from '../../cards/layout';
import { CARD_RATIO, drawCard, drawCustomCard, type CardOpts } from '../../cards/render';
import { createCoach } from '../../ui/coach';
import { h } from '../../ui/dom';
import type { GameUI, Seat, UICtx } from '../types';
import { C, clip, drawBadge, drawKey, drawPlate, drawSlip, drawStamp, label, measure, paintDesk, paintFace, SKIN, TITLE, TYPE } from './art';
import { claimText, COUNT_WORD, ordinal, rankWord, REVEAL_CARD_MS, type BluffAction, type BluffClaim, type BluffSettings, type BluffView } from './engine';
import { computeLayout, handSlots, LOG_LINE, proofSpots, rankKeys, type Layout, type Rect } from './layout';
import { sounds } from './sounds';

const FLY_MS = 320;
/** Milliseconds per typed letter. */
const TYPE_GAP = 55;
const WHY_MS = 2600;
/** After a call: the first card turns, then one by one, then the stamp, then the pile moves. */
const FLIP_AT = 380;
const FLIP_MS = 200;
const STAMP_GAP = 260;
const STAMP_MS = 170;
const TAKE_GAP = 620;
const COACH = [
  { title: 'Get rid of your cards', text: 'Put down one or more cards face down and say what they are. Everybody has to claim the same rank until the round ends.' },
  { title: 'You may lie', text: 'Nobody sees what you really put down. No matching card? Lie, or pass.' },
  { title: 'Call the bluff', text: 'Think it’s a lie? Call it before the time bar runs out. If you are right, the liar takes the whole pile. If you are wrong, you take it.' },
];

const inside = (p: { x: number; y: number }, r: Rect) => p.x >= r.x && p.x <= r.x + r.w && p.y >= r.y && p.y <= r.y + r.h;
const mid = (r: Rect, w: number): Placed => ({ x: r.x + r.w / 2, y: r.y + r.h / 2, angle: 0, w });
const key1 = (r: string) => (r === 'T' ? '10' : r);
const cardsText = (n: number) => `${n} ${n === 1 ? 'card' : 'cards'}`;
/** Same small mess every time. */
const jitter = (i: number) => Math.sin(i * 12.9898) * 0.5;

export function createUI(ctx: UICtx<BluffAction, BluffSettings>): GameUI<BluffView> {
  let view: BluffView | null = null;
  let viewer: Seat | null = null;
  let canAct = false;
  /** Cards chosen for the next claim, by rank, and the rank to claim when opening a round. */
  let chosen = new Map<string, number>();
  let claim: string | null = null;
  let hand: Card[] = [];
  let groups: { rank: string; cards: Card[] }[] = [];
  /** My cards before the pile came: shown until the stamp has fallen. */
  let before: Card[] | null = null;
  let slotAt: { rank: string; box: Rect }[] = [];
  let typeAt = -1e9;
  let revealAt = -1e9;
  /** The pile moves away: to a seat, or off the desk (-1). */
  let sweep: { round: number; n: number; to: Seat; at: number } | null = null;
  let round = 0;
  let fuseAt = 0;
  let lastUpdate = 0;
  let why: { text: string; until: number } | null = null;
  const calm = !!window.matchMedia?.('(prefers-reduced-motion: reduce)').matches;
  const motion = new Motion(calm ? 0 : FLY_MS);
  const timers = new Set<ReturnType<typeof setTimeout>>();
  const sharing = ctx.localSeats.length > 1;

  let L: Layout | null = null;
  let Lkey = '';
  const seatOfMine = (): Seat => viewer ?? ctx.localSeats[0] ?? 0;
  const layoutFor = (w: number, ht: number): Layout => {
    const n = view?.names.length ?? 4;
    const key = `${w}|${ht}|${n}|${seatOfMine()}`;
    if (!L || key !== Lkey) {
      L = computeLayout(w, ht, n, seatOfMine());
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

  // ------------------------------------------------------------------ what may be done now

  const myTurn = (): boolean => !!view && canAct && view.turn === seatOfMine() && hand.length > 0;
  const mayCall = (v: BluffView, s: Seat): boolean => v.window.open && !v.over && v.window.callers.includes(s);
  /** People around this device who may still speak up. */
  const doubters = (v: BluffView): Seat[] => (sharing && v.window.open && !v.over ? v.window.callers.filter((s) => ctx.localSeats.includes(s) && !v.window.accepted.includes(s)) : []);
  /** Everybody looks at the screen now, so my cards are turned over. */
  const asking = (v: BluffView): boolean => doubters(v).some((s) => s !== seatOfMine());
  const mayPlay = (): boolean => myTurn() && !asking(view!);
  const opening = (v: BluffView): boolean => v.declaredRank === null;
  const picked = (): number => [...chosen.values()].reduce((a, b) => a + b, 0);
  /** The rank my next claim will name. */
  const claimRank = (v: BluffView): string | null => {
    if (!opening(v)) return v.declaredRank;
    if (claim) return claim;
    let best: string | null = null;
    for (const [r, n] of chosen) if (n > 0 && (!best || n > chosen.get(best)!)) best = r;
    return best;
  };
  const handSize = (v: BluffView, s: Seat): number => {
    const x = v.hands[s]!;
    return typeof x === 'number' ? x : x.length;
  };

  // ------------------------------------------------------------------ times after a call

  const flipAt = (i: number) => revealAt + FLIP_AT + i * REVEAL_CARD_MS;
  const stampAt = (n: number) => flipAt(n - 1) + (calm ? 0 : FLIP_MS) + STAMP_GAP;
  const takeAt = (n: number) => stampAt(n) + TAKE_GAP;
  /** The cards of the last call are still being looked at, or the pile has not arrived yet. */
  const waiting = (v: BluffView, now: number): boolean => !!v.reveal && now < takeAt(v.reveal.cards.length) + (calm ? 0 : FLY_MS);

  // ------------------------------------------------------------------ drawing

  const face = (g: CanvasRenderingContext2D, c: Card, p: Placed, o: CardOpts = {}) => drawCustomCard(g, c, (k, w, ht) => paintFace(k, c, w, ht), p.x, p.y, p.w, { angle: p.angle, ...o });

  const drawTable = (g: CanvasRenderingContext2D, w: number, ht: number, now: number) => {
    const v = view;
    if (!v || w < 80 || ht < 80) return;
    const l = layoutFor(w, ht);
    const info = [`${v.decks === 1 ? 'One deck' : 'Two decks'}: ${v.decks * 4} of each rank`, v.discarded ? `${cardsText(v.discarded)} out of play` : 'No cards out of play'];
    const full = info.join('  ·  ');
    label(g, measure(g, full, 13.5) <= l.info.w * 1.1 ? full : v.discarded ? `${v.decks * 4} of each rank · ${v.discarded} out of play` : info[0]!, w / 2, l.info.h / 2, 13.5, { color: C.lamp, max: l.info.w });

    drawPlates(g, v, l, now);
    drawPile(g, v, l, now);
    drawSheet(g, v, l, now);
    if (l.log) drawLog(g, v, l.log, l.u);
    if (why && now < why.until) drawSlip(g, why.text, l.hint.x + l.hint.w / 2, l.hint.y + l.hint.h / 2, Math.max(12.5, 14 * l.u), l.hint.w);
    else {
      why = null;
      const loud = mayPlay();
      label(g, hint(v, now), l.hint.x + l.hint.w / 2, l.hint.y + l.hint.h / 2, Math.max(12.5, 14.5 * l.u), { color: loud ? C.lamp : C.paper, max: l.hint.w });
    }
    drawHand(g, v, l, now);
    motion.endFrame();

    const n = v.reveal?.cards.length ?? 0;
    const left = Math.max(motion.remaining(now), why ? why.until - now : 0, calm ? 0 : typeAt + 1600 - now, n ? takeAt(n) + FLY_MS - now : 0, sweep ? sweep.at + FLY_MS + 200 - now : 0);
    if (left > 0) table.pc.animate(left + 20);
  };

  function drawPlates(g: CanvasRenderingContext2D, v: BluffView, l: Layout, now: number) {
    const wait = waiting(v, now);
    v.names.forEach((name, s) => {
      const place = v.finished.indexOf(s);
      const r = v.reveal;
      // The pile counts for its new owner once it has arrived.
      const n = handSize(v, s) - (wait && r?.loser === s ? r.pileSize : 0);
      const claimant = v.lastPlay?.seat === s;
      const calls = !!r && r.caller === s && (v.resting || v.over);
      const accused = (!!r && r.accused === s && (v.resting || v.over)) || (claimant && v.window.open);
      const out = place >= 0 && !wait;
      drawPlate(g, l.plates[s]!, {
        name,
        cards: out && n === 0 ? `${ordinal(place + 1)} out` : cardsText(n),
        note: calls ? 'calls' : v.passed.includes(s) ? 'passed' : claimant && !v.window.open ? 'last claim' : '',
        color: seatColor(s),
        turn: !v.over && !v.resting && v.turn === s,
        out,
        accused,
      });
    });
  }

  function drawPile(g: CanvasRenderingContext2D, v: BluffView, l: Layout, now: number) {
    const r = l.pile;
    const w = l.pileW;
    const spot = (i: number): Placed => ({ x: r.x + r.w / 2 + jitter(i) * w * 0.5, y: r.y + r.h * 0.42 + jitter(i + 40) * w * 0.55, angle: jitter(i + 80) * 0.8, w });
    const cap = (n: number) => Math.min(n, 14);
    const spread = (n: number) => Array.from({ length: cap(n) }, (_, k) => n - cap(n) + k);
    // The pile that is leaving.
    const s = sweep;
    if (s) {
      const gone = now >= s.at + (calm ? 0 : FLY_MS + 160);
      if (gone) sweep = null;
      else {
        const proof = v.reveal ? v.reveal.cards.length : 0;
        for (const i of spread(s.n)) {
          // The questioned cards lie face up on the sheet until then.
          if (i >= s.n - proof && now < s.at) continue;
          const key = `${s.round}:${i}`;
          const goal: Placed = s.to < 0 ? { x: -w, y: r.y, angle: 0, w } : mid(l.plates[s.to]!, w * 0.45);
          if (i >= s.n - proof) motion.from(key, { ...proofSpots(l, proof)[i - s.n + proof]!, angle: 0 });
          const p = now < s.at ? spot(i) : motion.at(key, goal, now);
          if (p.x !== goal.x || p.y !== goal.y) drawCard(g, null, p.x, p.y, p.w, { angle: p.angle });
        }
      }
    }
    const last = v.lastPlay;
    for (const i of spread(v.pile)) {
      const key = `${round}:${i}`;
      if (last && i >= v.pile - last.count) motion.from(key, last.seat === seatOfMine() ? mid(l.hand, l.handW) : mid(l.plates[last.seat]!, w * 0.6), (i - v.pile + last.count) * 45);
      const p = motion.at(key, spot(i), now);
      drawCard(g, null, p.x, p.y, p.w, { angle: p.angle });
    }
    const shown = sweep && now < sweep.at ? sweep.n : v.pile;
    const size = Math.max(12, 13.5 * l.u);
    const y = r.y + r.h - size;
    g.fillStyle = 'rgba(29,33,37,.82)';
    g.fillRect(r.x, y - size * 0.8, r.w, size * 1.6);
    label(g, shown ? cardsText(shown) : 'No pile', r.x + r.w / 2, y, size, { color: shown ? C.lamp : C.folder, max: r.w - 6 });
  }

  function drawSheet(g: CanvasRenderingContext2D, v: BluffView, l: Layout, now: number) {
    const s = l.sheet;
    const u = Math.min(l.u, s.h / 138);
    const cx = s.x + s.w / 2;
    const head = (text: string) => label(g, clip(g, text, 14 * u, s.w - 36), cx + 10, s.y + 17 * u, 14 * u, { color: C.dim, max: s.w - 36 });
    const r = v.reveal;
    if (r && (v.resting || v.over)) {
      head(`${v.names[r.accused]} said: ${claimText({ count: r.cards.length, rank: r.rank })}`);
      const spots = proofSpots(l, r.cards.length);
      if (now < takeAt(r.cards.length) || v.over)
        r.cards.forEach((c, i) => {
          const p = spots[i]!;
          const t = calm ? (now >= flipAt(i) ? 1 : 0) : Math.max(0, Math.min(1, (now - flipAt(i)) / FLIP_MS));
          g.save();
          g.translate(p.x, 0);
          g.scale(Math.max(0.04, Math.abs(1 - 2 * t)), 1);
          g.translate(-p.x, 0);
          if (t < 0.5) drawCard(g, null, p.x, p.y, p.w);
          else {
            const ok = c[0] === r.rank;
            face(g, c, { ...p, angle: 0 }, { highlight: ok ? C.green : C.stamp });
            const y = p.y - (p.w * CARD_RATIO) / 2;
            g.fillStyle = ok ? C.green : C.stamp;
            g.beginPath();
            g.arc(p.x + p.w * 0.36, y + p.w * 0.95, p.w * 0.17, 0, Math.PI * 2);
            g.fill();
            label(g, ok ? '✓' : '✗', p.x + p.w * 0.36, y + p.w * 0.95, p.w * 0.26, { color: C.white });
          }
          g.restore();
        });
      const t = now - stampAt(r.cards.length);
      const size = Math.min(40 * u, s.w * 0.15);
      drawStamp(g, r.wasBluff ? 'BLUFF' : 'TRUE', cx, s.y + s.h * 0.68, size * 0.9, r.wasBluff ? C.stamp : C.green, calm ? (t >= 0 ? 1 : 0) : Math.min(1, t / STAMP_MS));
      if (t >= 0) {
        g.fillStyle = C.paper;
        g.fillRect(s.x + 2, s.y + s.h - 21 * u, s.w - 4, 20 * u);
        label(g, `${v.names[r.loser]} takes ${cardsText(r.pileSize)}`, cx, s.y + s.h - 11 * u, 15 * u, { max: s.w - 12 });
      }
      return;
    }
    if (opening(v)) {
      if (!mayPlay()) {
        head('A new statement');
        label(g, `${v.names[v.turn]} chooses`, cx, s.y + s.h * 0.47, 22 * u, { max: s.w - 16 });
        label(g, 'any rank to claim', cx, s.y + s.h * 0.66, 15 * u, { color: C.dim, max: s.w - 16 });
        return;
      }
      const n = picked();
      const rank = claimRank(v);
      head(n && rank ? `I say: ${claimText({ count: n, rank })}` : 'Say what they are');
      rankKeys(l).forEach((k, i) => drawKey(g, k, key1(KEYS[i]!), KEYS[i] === rank, hand.filter((c) => c[0] === KEYS[i]).length));
      return;
    }
    const lp = v.lastPlay!;
    const mine = hand.filter((c) => c[0] === lp.rank).length;
    head(lp.seat === seatOfMine() && !asking(v) ? 'You say' : `${v.names[lp.seat]} says`);
    const text = `“${claimText(lp)}”`;
    const size = Math.min(37 * u, (s.w - 16) / (text.length * 0.6));
    const letters = calm ? text.length : Math.max(0, Math.floor((now - typeAt - 120) / TYPE_GAP));
    const tw = measure(g, text, size);
    label(g, text.slice(0, letters), cx - tw / 2, s.y + s.h * 0.43, size, { align: 'left' });
    if (!asking(v)) label(g, `You hold ${mine ? COUNT_WORD[mine] : 'none'} of the ${COUNT_WORD[v.decks * 4]} ${rankWord(lp.rank, 2)}`, cx, s.y + s.h * 0.68, 14.5 * u, { max: s.w - 16 });
    else label(g, 'Does anybody doubt it?', cx, s.y + s.h * 0.68, 15.5 * u, { color: C.stamp, max: s.w - 16 });
    if (!v.window.open) label(g, 'This one stands', cx, s.y + s.h - 13 * u, 13 * u, { color: C.dim });
  }

  function drawLog(g: CanvasRenderingContext2D, v: BluffView, r: Rect, u: number) {
    const size = Math.min(13.5, 13 * u);
    const step = LOG_LINE * u;
    const rows = Math.floor((r.h - 6) / step);
    // The claim on the sheet is not news yet, and the outcome of a call waits for the stamp.
    const now = performance.now();
    const hold = !!v.reveal && now < stampAt(v.reveal.cards.length);
    const done = (hold || (v.window.open && v.log.length) ? v.log.slice(0, -1) : v.log).slice(-(rows - (rows > 4 ? 1 : 0)));
    const lines: BluffClaim[] = done.reverse();
    let y = r.y + 3 + step / 2;
    if (rows > 4 || !lines.length) {
      label(g, lines.length ? 'Case log' : 'Case log: nothing yet', r.x + 8, y, size, { align: 'left', color: C.dim });
      y += step;
    }
    for (const c of lines) {
      const right = c.caller === null ? '' : c.wasBluff ? 'lie!' : 'true';
      const rw = right ? measure(g, right, size) + 8 : 0;
      const text = `${v.names[c.seat]}: ${claimText(c)}`;
      label(g, clip(g, text, size, r.w - 16 - rw), r.x + 8, y, size, { align: 'left', bold: false, max: r.w - 16 - rw });
      if (right) label(g, right, r.x + r.w - 8, y, size, { align: 'right', color: c.wasBluff ? C.stamp : C.green });
      y += step;
    }
  }

  function hint(v: BluffView, now: number): string {
    const me = seatOfMine();
    if (v.over) return 'Case closed';
    if (v.reveal && v.resting) return now < stampAt(v.reveal.cards.length) ? `${v.names[v.reveal.caller]} doubts it. Cards up!` : v.reveal.wasBluff ? `${v.names[v.reveal.accused]} was lying` : `${v.names[v.reveal.accused]} told the truth`;
    if (asking(v)) return v.lastPlay!.seat === me ? 'Everybody may look: the cards are hidden' : 'Whoever doubts it taps their name';
    if (mayPlay()) {
      const n = picked();
      if (opening(v)) return n ? 'True or not: choose what you call them' : 'You start: tap the cards to put down';
      if (n) {
        const lie = [...chosen].some(([r, k]) => k > 0 && r !== v.declaredRank);
        return lie ? 'That will be a lie' : 'That is the truth';
      }
      return `Your turn: put cards down as ${rankWord(v.declaredRank!, 2)}, or pass`;
    }
    if (v.finished.includes(me)) return `You are out of cards: ${ordinal(v.finished.indexOf(me) + 1)} place`;
    if (canAct && mayCall(v, me)) return v.window.accepted.includes(me) ? 'You let it pass' : 'Do you believe it?';
    if (hand.length === 0) return 'Your last cards are down. Will anybody call?';
    return `${v.names[v.turn]} ${opening(v) ? 'starts a new round' : 'is thinking'}`;
  }

  function drawHand(g: CanvasRenderingContext2D, v: BluffView, l: Layout, now: number) {
    const hidden = asking(v);
    const wait = waiting(v, now) && before !== null;
    const show = wait ? groupUp(before!) : groups;
    const spots = handSlots(l, show.length);
    const w = l.handW;
    const act = mayPlay();
    slotAt = show.map((gr, i) => {
      const p = spots[i]!;
      const up = act ? (chosen.get(gr.rank) ?? 0) : 0;
      const n = gr.cards.length;
      const seen = Math.min(n, 4);
      const off = Math.min(2.6, w * 0.06);
      const true_ = act && !opening(v) && gr.rank === v.declaredRank;
      for (let k = 0; k < seen; k++) {
        const top = k === seen - 1;
        const at: Placed = motion.at(`h${seatOfMine()}:${gr.rank}:${k}`, { x: p.x + (seen - 1 - k) * off - (seen - 1) * off * 0.5, y: p.y - (seen - 1 - k) * off - (up ? l.lift * 0.75 : 0), angle: 0, w }, now, 120);
        if (hidden) drawCard(g, null, at.x, at.y, at.w);
        else face(g, gr.cards[Math.max(0, n - seen + k)]!, at, { highlight: top && up ? C.stamp : top && true_ ? C.lamp : null });
      }
      if (!hidden && (n > 1 || up)) drawBadge(g, p.x + w / 2 + 2, p.y + (w * CARD_RATIO) / 2 - (up ? l.lift * 0.75 : 0), up ? `${up}/${n}` : `×${n}`, Math.max(11.5, w * 0.3), up > 0);
      return { rank: gr.rank, box: { x: p.x - w / 2, y: p.y - (w * CARD_RATIO) / 2 - l.lift, w, h: w * CARD_RATIO + l.lift } };
    });
    if (!show.length && !v.over) label(g, 'No cards left', l.hand.x + l.hand.w / 2, l.hand.y + l.hand.h / 2, 16 * l.u, { color: C.folder });
  }

  // ------------------------------------------------------------------ table, touch and buttons

  const table = new CardTable(ctx.mount, drawTable, { skin: SKIN, drawStatic: (g, w, ht) => w >= 80 && ht >= 80 && paintDesk(g, w, ht, layoutFor(w, ht)) });
  table.wrap.classList.toggle('ts-many', ctx.localSeats.length > 2);
  const lamp = h('div', { class: 'ts-lamp', attrs: { 'aria-hidden': 'true' } });
  const fuse = h('div', { class: 'ts-fuse', attrs: { 'aria-hidden': 'true', hidden: '' } }, h('i'));
  table.pc.box.append(lamp, fuse);
  Promise.all([document.fonts?.load(`400 24px ${TITLE}`), document.fonts?.load(`400 14px ${TYPE}`), document.fonts?.load(`700 14px ${TYPE}`)]).then(
    () => table.pc.redraw(),
    () => undefined,
  );
  const coach = createCoach(table.pc.box, 'cg.bluff.coach', COACH);
  table.pc.box.append(h('button', { class: 'ts-tips', text: '?', attrs: { type: 'button', 'aria-label': 'Show the tips', title: 'Tips' }, on: { click: coach.show } }));

  const refresh = () => {
    updateBar();
    table.pc.redraw();
  };
  const refuse = (text: string) => {
    why = { text, until: performance.now() + WHY_MS };
    sounds.no();
    refresh();
  };
  const play = () => {
    const v = view;
    if (!v || !mayPlay()) return;
    const rank = claimRank(v);
    const n = picked();
    if (!n || !rank) return refuse('Choose at least one card first');
    const cards = groups.flatMap((gr) => gr.cards.slice(0, chosen.get(gr.rank) ?? 0));
    ctx.act(opening(v) ? { t: 'play', cards, rank } : { t: 'play', cards });
  };
  const pass = () => {
    if (mayPlay() && !opening(view!)) ctx.act({ t: 'pass' });
  };
  const call = () => {
    if (view && canAct && !asking(view) && mayCall(view, seatOfMine())) ctx.act({ t: 'call' });
  };
  const accept = () => {
    const v = view;
    if (!v) return;
    if (asking(v)) for (const s of doubters(v)) ctx.actAs(s, { t: 'accept' });
    else if (canAct && mayCall(v, seatOfMine())) ctx.act({ t: 'accept' });
  };
  /** Each tap adds one more card of that rank; after the last one they all go back. */
  const add = (rank: string) => {
    const v = view!;
    const gr = groups.find((x) => x.rank === rank);
    if (!gr) return;
    why = null;
    const n = chosen.get(rank) ?? 0;
    if (n < gr.cards.length && picked() >= v.maxPlay) {
      if (!n) return refuse(`${v.maxPlay} cards at most in one claim`);
      chosen.delete(rank);
    } else if (n === gr.cards.length) chosen.delete(rank);
    else chosen.set(rank, n + 1);
    if (!picked()) claim = null;
    sounds.pick();
    refresh();
  };
  const name = (r: string) => {
    claim = r;
    sounds.pick();
    refresh();
  };

  function updateBar() {
    const v = view;
    if (!v || v.over || v.resting) return table.bar.set([]);
    if (asking(v)) {
      const who = doubters(v);
      return table.bar.set([...who.map((s): BarButton => ({ label: `${v.names[s]} calls`, danger: true, onClick: () => ctx.actAs(s, { t: 'call' }) })), { label: 'Nobody', primary: true, hint: 'Enter', onClick: accept }]);
    }
    if (!canAct) return table.bar.set([]);
    const me = seatOfMine();
    const callable = mayCall(v, me);
    if (mayPlay()) {
      const n = picked();
      const rank = claimRank(v);
      const buttons: BarButton[] = [];
      if (callable) buttons.push({ label: 'Call bluff!', danger: true, hint: 'B', onClick: call });
      if (!opening(v)) buttons.push({ label: 'Pass', hint: 'P', onClick: pass });
      buttons.push({ label: n && rank ? `Say ${claimText({ count: n, rank })}` : 'Choose cards', primary: n > 0, disabled: !n, hint: n ? 'Enter' : undefined, onClick: play });
      return table.bar.set(buttons);
    }
    if (callable && !v.window.accepted.includes(me)) return table.bar.set([{ label: 'Call bluff!', danger: true, hint: 'B', onClick: call }, { label: 'Let it pass', hint: 'Enter', onClick: accept }]);
    table.bar.set([]);
  }

  const onDown = (e: PointerEvent) => {
    const v = view;
    if (!v || !L || !mayPlay()) return;
    const p = table.pc.point(e);
    if (opening(v)) {
      const i = rankKeys(L).findIndex((r) => inside(p, { x: r.x - 2, y: r.y - 2, w: r.w + 4, h: r.h + 4 }));
      if (i >= 0) return name(KEYS[i]!);
    }
    const pad = 3;
    const s = slotAt.find(({ box: r }) => inside(p, { x: r.x - pad, y: r.y, w: r.w + 2 * pad, h: r.h + pad }));
    if (s) add(s.rank);
  };
  const onMove = (e: PointerEvent) => {
    if (e.pointerType !== 'mouse' || !view || !L) return;
    const p = table.pc.point(e);
    const hot = mayPlay() && (slotAt.some((s) => inside(p, s.box)) || (opening(view) && rankKeys(L).some((r) => inside(p, r))));
    table.pc.canvas.style.cursor = hot ? 'pointer' : '';
  };
  table.pc.canvas.addEventListener('pointerdown', onDown);
  table.pc.canvas.addEventListener('pointermove', onMove);

  const onKey = (e: KeyboardEvent) => {
    const v = view;
    if (!v || v.over || !coach.el.hidden || table.pc.box.offsetParent === null || document.querySelector('.modal')) return;
    const tag = (e.target as HTMLElement | null)?.tagName;
    if (tag === 'INPUT' || tag === 'TEXTAREA' || tag === 'SELECT' || e.ctrlKey || e.metaKey || e.altKey) return;
    const k = e.key.toUpperCase();
    const rank = k === '1' || k === '0' ? 'T' : k;
    if (k === 'ENTER') {
      if (tag === 'BUTTON') return;
      if (asking(v)) accept();
      else if (mayPlay()) play();
      else if (canAct && mayCall(v, seatOfMine())) accept();
      else return;
    } else if (asking(v) || !canAct) return;
    else if (k === 'B') call();
    else if (k === 'P') pass();
    else if (mayPlay() && opening(v) && picked() > 0 && (k === 'ARROWRIGHT' || k === 'ARROWLEFT')) {
      const i = KEYS.indexOf(claimRank(v) ?? KEYS[0]!);
      name(KEYS[(i + (k === 'ARROWRIGHT' ? 1 : 12)) % 13]!);
    } else if (mayPlay() && rank.length === 1 && RANKS.includes(rank)) add(rank);
    else return;
    e.preventDefault();
  };
  window.addEventListener('keydown', onKey);

  // ------------------------------------------------------------------ what changed since the last view

  const setFuse = (v: BluffView, now: number) => {
    lamp.classList.toggle('on', v.window.open && !v.over);
    fuse.hidden = !v.window.open || v.over;
    if (fuse.hidden) return;
    const w = table.pc.box.clientWidth;
    const ht = table.pc.box.clientHeight;
    if (w < 80 || ht < 80) return;
    const s = layoutFor(w, ht).sheet;
    fuse.style.cssText = `left:${s.x + 8}px;top:${s.y + s.h - 13}px;width:${s.w - 16}px`;
    const bar = fuse.firstElementChild as HTMLElement;
    bar.style.animation = 'none';
    void bar.offsetWidth;
    bar.style.animation = `ts-burn ${v.window.limitMs}ms linear ${Math.round(fuseAt - now)}ms both`;
  };

  const animateChange = (p: BluffView | null, v: BluffView, moved: boolean) => {
    const now = performance.now();
    // The clock stood still while the device was handed over.
    if (moved && p && v.window.open && p.window.seq === v.window.seq) fuseAt += now - lastUpdate;
    lastUpdate = now;
    if (p && p.moves === v.moves) return;
    if (!p) {
      if (v.moves === 0) sounds.deal();
      else fuseAt = now;
      return;
    }
    if (v.moves < p.moves) {
      // Rematch.
      round++;
      sweep = null;
      revealAt = typeAt = -1e9;
      before = null;
      sounds.deal();
      return;
    }
    if (v.window.seq !== p.window.seq && v.lastPlay) {
      typeAt = fuseAt = now;
      sounds.card();
      const letters = claimText(v.lastPlay).length + 2;
      sounds.type(letters, TYPE_GAP);
    } else if (v.lastEvent?.t === 'pass' || v.lastEvent?.t === 'discard') sounds.pass();
    if (v.pile === 0 && p.pile > 0) {
      const call = !!v.reveal && !p.reveal;
      if (call) {
        const r = v.reveal!;
        revealAt = now;
        sounds.call();
        r.cards.forEach((_, i) => later(FLIP_AT + i * REVEAL_CARD_MS, () => sounds.card()));
        later(stampAt(r.cards.length) - now, () => {
          sounds.stamp(r.wasBluff);
          table.pc.redraw();
        });
        later(takeAt(r.cards.length) - now, () => {
          sounds.sweep();
          table.pc.redraw();
        });
        later(takeAt(r.cards.length) - now + FLY_MS + 40, () => table.pc.redraw());
        before = moved ? null : hand;
        sweep = { round, n: p.pile, to: r.loser, at: takeAt(r.cards.length) };
      } else sweep = { round, n: p.pile, to: -1, at: now };
      round++;
    }
    if (v.finished.length > p.finished.length && !v.over) later(v.resting ? 2200 : 100, () => sounds.out());
  };

  return {
    update(v, who, act) {
      // At the end the screen stays with whoever held the device.
      const next = who ?? viewer;
      const moved = next !== viewer;
      const prev = view;
      viewer = next;
      const mine = v.hands[seatOfMine()];
      const fresh = moved || !prev || prev.moves !== v.moves || act !== canAct;
      animateChange(prev, v, moved);
      view = v;
      hand = Array.isArray(mine) ? sortHand(mine) : [];
      groups = groupUp(hand);
      canAct = act;
      if (moved) {
        slotAt = [];
        before = null;
        table.pc.invalidateStatic();
      }
      // Keep a half-made choice while others act; drop it once it is no longer possible.
      if (fresh) why = null;
      if (moved || !prev || (prev.declaredRank === null) !== (v.declaredRank === null) || !myTurn()) {
        chosen = new Map();
        claim = null;
      }
      for (const [r, n] of chosen) if ((groups.find((x) => x.rank === r)?.cards.length ?? 0) < n) chosen.delete(r);
      if (fresh || moved) setFuse(v, performance.now());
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

/** Low to high, ace last, as in the hand. */
const KEYS = ['2', '3', '4', '5', '6', '7', '8', '9', 'T', 'J', 'Q', 'K', 'A'];

function groupUp(hand: readonly Card[]): { rank: string; cards: Card[] }[] {
  return KEYS.map((rank) => ({ rank, cards: hand.filter((c) => c[0] === rank) })).filter((g) => g.cards.length > 0);
}
