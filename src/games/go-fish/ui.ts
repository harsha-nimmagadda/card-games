/**
 * Pocket Pond: the Go Fish table. Layout in layout.ts, artwork in art.ts, the timetable of an ask in engine.ts (`beats`).
 * Pattern for card-game UIs:
 *  - CardTable = canvas + DOM action bar. Draw everything in `draw` from the latest view; never mutate the view.
 *  - An ask is one event. `Shown` is what the table looked like before it; `stage()` moves it on beat by beat, so no
 *    number on the table gives the answer away before it is spoken.
 *  - Hit-test the same layout you drew. Only call ctx.act() when canAct; the shell routes it to the host / local engine.
 */
import { Motion } from '../../cards/anim';
import { seatColor } from '../../cards/colors';
import { CardTable } from '../../cards/controls';
import { CARD_RATIO, drawCard, drawCustomCard } from '../../cards/render';
import { createCoach } from '../../ui/coach';
import { h } from '../../ui/dom';
import type { GameUI, Seat, UICtx } from '../types';
import { C, drawBubble, drawFish, drawFloat, drawNote, drawPips, drawPlate, drawRings, drawShadow, drawSplash, label, paintFace, paintPond, SKIN, TEXT, TITLE, type Bubble } from './art';
import { beats, rankText, rankWords, type Beats, type GFAction, type GFEvent, type GFLast, type GFSettings, type GFView } from './engine';
import { computeLayout, handSlots, INFO_H, LIFT, slotBox, STEP, type Layout, type Rect, type Slot } from './layout';
import { sounds } from './sounds';

/** Low to high, ace last. */
const KEYS = ['2', '3', '4', '5', '6', '7', '8', '9', 'T', 'J', 'Q', 'K', 'A'];
const NOTE_MS = 2600;
const COACH = [
  { title: 'Collect all four', text: 'Every number is one kind of fish, and there are four of each. Get all four and they hang on your string. The most fish wins.' },
  { title: 'Ask a friend', text: 'Tap one of your cards, then tap a player. If they have some, they must give you all of them, and you ask again.' },
  { title: 'Go fish!', text: 'If they have none, you catch a card from the pond. Listen well: whoever asks for sevens has a seven!' },
];

/** What lies on the table: cards per seat, my cards by rank, strings, pond. */
interface Shown {
  sizes: number[];
  mine: Map<string, number>;
  books: string[][];
  deck: number;
}

const inside = (p: { x: number; y: number }, r: Rect, pad = 0) => p.x >= r.x - pad && p.x <= r.x + r.w + pad && p.y >= r.y - pad && p.y <= r.y + r.h + pad;
const mid = (r: Rect) => ({ x: r.x + r.w / 2, y: r.y + r.h / 2 });
/** The little head on a plate: lines are cast from there. */
const head = (r: Rect) => ({ x: r.x + r.h * 0.5, y: r.y + r.h / 2 });
const clamp01 = (x: number) => Math.max(0, Math.min(1, x));
const ease = (t: number) => t * t * (3 - 2 * t);
const lerp = (a: number, b: number, t: number) => a + (b - a) * t;

