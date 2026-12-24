/** Window Seat: the Klondike table. Layout in layout.ts, artwork in art.ts, the window in scenery.ts. */
import { Motion } from '../../cards/anim';
import { CardTable, type BarButton } from '../../cards/controls';
import { cardLabel, type Card } from '../../cards/deck';
import { inCard, inRect, type Placed, type Pt } from '../../cards/layout';
import { drawCard, drawCustomCard } from '../../cards/render';
import { createCoach } from '../../ui/coach';
import { confirmDialog, openModal, type ModalHandle } from '../../ui/dialog';
import { h } from '../../ui/dom';
import type { GameUI, UICtx } from '../types';
import { C, drawLift, drawMark, drawPath, label, measure, outline, paintFace, paintSeat, SKIN } from './art';
import {
  bestAutoMove,
  canMoveCards,
  canRecycle,
  cardsHome,
  FOUNDATION_IDS,
  formatTime,
  HOME_MS,
  TABLEAU_IDS,
  whyNot,
  whyNowhere,
  type DestId,
  type PileId,
  type SolitaireAction,
  type SolitaireSettings,
  type SolitaireView,
} from './engine';
import { columnSpots, computeLayout, wasteSpots, type Layout, type Rect } from './layout';
import { tableHabits } from './habits';
import { loadRecords, rainOn, saveFinish, stockRight } from './records';
import { WindowView } from './scenery';
import { Rain, sounds } from './sounds';

const FLY_MS = 230;
/** Cards on their way home take their time. */
const HOME_FLY_MS = 480;
const FLIP_MS = 220;
const DEAL_GAP = 26;
const NOTE_MS = 4200;
/** The last cascade: every card leaves the home piles for one closed deck. */
const CASCADE_AT = 650;
const CASCADE_GAP = 38;
const CASCADE_FLY = 950;
/** How often the light on the cloth is painted anew while the day passes. */
const LIGHT_STEPS = 13;

const COACH = [
  { title: 'Bring all cards home', text: 'Four home piles, one per suit, from ace up to king. In the columns you stack downwards, with red and black taking turns.' },
  { title: 'Tap or drag', text: 'Tap a card and it goes to the best place it fits. Or drag it, alone or with everything lying on it. The stock turns over with a tap.' },
  { title: 'No hurry', text: 'Undo takes back as many moves as you like, and Hint shows a move that leads to a win whenever it finds one. New deal, start again and give up are in the menu.' },
];

interface Hit {
  at: Placed;
  from: PileId;
  count: number;
  cards: Card[];
  step: number;
}
interface Drag extends Hit {
  id: number;
  start: Pt;
  cur: Pt;
  grab: Pt;
  active: boolean;
}