export function createUI(ctx: UICtx<GFAction, GFSettings>): GameUI<GFView> {
  let view: GFView | null = null;
  let viewer: Seat | null = null;
  let canAct = false;
  let rank: string | null = null;
  let target: Seat | null = null;
  /** The table before the latest ask, and when that ask began (null: nothing to act out). */
  let before: Shown | null = null;
  let startedAt = 0;
  let note: { text: string; until: number } | null = null;
  const calm = !!window.matchMedia?.('(prefers-reduced-motion: reduce)').matches;
  const motion = new Motion(calm ? 0 : 260);
  const timers = new Set<ReturnType<typeof setTimeout>>();

  let L: Layout | null = null;
  let Lkey = '';
  const me = (): Seat => viewer ?? ctx.localSeats[0] ?? 0;
  const layoutFor = (w: number, ht: number): Layout => {
    const n = view?.names.length ?? 4;
    const key = `${w}|${ht}|${n}|${me()}`;
    if (!L || key !== Lkey) {
      L = computeLayout(w, ht, n, me());
      Lkey = key;
    }
    return L;
  };
  const later = (ms: number, f: () => void) => {
    const id = setTimeout(() => {
      timers.delete(id);
      f();
      table.pc.redraw();
    }, ms);
    timers.add(id);
  };
  const quiet = () => {
    for (const t of timers) clearTimeout(t);
    timers.clear();
  };

  // ------------------------------------------------------------------ what lies on the table now

  const size = (v: GFView, s: Seat): number => {
    const x = v.hands[s]!;
    return typeof x === 'number' ? x : x.length;
  };
  const snapshot = (v: GFView): Shown => {
    const mine = new Map<string, number>();
    const hand = v.hands[me()];
    if (Array.isArray(hand)) for (const c of hand) mine.set(c[0]!, (mine.get(c[0]!) ?? 0) + 1);
    return { sizes: v.names.map((_, s) => size(v, s)), mine, books: v.books, deck: v.deck };
  };
  /** The table `t` ms into the latest ask. */
  const stage = (v: GFView, t: number): Shown => {
    const e = v.last;
    if (!before || !e) return snapshot(v);
    const b = beats(e);
    if (t >= b.end) return snapshot(v);
    const s: Shown = { sizes: before.sizes.slice(), mine: new Map(before.mine), books: before.books, deck: before.deck };
    const add = (r: string, k: number) => {
      const n = (s.mine.get(r) ?? 0) + k;
      if (n > 0) s.mine.set(r, n);
      else s.mine.delete(r);
    };
    if (e.got && t >= b.go) {
      s.sizes[e.target]! -= e.got;
      if (e.target === me()) add(e.rank, -e.got);
    }
    if (e.fished && t >= b.up) s.deck--;
    if (t >= b.land) {
      s.sizes[e.asker]! += e.got || (e.fished ? 1 : 0);
      if (e.asker === me()) {
        if (e.got) add(e.rank, e.got);
        else if (e.drew) add(e.drew[0]!, 1);
      }
    }
    if (e.books.length && t >= b.book) {
      s.sizes[e.asker]! -= 4 * e.books.length;
      if (e.asker === me()) for (const r of e.books) add(r, -4);
      if (t >= jumpEnd(b)) s.books = v.books;
    }
    return s;
  };
  const jumpEnd = (b: Beats) => b.end - 250;
  const ranksOf = (s: Shown): string[] => KEYS.filter((r) => s.mine.has(r));
  const elapsed = (now: number): number => (before ? now - startedAt : 1e9);

  const mayAsk = (): boolean => !!view && canAct && view.turn === me() && !view.resting;
  const targets = (v: GFView): Seat[] => v.names.map((_, s) => s).filter((s) => s !== me() && size(v, s) > 0);

  // ------------------------------------------------------------------ drawing

  const drawTable = (g: CanvasRenderingContext2D, w: number, ht: number, now: number) => {
    const v = view;
    if (!v || w < 80 || ht < 80) return;
    const l = layoutFor(w, ht);
    const t = elapsed(now);
    const e = v.last;
    const b = e ? beats(e) : null;
    const running = !!b && t < b.end;
    const s = stage(v, t);
    const choosing = mayAsk();

    if (!v.recent.length && v.known === null) label(g, 'Remember who asks for what!', 10, INFO_H / 2, 14, { align: 'left', max: w - 54 });
    // The fished card and the jumping fish need the room of the label.
    const busy = running && ((e!.books.length > 0 && t >= b!.book) || (!e!.got && e!.fished && t >= b!.up && t < b!.land));
    drawWater(g, l, s, now, !busy);
    v.names.forEach((name, seat) =>
      drawPlate(g, l.plates[seat]!, {
        seat,
        name,
        cards: s.sizes[seat]!,
        books: s.books[seat]!,
        color: seatColor(seat),
        mine: seat === me(),
        turn: !v.over && (running ? e!.asker === seat : v.turn === seat),
        asked: running ? e!.target === seat : choosing && target === seat,
        choice: choosing && !!rank && seat !== me() && s.sizes[seat]! > 0,
        compact: l.compact,
      }),
    );
    drawHand(g, v, l, s, t, now);
    drawTalk(g, v, l, t);
    if (running) act(g, v, l, e!, b!, t);
    if (note && now < note.until) drawNote(g, note.text, l.pond.x + l.pond.w / 2, l.water.y + l.water.h * 0.5, Math.max(13, 14.5 * l.u), l.pond.w - 8);
    else note = null;
    motion.endFrame();

    const left = Math.max(motion.remaining(now), running ? b!.end - t : 0, note ? note.until - now : 0);
    if (left > 0) table.pc.animate(left + 30);
  };

  function drawWater(g: CanvasRenderingContext2D, l: Layout, s: Shown, now: number, count: boolean) {
    const a = l.water;
    const n = Math.min(9, Math.ceil(s.deck / 4));
    const fw = Math.min(46 * l.u, a.w * 0.13);
    for (let i = 0; i < n; i++) {
      // They change places with every ask.
      const k = i * 0.382 + (view!.moves % 50) * 0.11;
      const x = a.x + fw + ((k * 1.7) % 1) * (a.w - 2 * fw);
      const y = a.y + a.h * (0.16 + ((i * 0.31) % 0.5));
      const p = motion.at(`fish${i}`, { x, y, angle: 0, w: fw }, now, calm ? 0 : 900);
      drawShadow(g, p.x, p.y, p.w, i % 2 === 0);
    }
    if (!count) return;
    const size = Math.max(12.5, 13.5 * l.u);
    const text = s.deck ? `${s.deck} ${s.deck === 1 ? 'card' : 'cards'} in the pond` : 'The pond is empty';
    label(g, text, a.x + a.w / 2, a.y + a.h - size * 0.75, size, { max: a.w - 80 * Math.min(1, l.u) });
  }

  function drawTalk(g: CanvasRenderingContext2D, v: GFView, l: Layout, t: number) {
    const at = (s: Seat) => mid(l.plates[s]!);
    if (mayAsk() && rank) {
      drawBubble(g, l.question, { name: target === null ? '' : v.names[target]!, small: target === null ? 'Tap a player to ask' : ', have you got', big: `any ${rankWords(rank)}?`, tone: 'ask', at: at(me()), t: 1 });
      return;
    }
    const e = v.last;
    if (!e) return;
    const b = beats(e);
    const pop = (from: number) => (calm ? (t >= from ? 1 : 0) : clamp01((t - from) / 200));
    const asker = at(e.asker);
    if (e.books.length && t >= b.book) drawBubble(g, l.question, { name: '', small: 'Look, that makes', big: `all four ${rankWords(e.books[0]!)}!`, tone: 'yes', at: asker, t: pop(b.book) });
    else drawBubble(g, l.question, { name: v.names[e.target]!, small: ', have you got', big: `any ${rankWords(e.rank)}?`, tone: 'ask', at: asker, t: pop(0) });
    const says: Pick<Bubble, 'name' | 'small' | 'at'> = { name: v.names[e.target]!, small: ' says', at: at(e.target) };
    if (e.got) drawBubble(g, l.answer, { ...says, big: `Yes, ${e.got}!`, tone: 'yes', t: pop(b.answer) });
    else if (e.lucky && t >= b.up) drawBubble(g, l.answer, { ...says, name: '', small: 'Go fish … and', big: 'Lucky!', tone: 'yes', t: pop(b.up) });
    else drawBubble(g, l.answer, { ...says, big: 'Go fish!', tone: 'no', t: pop(b.answer) });
  }

  const card = (g: CanvasRenderingContext2D, r: string | null, x: number, y: number, w: number, o: { angle?: number; highlight?: string | null } = {}) =>
    r ? drawCustomCard(g, r, (k, cw, ch) => paintFace(k, r, cw, ch), x, y, w, o) : drawCard(g, null, x, y, w, o);

  function drawHand(g: CanvasRenderingContext2D, v: GFView, l: Layout, s: Shown, t: number, now: number) {
    const ranks = ranksOf(s);
    const slots = handSlots(l, ranks.length);
    const e = v.last;
    const b = e ? beats(e) : null;
    ranks.forEach((r, i) => {
      const p = slots[i]!;
      const n = s.mine.get(r)!;
      // The rank being talked about stays up until the cards move.
      const spoken = !!b && t < b.land && e!.rank === r && (e!.asker === me() || (e!.target === me() && t >= b.answer));
      const up = (mayAsk() && rank === r) || spoken;
      const q = motion.at(`h${me()}:${r}`, { x: p.x, y: p.y - (up ? p.w * LIFT : 0), angle: 0, w: p.w }, now);
      const seen = Math.min(3, n);
      for (let k = 0; k < seen; k++) card(g, r, q.x + (k - (seen - 1) / 2) * STEP * q.w, q.y, q.w, { highlight: up ? C.goldfish : null });
      drawPips(g, p.x, p.y + p.w * (CARD_RATIO / 2 + 0.13), p.w, n);
    });
    if (!ranks.length) label(g, v.over ? 'All fish are caught' : 'No cards left', l.hand.x + l.hand.w / 2, l.hand.y + l.hand.h / 2, 17 * l.u, { title: true });
  }

  /** The moving part of an ask: cards that swim across, the line in the water, the big fish. */
  function act(g: CanvasRenderingContext2D, v: GFView, l: Layout, e: GFLast, b: Beats, t: number) {
    const home = head(l.plates[e.asker]!);
    const mine = e.asker === me();
    const small = Math.min(34 * l.u, l.plates[e.asker]!.h * 0.62);
    /** Where a card of this rank ends up: in its place in my hand, or at the plate. */
    const place = (r: string | null): Slot => {
      if (!mine || !r) return { ...home, w: small };
      const next = ranksOf(stage(v, b.land));
      return handSlots(l, next.length)[next.indexOf(r)] ?? { ...home, w: small };
    };
    const fishing = e.got === 0 && e.fished;

    if (e.got && t >= b.go && t < b.land) {
      const own = e.target === me() && before ? ranksOf(before) : null;
      const from = own ? handSlots(l, own.length)[own.indexOf(e.rank)]! : { ...mid(l.plates[e.target]!), w: small };
      const to = place(e.rank);
      const span = b.land - b.go;
      const w = Math.min(48 * l.u, l.water.h * 0.55);
      for (let i = 0; i < e.got; i++) {
        const k = calm ? 0.5 : ease(clamp01((t - b.go - i * span * 0.12) / (span * 0.76)));
        const c = mid(l.water);
        const wave = calm ? 0 : Math.sin(k * Math.PI * 4 + i) * 5 * l.u;
        // Through the middle of the pond.
        const x = lerp(lerp(from.x, c.x, k), lerp(c.x, to.x, k), k) + (i - (e.got - 1) / 2) * w * (calm ? 1.1 : 0.5) * 4 * k * (1 - k);
        const y = lerp(lerp(from.y, c.y, k), lerp(c.y, to.y, k), k) + wave;
        card(g, e.rank, x, y, k < 0.5 ? lerp(from.w, w, k * 2) : lerp(w, to.w, k * 2 - 1), { angle: wave * 0.02 });
      }
    }

    if (fishing && t >= b.go && t < b.land) {
      const fx = l.water.x + l.water.w * 0.5;
      const fy = l.water.y + l.water.h * 0.42;
      const r = Math.min(10 * l.u, l.water.h * 0.13);
      const throwMs = (b.bite - b.go) * 0.3;
      const k = calm ? 1 : clamp01((t - b.go) / throwMs);
      const dip = t >= b.bite;
      if (t < b.up) {
        const x = lerp(home.x, fx, k);
        const y = lerp(home.y, fy, k) - Math.sin(k * Math.PI) * 26 * l.u;
        const bob = calm || k < 1 ? 0 : dip ? r * 1.1 : Math.sin((t - b.go) / 130) * r * 0.22;
        line(g, home, { x, y: y + bob - r * 1.6 });
        if (dip) {
          // Under water: only the tip looks out.
          g.save();
          g.beginPath();
          g.rect(x - r * 3, y - r * 4, r * 6, r * 4.4);
          g.clip();
          drawFloat(g, x, y + bob, r);
          g.restore();
          drawRings(g, x, y + r * 0.4, r * 4, calm ? 0.3 : clamp01((t - b.bite) / (b.up - b.bite)));
        } else {
          drawFloat(g, x, y + bob, r);
          if (k >= 1) drawRings(g, x, y + r * 0.6, r * 3, calm ? 0.3 : clamp01((t - b.go - throwMs) / 600));
        }
      } else {
        const known = e.lucky ? e.rank : e.drew ? e.drew[0]! : null;
        const to = place(known);
        const big = Math.min((l.water.h * 0.92) / CARD_RATIO, 74 * l.u);
        const rise = calm ? 1 : ease(clamp01((t - b.up) / 260));
        const leave = calm ? 0 : ease(clamp01((t - b.land + 330) / 330));
        const cy = l.water.y + l.water.h * 0.5;
        const x = lerp(fx, to.x, leave);
        const y = lerp(lerp(fy + r * 2, cy, rise), to.y, leave);
        const w = lerp(lerp(big * 0.4, big, rise), to.w, leave);
        line(g, home, { x, y: y - (w * CARD_RATIO) / 2 });
        card(g, known, x, y, w, { highlight: e.lucky ? '#f7c948' : null });
        if (!calm) drawSplash(g, fx, fy + r, r * 1.6, clamp01((t - b.up) / 480));
      }
    }
    if (e.got === 0 && !e.fished && t >= b.go) drawNote(g, 'The pond is empty: no card', l.pond.x + l.pond.w / 2, l.water.y + l.water.h * 0.45, Math.max(13, 14.5 * l.u), l.pond.w - 8);

    if (e.books.length && t >= b.book && t < jumpEnd(b)) {
      const k = clamp01((t - b.book) / (jumpEnd(b) - b.book));
      const c = mid(l.water);
      const full = Math.min(l.pond.w * 0.5, l.water.h * 1.2, 210 * l.u);
      const grow = calm ? 1 : Math.min(1, k / 0.3);
      const away = calm ? 0 : ease(clamp01((k - 0.72) / 0.28));
      const x = lerp(c.x, home.x, away);
      const y = lerp(c.y + (1 - ease(grow)) * l.water.h * 0.4 - Math.sin(Math.min(1, k / 0.72) * Math.PI) * l.water.h * 0.06, home.y, away);
      if (!calm) drawSplash(g, c.x, l.water.y + l.water.h * 0.8, full * 0.16, clamp01(k / 0.4));
      drawFish(g, e.books[0]!, x, y, lerp(full * (0.35 + 0.65 * ease(grow)), small * 1.4, away), { turn: calm ? 0 : (1 - grow) * 0.5 + away * 0.3 });
    }
  }

  const line = (g: CanvasRenderingContext2D, from: { x: number; y: number }, to: { x: number; y: number }) => {
    g.strokeStyle = C.ink;
    g.lineWidth = 1.4;
    g.beginPath();
    g.moveTo(from.x, from.y);
    g.quadraticCurveTo((from.x + to.x) / 2, Math.min(from.y, to.y) - 8, to.x, to.y);
    g.stroke();
  };

  // ------------------------------------------------------------------ table, touch and buttons

  const table = new CardTable(ctx.mount, drawTable, { skin: SKIN, drawStatic: (g, w, ht) => w >= 80 && ht >= 80 && paintPond(g, w, ht, layoutFor(w, ht)) });
  const fonts = [`800 24px ${TITLE}`, `700 14px ${TEXT}`];
  Promise.all(fonts.map((f) => document.fonts?.load(f))).then(
    () => table.pc.redraw(),
    () => undefined,
  );
  const strip = h('button', { class: 'pp-strip', attrs: { type: 'button', 'aria-expanded': 'false', hidden: '' }, on: { click: () => openMemory(!!panel.hidden) } });
  const panel = h('div', { class: 'pp-memory', attrs: { role: 'dialog', 'aria-label': 'Who asked for what', hidden: '' }, on: { click: () => openMemory(false) } });
  const say = h('div', { class: 'pp-say', attrs: { 'aria-live': 'polite' } });
  table.pc.box.append(strip, panel, say);
  const coach = createCoach(table.pc.box, 'cg.go-fish.coach', COACH);
  table.pc.box.append(h('button', { class: 'pp-tips', text: '?', attrs: { type: 'button', 'aria-label': 'Show the tips', title: 'Tips' }, on: { click: coach.show } }));

  const openMemory = (on: boolean) => {
    panel.hidden = !on;
    strip.setAttribute('aria-expanded', String(on));
  };
  const nameOf = (v: GFView, s: Seat) => h('b', { text: v.names[s] ?? 'Player' });
  /** Who asked for what. Waits until an ask has been acted out: it would give the answer away. */
  function updateMemory(v: GFView) {
    const known = v.known;
    strip.hidden = known === null;
    if (known === null) return openMemory(false);
    const chips = v.recent.slice(-4).reverse();
    strip.replaceChildren(
      h('span', { class: 'pp-strip-title', text: chips.length ? 'Asked:' : 'Nobody has asked yet' }),
      ...chips.map((e) => h('span', { class: 'pp-chip' }, `${v.names[e.asker]} `, h('i', { text: rankText(e.rank) }))),
    );
    strip.setAttribute('aria-label', 'Who asked for what: open the list');
    const holders = known.flatMap((l, s) => (s !== me() ? [h('p', {}, nameOf(v, s), l.length ? ' still has ' : ' has not told us anything', ...l.map((r) => h('i', { text: rankText(r) })))] : []));
    const story = (e: GFEvent) => h('li', {}, nameOf(v, e.asker), ` asked ${v.names[e.target]} for ${rankWords(e.rank)}: `, h('span', { text: e.got ? `got ${e.got}` : e.lucky ? 'fished one!' : 'go fish' }));
    panel.replaceChildren(
      h('h3', { text: 'Who asked for what' }),
      ...holders,
      v.recent.length ? h('ul', {}, ...v.recent.slice().reverse().map(story)) : h('p', { text: 'The asks will be listed here.' }),
      h('button', { class: 'btn small primary', text: 'Close', attrs: { type: 'button' } }),
    );
  }

  const refresh = () => {
    updateBar();
    table.pc.redraw();
  };
  const refuse = (text: string) => {
    note = { text, until: performance.now() + NOTE_MS };
    sounds.no();
    refresh();
  };
  const send = () => {
    if (mayAsk() && rank && target !== null) ctx.act({ t: 'ask', target, rank });
  };
  const chooseRank = (r: string) => {
    note = null;
    rank = rank === r ? null : r;
    sounds.pick();
    refresh();
  };
  const choosePlayer = (s: Seat, now: boolean) => {
    const v = view!;
    if (size(v, s) === 0) return refuse(`${v.names[s]} has no cards to ask for`);
    note = null;
    target = s;
    if (now && rank) return send();
    sounds.pick();
    if (now) note = { text: 'Now tap the card you want more of', until: performance.now() + NOTE_MS };
    refresh();
  };

  function updateBar() {
    const v = view;
    if (!v || v.over || v.resting) return table.bar.set([]);
    if (!mayAsk()) return table.bar.set(canAct || v.turn === me() ? [] : [{ label: `${v.names[v.turn]} is thinking…`, disabled: true, onClick: () => undefined }]);
    if (rank && target !== null) return table.bar.set([{ label: `Ask ${v.names[target]} for ${rankWords(rank)}`, primary: true, hint: 'Enter', onClick: send }]);
    table.bar.set([{ label: rank ? 'Now tap a player' : 'Tap a card you want more of', disabled: true, onClick: () => undefined }]);
  }

  const spotAt = (p: { x: number; y: number }): { rank?: string; seat?: Seat } | null => {
    const v = view;
    if (!v || !mayAsk()) return null;
    // Not the layout of the last frame: that may still be the one of the player before (hand-off).
    const l = layoutFor(table.pc.w, table.pc.h);
    const ranks = ranksOf(snapshot(v));
    const i = handSlots(l, ranks.length).findIndex((s) => inside(p, slotBox(s), 3));
    if (i >= 0) return { rank: ranks[i]! };
    const seat = l.plates.findIndex((r, s) => s !== me() && inside(p, r, 3));
    return seat >= 0 ? { seat } : null;
  };
  const onDown = (e: PointerEvent) => {
    const hit = spotAt(table.pc.point(e));
    if (hit?.rank) chooseRank(hit.rank);
    else if (hit?.seat !== undefined) choosePlayer(hit.seat, true);
  };
  const onMove = (e: PointerEvent) => {
    if (e.pointerType === 'mouse') table.pc.canvas.style.cursor = spotAt(table.pc.point(e)) ? 'pointer' : '';
  };
  table.pc.canvas.addEventListener('pointerdown', onDown);
  table.pc.canvas.addEventListener('pointermove', onMove);

  const onKey = (e: KeyboardEvent) => {
    const v = view;
    if (!v || v.over || !coach.el.hidden || table.pc.box.offsetParent === null || document.querySelector('.modal')) return;
    const tag = (e.target as HTMLElement | null)?.tagName;
    if (tag === 'INPUT' || tag === 'TEXTAREA' || tag === 'SELECT' || e.ctrlKey || e.metaKey || e.altKey) return;
    if (e.key === 'Escape' && !panel.hidden) openMemory(false);
    else if (!mayAsk()) return;
    else {
      const k = e.key.toUpperCase();
      const r = k === '1' || k === '0' ? 'T' : k;
      if (k === 'ENTER') {
        if (tag === 'BUTTON') return;
        send();
      } else if (k === 'ARROWRIGHT' || k === 'ARROWLEFT') {
        const list = targets(v);
        const at = target === null ? (k === 'ARROWRIGHT' ? -1 : 0) : list.indexOf(target);
        choosePlayer(list[(at + (k === 'ARROWRIGHT' ? 1 : list.length - 1)) % list.length]!, false);
      } else if (KEYS.includes(r) && snapshot(v).mine.has(r)) chooseRank(r);
      else return;
    }
    e.preventDefault();
  };
  window.addEventListener('keydown', onKey);

  // ------------------------------------------------------------------ what changed since the last view

  const perform = (v: GFView, e: GFLast) => {
    const b = beats(e);
    sounds.ask();
    later(b.answer, () => (e.got ? sounds.yes() : sounds.goFish()));
    if (e.got) later(b.go, () => sounds.swim());
    else if (e.fished) {
      later(b.go, () => sounds.cast());
      later(b.bite, () => {
        sounds.bite();
        sounds.reel(b.up - b.bite);
      });
      later(b.up, () => (e.lucky ? sounds.lucky() : sounds.out()));
    }
    later(b.land, () => {
      sounds.land();
      const who = v.names[e.asker];
      const got = e.got ? `${v.names[e.target]} gives ${who} ${e.got}` : !e.fished ? 'Go fish, but the pond is empty' : e.lucky ? `Go fish. ${who} fished the card they wanted` : e.drew ? `Go fish. You caught: ${rankText(e.drew[0]!)}` : `Go fish. ${who} takes a card`;
      say.textContent = `${got}.${e.books.length ? ` ${who} has all four ${rankWords(e.books[0]!)}.` : ''}`;
    });
    if (e.books.length) later(b.book, () => sounds.book());
    later(b.end, () => {
      if (e.refills.includes(me())) note = { text: 'Out of cards: you took one from the pond', until: performance.now() + NOTE_MS };
    });
  };

  return {
    update(v, who, act) {
      // At the end the screen stays with whoever held the device.
      const next = who ?? viewer;
      const moved = next !== viewer;
      const prev = view;
      viewer = next;
      if (moved || !prev || v.moves !== prev.moves) {
        quiet();
        // Act the ask out only for somebody who saw the table before it.
        const follows = !!prev && !moved && v.moves === prev.moves + 1 && !!v.last;
        before = follows ? snapshot(prev) : null;
        startedAt = performance.now();
        note = null;
        rank = null;
        target = null;
        if (follows) perform(v, v.last!);
        else if (v.moves === 0) sounds.deal();
      }
      view = v;
      canAct = act;
      if (moved) {
        openMemory(false);
        table.pc.invalidateStatic();
      }
      if (!v.resting) updateMemory(v);
      if (mayAsk()) {
        const list = targets(v);
        if (target !== null && !list.includes(target)) target = null;
        if (list.length === 1) target = list[0]!;
      } else rank = target = null;
      refresh();
    },
    destroy() {
      quiet();
      window.removeEventListener('keydown', onKey);
      table.pc.canvas.removeEventListener('pointerdown', onDown);
      table.pc.canvas.removeEventListener('pointermove', onMove);
      table.destroy();
    },
  };
}