export function createUI(ctx: UICtx<SolitaireAction, SolitaireSettings>): GameUI<SolitaireView> {
  const calm = matchMedia('(prefers-reduced-motion: reduce)').matches;
  let view: SolitaireView | null = null;
  let canAct = false;
  let motion = new Motion(calm ? 0 : FLY_MS);
  let L: Layout | null = null;
  let right = stockRight();
  let hits: Hit[] = [];
  let drops: { id: DestId; box: Rect }[] = [];
  let drag: Drag | null = null;
  let stockPressed = false;
  let flips = new Map<Card, number>();
  let dealt = false;
  let fresh = true;
  let wonAt = -1e9;
  let lit = -1;
  let cursor: { pile: number; depth: number } | null = null;
  let menu: ModalHandle | null = null;
  let gone = false;

  // ------------------------------------------------------------------ drawing

  const paper = (g: CanvasRenderingContext2D, c: Card, p: Placed, now: number, highlight: string | null = null) => {
    const at = flips.get(c);
    const t = at === undefined ? 1 : (now - at) / FLIP_MS;
    if (t >= 1) {
      if (at !== undefined) flips.delete(c);
      drawCustomCard(g, c, (k, w, ht) => paintFace(k, c, w, ht), p.x, p.y, p.w, { angle: p.angle, highlight });
      return;
    }
    g.save();
    g.translate(p.x, p.y);
    g.scale(Math.max(0.05, Math.abs(1 - 2 * Math.max(0, t))), 1);
    if (t < 0.5) drawCard(g, null, 0, 0, p.w);
    else drawCustomCard(g, c, (k, w, ht) => paintFace(k, c, w, ht), 0, 0, p.w);
    g.restore();
  };
  const held = (from: PileId, fromEnd: number) => !!drag?.active && drag.from === from && fromEnd < drag.count;
  const mid = (r: Rect): Pt => ({ x: r.x + r.w / 2, y: r.y + r.h / 2 });
  const spot = (p: Pt): Placed => ({ x: p.x, y: p.y, angle: 0, w: L!.cw });
  const boxOf = (p: Pt): Rect => ({ x: p.x - L!.cw / 2, y: p.y - L!.ch / 2, w: L!.cw, h: L!.ch });

  /**
   * What can be tapped and where cards can be dropped. Taken from the position itself, not from the last picture, so a
   * quick second tap never hits a card that has already left.
   */
  const scan = () => {
    hits = [];
    drops = [];
    const v = view;
    if (!v || !L) return;
    const l = L;
    const ws = wasteSpots(l, v.waste.length);
    if (ws.length) hits.push({ at: ws[ws.length - 1]!, from: 'w', count: 1, cards: v.waste.slice(-1), step: 0 });
    v.foundations.forEach((pile, f) => {
      const id = FOUNDATION_IDS[f]!;
      const at = spot(l.home[f]!);
      drops.push({ id, box: boxOf(at) });
      if (pile.length) hits.push({ at, from: id, count: 1, cards: pile.slice(-1), step: 0 });
    });
    v.tableau.forEach((pile, col) => {
      const id = TABLEAU_IDS[col]!;
      const nd = pile.down.length;
      const spots = columnSpots(l, col, nd, pile.up.length);
      const step = pile.up.length > 1 ? spots[nd + 1]!.y - spots[nd]!.y : 0;
      pile.up.forEach((_, i) => hits.push({ at: spots[nd + i]!, from: id, count: pile.up.length - i, cards: pile.up.slice(i), step }));
      const first = boxOf(l.cols[col]!);
      drops.push({ id, box: { ...first, h: (spots[spots.length - 1]?.y ?? l.cols[col]!.y) + l.ch / 2 - first.y } });
    });
  };

  const draw = (g: CanvasRenderingContext2D, w: number, ht: number, now: number) => {
    const v = view;
    if (!v || w < 80 || ht < 80 || !L) return;
    const l = L;
    const flying: { c: Card | null; p: Placed }[] = [];
    /** Cards that still move are drawn last, above everything that lies still. */
    const put = (key: string, c: Card | null, goal: Placed) => {
      const p = motion.at(key, goal, now);
      if (p.x !== goal.x || p.y !== goal.y) flying.push({ c, p });
      else if (c) paper(g, c, p, now);
      else drawCard(g, null, p.x, p.y, p.w);
    };
    drawSill(g, v, l);
    const stock = spot(l.stock);

    // stock
    if (v.stock > 0) {
      const layers = Math.min(4, Math.ceil(v.stock / 7));
      for (let i = 0; i < layers; i++) drawCard(g, null, stock.x - i * 0.7, stock.y - i * 1.3, l.cw, { shadow: i === 0 });
      badge(g, String(v.stock), stock.x, stock.y + l.ch / 2 - l.cw * 0.2);
    } else if (v.wasteCount > 0) {
      const again = canRecycle(v);
      const s = Math.max(11, l.cw * 0.2);
      if (again) label(g, '↻', stock.x, stock.y - s * 0.6, l.cw * 0.6, { color: C.woodDeep });
      label(g, again ? 'again' : 'no more', stock.x, stock.y + (again ? l.cw * 0.42 : 0), s, { color: C.woodDeep, max: l.cw - 6 });
    }

    // waste
    const ws = wasteSpots(l, v.waste.length);
    v.waste.forEach((c, i) => {
      if (i === v.waste.length - 1 && held('w', 0)) return;
      motion.from(c, stock);
      put(c, c, ws[i]!);
    });

    // home piles
    v.foundations.forEach((pile, f) => {
      const id = FOUNDATION_IDS[f]!;
      const goal = spot(l.home[f]!);
      if (now >= wonAt && v.won) return;
      const n = pile.length - (held(id, 0) ? 1 : 0);
      if (!n) label(g, 'A', goal.x, goal.y, l.cw * 0.5, { color: 'rgba(95,71,48,.55)', title: true });
      const from = Math.max(0, n - 4);
      const still: Card[] = [];
      const moving: { c: Card; p: Placed }[] = [];
      for (let i = from; i < n; i++) {
        const c = pile[i]!;
        const p = motion.at(c, goal, now, calm ? 0 : HOME_FLY_MS);
        if (p.x !== goal.x || p.y !== goal.y) moving.push({ c, p });
        else still.push(c);
      }
      const base = still[still.length - 1] ?? (from > 0 ? pile[from - 1] : undefined);
      if (base) paper(g, base, goal, now);
      flying.push(...moving);
    });

    // columns
    v.tableau.forEach((pile, col) => {
      const id = TABLEAU_IDS[col]!;
      const nd = pile.down.length;
      const spots = columnSpots(l, col, nd, pile.up.length);
      pile.down.forEach((c, i) => {
        const key = `closed${col}:${i}`;
        if (fresh) motion.from(key, stock, (i * 7 + col) * DEAL_GAP);
        // After giving up the closed cards are open to look at.
        put(key, c, spots[i]!);
      });
      pile.up.forEach((c, i) => {
        const at = spots[nd + i]!;
        const count = pile.up.length - i;
        if (held(id, count - 1)) return;
        if (fresh) motion.from(c, stock, (nd * 7 + col) * DEAL_GAP);
        put(c, c, at);
      });
    });
    if (fresh && w > 1) fresh = false;

    for (const f of flying) {
      if (f.c) paper(g, f.c, f.p, now);
      else drawCard(g, null, f.p.x, f.p.y, f.p.w);
    }

    if (canAct && !v.over) {
      drawHint(g, v, l);
      if (cursor) drawCursor(g, v, l);
    }
    if (drag?.active) drawDrag(g, v, l, now);
    if (v.won) drawCascade(g, v, l, now);
    motion.endFrame();

    let left = motion.remaining(now);
    for (const at of flips.values()) left = Math.max(left, at + FLIP_MS - now);
    if (v.won) left = Math.max(left, wonAt + HOME_MS - now);
    if (left > 0) table.pc.animate(left + 20);
  };

  function badge(g: CanvasRenderingContext2D, text: string, x: number, y: number) {
    const size = Math.max(11, l0().cw * 0.21);
    const w = Math.max(size * 1.7, measure(g, text, size) + size * 0.8);
    g.fillStyle = C.paper;
    g.beginPath();
    g.ellipse(x, y, w / 2, size * 0.78, 0, 0, Math.PI * 2);
    g.fill();
    label(g, text, x, y + 0.5, size);
  }
  const l0 = () => L!;

  const DEAL_TEXT = {
    proven: ['This deal can be won', 'Can be won'],
    unproven: ['Not proven that this can be won', 'Not proven'],
    random: ['A random deal, may be unwinnable', 'Random deal'],
  } as const;

  function drawSill(g: CanvasRenderingContext2D, v: SolitaireView, l: Layout) {
    const r = l.info;
    const time = formatTime(v.elapsedMs);
    const two = r.h > 34;
    const size = two ? 12.5 : 14;
    const y = two ? r.y + r.h * 0.29 : r.y + r.h / 2;
    const color = '#fff6e2';
    const tw = measure(g, time, 14);
    const room = r.w - 36 - (two ? 0 : tw + 14);
    const [long, short] = DEAL_TEXT[v.deal];
    const text = measure(g, long, size) <= room ? long : short;
    drawMark(g, v.deal, r.x + 15, y, two ? 7.5 : 8.5);
    label(g, text, r.x + 29, y + 0.5, size, { align: 'left', color, max: room });
    if (two) label(g, time, r.x + r.w / 2, r.y + r.h * 0.72, 15, { color });
    else label(g, time, r.x + r.w - 10, y + 0.5, 14, { align: 'right', color });
  }

  /** Middle of the visible part of a card, for arrows. */
  const hitOf = (from: PileId, count: number) => hits.find((x) => x.from === from && x.count === count);
  const landing = (id: DestId): Rect => {
    const box = drops.find((d) => d.id === id)!.box;
    return { x: box.x, y: box.y + box.h - L!.ch, w: box.w, h: L!.ch };
  };
  const span = (hit: Hit): Rect => ({ x: hit.at.x - L!.cw / 2, y: hit.at.y - L!.ch / 2, w: L!.cw, h: L!.ch + hit.step * (hit.count - 1) });

  function drawHint(g: CanvasRenderingContext2D, v: SolitaireView, l: Layout) {
    const a = v.hint?.action;
    if (!a || drag?.active) return;
    if (a.t === 'draw') return outline(g, boxOf(l.stock), C.brick);
    if (a.t !== 'move') return;
    const hit = hitOf(a.from, a.count);
    if (!hit) return;
    const to = landing(a.to);
    outline(g, span(hit), C.brick);
    outline(g, to, C.brick, false);
    drawPath(g, { x: hit.at.x, y: hit.at.y - l.ch * 0.1 }, mid(to));
  }

  function drawDrag(g: CanvasRenderingContext2D, v: SolitaireView, l: Layout, now: number) {
    const d = drag!;
    const target = dropTarget(d);
    for (const x of drops) if (x.id !== d.from && canMoveCards(v, d.from, x.id, d.count)) outline(g, landing(x.id), C.mossDeep, target === x.id);
    const x = d.cur.x - d.grab.x;
    const y = d.cur.y - d.grab.y;
    const step = d.step || l.ch * 0.3;
    if (!calm) drawLift(g, x + 3, y + 5, l.cw, l.ch + step * (d.count - 1));
    d.cards.forEach((c, i) => {
      const p: Placed = { x, y: y + i * step, angle: 0, w: l.cw };
      motion.at(c, p, now, 0);
      paper(g, c, p, now);
    });
  }

  /** The evening ends with all cards drifting from the home piles into one closed deck. */
  function drawCascade(g: CanvasRenderingContext2D, v: SolitaireView, l: Layout, now: number) {
    const goal: Placed = { x: l.cols[3]!.x, y: (l.cols[3]!.y - l.ch / 2 + l.bottom) / 2 - l.ch * 0.1, angle: 0, w: l.cw * 1.15 };
    if (now < wonAt) return;
    let landed = 0;
    const air: { c: Card; p: Placed }[] = [];
    const left = [13, 13, 13, 13];
    for (let k = 0; k < 52; k++) {
      const f = k % 4;
      const t = calm ? 1 : (now - wonAt - k * CASCADE_GAP) / CASCADE_FLY;
      if (t <= 0) break;
      left[f]!--;
      if (t >= 1) {
        landed++;
        continue;
      }
      const c = v.foundations[f]![12 - (k >> 2)]!;
      const a = l.home[f]!;
      const e = t * t * (3 - 2 * t);
      const swing = Math.sin(e * Math.PI) * l.cw * (f - 1.5) * 1.5;
      air.push({ c, p: { x: Math.max(l.cw * 0.6, Math.min(table.pc.w - l.cw * 0.6, a.x + (goal.x - a.x) * e + swing)), y: a.y + (goal.y - a.y) * e + Math.sin(e * Math.PI) * l.ch * 0.5, angle: Math.sin(e * Math.PI) * (f - 1.5) * 0.4, w: l.cw * (1 + 0.15 * e) } });
    }
    left.forEach((n, f) => {
      if (n > 0) paper(g, v.foundations[f]![n - 1]!, spot(l.home[f]!), now);
    });
    for (let i = 0; i < Math.ceil(landed / 9); i++) drawCard(g, null, goal.x - i * 0.8, goal.y - i * 1.6, goal.w, { shadow: i === 0 });
    for (const x of air.reverse()) paper(g, x.c, x.p, now);
    if (landed === 52) label(g, 'All home', goal.x, Math.min(l.bottom - 12, goal.y + l.ch * 0.58 + 24), Math.max(24, l.cw * 0.42), { title: true });
  }

  const PILES: ('s' | PileId)[] = ['s', 'w', ...FOUNDATION_IDS, ...TABLEAU_IDS];
  function drawCursor(g: CanvasRenderingContext2D, v: SolitaireView, l: Layout) {
    const id = PILES[cursor!.pile]!;
    if (id === 's') return outline(g, boxOf(l.stock), C.ink);
    const hit = hitOf(id, id[0] === 't' ? Math.min(cursor!.depth, v.tableau[Number(id[1])]!.up.length) : 1);
    outline(g, hit ? span(hit) : id === 'w' ? boxOf(l.waste) : landing(id), C.ink);
  }

  // ------------------------------------------------------------------ table and DOM

  const table = new CardTable(ctx.mount, draw, {
    skin: SKIN,
    drawStatic: (g, w, ht) => {
      L = computeLayout(w, ht, right);
      paintSeat(g, w, ht, L, Math.max(0, lit) / (LIGHT_STEPS - 1));
      win.place(L.window);
      scan();
    },
  });
  const win = new WindowView(table.pc.box);
  table.pc.canvas.setAttribute('role', 'img');
  table.pc.canvas.setAttribute('aria-label', 'Solitaire table. Arrow keys choose a card, Enter plays it, space turns the stock.');

  const note = h('p', { class: 'ws-note', attrs: { role: 'status', hidden: '' } });
  let noteTimer: ReturnType<typeof setTimeout> | null = null;
  const say = (text: string | null) => {
    if (noteTimer) clearTimeout(noteTimer);
    noteTimer = null;
    note.hidden = !text;
    note.textContent = text ?? '';
    if (text) noteTimer = setTimeout(() => say(null), Math.max(NOTE_MS, text.length * 65));
  };
  const refuse = (text: string) => {
    sounds.no();
    say(text);
    table.pc.redraw();
  };

  const stuck = h(
    'section',
    { class: 'ws-stuck', attrs: { role: 'alert', hidden: '' } },
    h('h3', { text: 'No moves left' }),
    h('p', { text: 'No closed card can be turned and nothing from the stock fits. Take some moves back, or start again.' }),
    h(
      'div',
      { class: 'ws-row' },
      h('button', { class: 'btn primary', text: 'Undo', attrs: { type: 'button' }, on: { click: () => act({ t: 'undo' }) } }),
      h('button', { class: 'btn', text: 'Same deal again', attrs: { type: 'button' }, on: { click: () => act({ t: 'restart' }) } }),
      h('button', { class: 'btn', text: 'New deal', attrs: { type: 'button' }, on: { click: () => void newDeal() } }),
    ),
  );
  table.pc.box.append(note, stuck);
  const coach = createCoach(table.pc.box, 'cg.solitaire.coach', COACH);

  // ------------------------------------------------------------------ actions

  const playing = () => !!view && canAct && !view.over && !view.auto;
  function act(a: SolitaireAction) {
    if (playing()) ctx.act(a);
  }

  const rain = new Rain();
  /** The clock stands still while the app is in the background or a menu lies over the table. */
  const syncPause = () => {
    rain.set(!gone && rainOn() && !document.hidden);
    const want = document.hidden || !!menu;
    if (playing() && view!.paused !== want) ctx.act({ t: want ? 'pause' : 'resume' });
  };
  const during = (m: ModalHandle | null) => {
    menu = m;
    syncPause();
  };

  const endsStreak = (): string => {
    const n = loadRecords().streak;
    return n > 0 ? ` It ends your run of ${n} ${n === 1 ? 'win' : 'wins'}.` : '';
  };
  /** A deal that was started and left counts as not won. */
  const putAway = () => {
    if (view && !view.over && view.moves > 0) saveFinish(view.settings, { won: false, ms: view.elapsedMs, moves: view.moves });
  };
  const newDeal = async () => {
    if (!playing()) return;
    if (view!.moves > 0 && !(await confirmDialog({ title: 'Deal new cards?', text: `This deal then counts as not won.${endsStreak()}`, ok: 'New deal', cancel: 'Keep playing', danger: true }))) return;
    if (gone || !playing()) return;
    putAway();
    dealt = false;
    act({ t: 'new' });
  };
  const giveUp = async () => {
    if (!(await confirmDialog({ title: 'Give up this deal?', text: `All cards are turned over and the deal counts as not won.${endsStreak()}`, ok: 'Give up', cancel: 'Keep playing', danger: true }))) return;
    if (!gone) act({ t: 'resign' });
  };

  const openMenu = () => {
    if (!playing()) return;
    const go = (f: () => void) => () => {
      m.close();
      f();
    };
    const item = (text: string, f: () => void, cls = '', off = false) => {
      const b = h('button', { class: `btn ${cls}`, text, attrs: { type: 'button' }, on: { click: go(f) } });
      b.disabled = off;
      return b;
    };
    const m = openModal({
      title: 'Take a break',
      variant: 'small',
      transient: true,
      body: [
        h('p', { class: 'dim', text: 'The clock is standing still.' }),
        h('div', { class: 'ws-menu' }, item('Same deal from the start', () => act({ t: 'restart' }), '', view!.moves === 0), item('New deal', () => void newDeal()), item('Show the tips', () => coach.show())),
        tableHabits(() => {
          right = stockRight();
          syncPause();
          table.pc.invalidateStatic();
        }),
        h('div', { class: 'ws-giveup' }, item('Give up…', () => void giveUp(), 'danger')),
      ],
      footer: [h('button', { class: 'btn primary', text: 'Back to the table', attrs: { type: 'button' }, on: { click: () => m.close() } })],
      onClose: () => during(null),
    });
    during(m);
  };

  const updateBar = () => {
    const v = view;
    if (!v || v.over || v.auto) return table.bar.set([]);
    const buttons: BarButton[] = [{ label: 'Undo', onClick: () => act({ t: 'undo' }), disabled: !canAct || !v.canUndo, hint: 'Z' }];
    if (v.canAuto) buttons.push({ label: 'Send all home', primary: true, onClick: () => act({ t: 'auto' }), hint: 'F' });
    else buttons.push({ label: 'Hint', onClick: () => act({ t: 'hint' }), disabled: !canAct, hint: 'H' });
    buttons.push({ label: 'Menu', onClick: openMenu, disabled: !canAct });
    table.bar.set(buttons);
  };

  const turnStock = () => {
    const v = view!;
    if (v.stock > 0 || canRecycle(v)) act({ t: 'draw' });
    else refuse(v.wasteCount ? `The stock is used up: Vegas allows ${v.settings.draw === 1 ? 'one pass' : 'three passes'} through it.` : 'The stock is empty: every card is in play.');
  };
  const tap = (from: PileId, count: number) => {
    const v = view!;
    const to = bestAutoMove(v, from, count);
    if (to) act({ t: 'move', from, to, count });
    else refuse(whyNowhere(v, from, count));
  };

  // ------------------------------------------------------------------ pointer and keys

  const under = (d: Drag, all: boolean): DestId | null => {
    if (!view || !L) return null;
    const x = d.cur.x - d.grab.x;
    const y = d.cur.y - d.grab.y;
    let best: DestId | null = null;
    let near = Infinity;
    for (const { id, box } of drops) {
      if (id === d.from || (!all && !canMoveCards(view, d.from, id, d.count))) continue;
      const dx = Math.abs(x - (box.x + box.w / 2));
      const inside = dx < L.cw * 0.95 && y > box.y - L.ch * 0.4 && y < box.y + box.h + L.ch * 0.4;
      const far = Math.hypot(dx, y - (box.y + box.h - L.ch / 2));
      if (inside && far < near) {
        near = far;
        best = id;
      }
    }
    return best;
  };
  const dropTarget = (d: Drag) => under(d, false);

  const capture = (e: PointerEvent) => {
    try {
      table.pc.canvas.setPointerCapture(e.pointerId);
    } catch {
      /* not supported */
    }
  };
  const onDown = (e: PointerEvent) => {
    if (view?.won) {
      wonAt = Math.min(wonAt, performance.now() - HOME_MS); // show the end of the cascade
      return table.pc.redraw();
    }
    if (!playing() || !L || drag || e.button > 0) return;
    const p = table.pc.point(e);
    cursor = null;
    const s = boxOf(L.stock);
    if (inRect(p, s.x - 3, s.y - 3, s.w + 6, s.h + 6)) {
      stockPressed = true;
      return capture(e);
    }
    const hit = hits.reduce<Hit | null>((found, x) => (inCard(x.at, p, 3) ? x : found), null);
    if (!hit) {
      if (inRect(p, L.info.x, L.info.y, L.info.w, L.info.h)) say(ABOUT_DEAL[view!.deal]);
      return;
    }
    drag = { ...hit, id: e.pointerId, start: p, cur: p, grab: { x: p.x - hit.at.x, y: p.y - hit.at.y }, active: false };
    capture(e);
  };
  const onMove = (e: PointerEvent) => {
    if (!drag || e.pointerId !== drag.id) return;
    drag.cur = table.pc.point(e);
    if (!drag.active && Math.hypot(drag.cur.x - drag.start.x, drag.cur.y - drag.start.y) >= 7) {
      drag.active = true;
      sounds.lift();
    }
    if (drag.active) table.pc.redraw();
  };
  const onUp = (e: PointerEvent) => {
    if (stockPressed) {
      stockPressed = false;
      const s = boxOf(L!.stock);
      if (playing() && inRect(table.pc.point(e), s.x - 12, s.y - 12, s.w + 24, s.h + 24)) turnStock();
      return;
    }
    if (!drag || e.pointerId !== drag.id) return;
    const d = drag;
    d.cur = table.pc.point(e);
    drag = null;
    table.pc.redraw();
    if (!playing()) return;
    if (!d.active) return tap(d.from, d.count);
    const to = dropTarget(d);
    if (to) return act({ t: 'move', from: d.from, to, count: d.count });
    const over = under(d, true);
    const own = drops.find((x) => x.id === d.from)?.box;
    const back = own && Math.abs(d.cur.x - d.grab.x - own.x - own.w / 2) < own.w * 0.6;
    if (over && !back) refuse(whyNot(view!, d.from, over, d.count) ?? '');
    else sounds.settle();
  };
  const onCancel = () => {
    stockPressed = false;
    drag = null;
    table.pc.redraw();
  };

  const onKey = (e: KeyboardEvent) => {
    if (!playing() || document.querySelector('.modal-backdrop') || e.altKey) return;
    const t = e.target as HTMLElement | null;
    if (t?.closest?.('input, textarea, select')) return;
    const k = e.key.toLowerCase();
    if ((e.ctrlKey || e.metaKey) && k !== 'z') return;
    const onButton = !!t?.closest?.('button');
    if (k === 'z') {
      if (view!.canUndo) act({ t: 'undo' });
    } else if (k === 'h') act({ t: 'hint' });
    else if (k === 'f') {
      if (view!.canAuto) act({ t: 'auto' });
    } else if (k === ' ' && !onButton) turnStock();
    else if (k === 'arrowleft' || k === 'arrowright') {
      const step = k === 'arrowleft' ? PILES.length - 1 : 1;
      cursor = cursor ? { pile: (cursor.pile + step) % PILES.length, depth: 1 } : { pile: 6, depth: 1 };
    } else if ((k === 'arrowup' || k === 'arrowdown') && cursor) {
      const id = PILES[cursor.pile]!;
      const n = id[0] === 't' ? view!.tableau[Number(id[1])]!.up.length : 1;
      cursor = { ...cursor, depth: Math.max(1, Math.min(n, cursor.depth + (k === 'arrowup' ? 1 : -1))) };
    } else if (k === 'enter' && cursor && !onButton) {
      const id = PILES[cursor.pile]!;
      if (id === 's') turnStock();
      else {
        const n = id[0] === 't' ? view!.tableau[Number(id[1])]!.up.length : id === 'w' ? view!.waste.length : view!.foundations[Number(id[1])]!.length;
        if (n) tap(id, id[0] === 't' ? Math.min(cursor.depth, n) : 1);
      }
    } else return;
    e.preventDefault();
    table.pc.redraw();
  };

  const canvas = table.pc.canvas;
  canvas.addEventListener('pointerdown', onDown);
  canvas.addEventListener('pointermove', onMove);
  canvas.addEventListener('pointerup', onUp);
  canvas.addEventListener('pointercancel', onCancel);
  window.addEventListener('keydown', onKey);
  document.addEventListener('visibilitychange', syncPause);

  // ------------------------------------------------------------------ updates

  /** Turn over what was closed a moment ago, and pick the sound of the move. */
  const compare = (was: SolitaireView, v: SolitaireView) => {
    const now = performance.now();
    if (!calm) {
      v.tableau.forEach((p, i) => {
        const o = was.tableau[i]!;
        if (p.up[0] && p.down.length === o.down.length - 1 && !o.up.includes(p.up[0])) flips.set(p.up[0], now + 60);
      });
      if (v.stock < was.stock && !v.auto) for (const c of v.waste) if (!was.waste.includes(c)) flips.set(c, now);
    }
    const home = cardsHome(v);
    if (home > cardsHome(was)) sounds.home(home);
    else if (v.stock > was.stock) sounds.gather();
    else if (v.stock < was.stock) sounds.turn();
    else if (v.moves !== was.moves) sounds.settle();
  };

  const hintNote = (v: SolitaireView) => {
    const a = v.hint!.action;
    if (!a) return refuse(v.stuck ? 'Nothing moves any more. Undo takes you back.' : 'I see no move that helps. Try taking a few moves back.');
    const lead = v.hint!.sure ? 'This leads to a win: ' : 'I found no sure way to win from here. You could try: ';
    if (a.t === 'draw') return say(lead + (v.stock ? 'turn the stock.' : 'turn the waste over.'));
    if (a.t !== 'move') return;
    const from = a.from === 'w' ? v.waste.slice(-1) : a.from[0] === 'f' ? v.foundations[Number(a.from[1])]!.slice(-1) : v.tableau[Number(a.from[1])]!.up.slice(-a.count);
    const goal = a.to[0] === 'f' ? 'home' : v.tableau[Number(a.to[1])]!.up.length ? `onto the ${cardLabel(v.tableau[Number(a.to[1])]!.up.slice(-1)[0]!)}` : 'to the empty column';
    say(`${lead}${cardLabel(from[0]!)} ${goal}.`);
  };

  return {
    update(v, _viewer, mayAct) {
      const was = view;
      const next = !was || !dealt || (was.over && !v.over);
      view = v;
      canAct = mayAct;
      scan();
      if (next) {
        dealt = true;
        motion = new Motion(calm ? 0 : FLY_MS);
        flips = new Map();
        drag = null;
        cursor = null;
        fresh = true;
        say(null);
        if (!v.over) sounds.deal();
      } else if (was.moves !== v.moves || cardsHome(was) !== cardsHome(v) || was.stock !== v.stock) {
        // A second finger may have changed the board under a dragged card.
        drag = null;
        compare(was, v);
        say(null);
      }
      if (v.hint && v.hints !== was?.hints) hintNote(v);
      if (v.stuck && !was?.stuck) sounds.stuck();
      stuck.hidden = !v.stuck || v.over;
      if (v.over && was && !was.over) {
        say(null);
        saveFinish(v.settings, { won: v.won, ms: v.elapsedMs, moves: v.moves });
        if (v.won) {
          wonAt = performance.now() + (calm ? 0 : CASCADE_AT);
          sounds.won();
        }
      }
      const step = Math.round((cardsHome(v) / 52) * (LIGHT_STEPS - 1));
      if (step !== lit) {
        lit = step;
        win.light(step / (LIGHT_STEPS - 1));
        table.pc.invalidateStatic();
      }
      updateBar();
      syncPause();
      table.pc.redraw();
    },
    destroy() {
      putAway();
      gone = true;
      rain.set(false);
      if (noteTimer) clearTimeout(noteTimer);
      canvas.removeEventListener('pointerdown', onDown);
      canvas.removeEventListener('pointermove', onMove);
      canvas.removeEventListener('pointerup', onUp);
      canvas.removeEventListener('pointercancel', onCancel);
      window.removeEventListener('keydown', onKey);
      document.removeEventListener('visibilitychange', syncPause);
      table.destroy();
    },
  };
}

const ABOUT_DEAL = {
  proven: 'This deal has been played through to the end before it was dealt, so it can be won. That is about the deal as it was dealt, not about every position in it.',
  unproven: 'No way to win this deal was found in the time allowed. It may still be possible.',
  random: 'Nobody checked this deal. About one random deal in five cannot be won; “Only deals that can be won” in the settings avoids those.',
};
