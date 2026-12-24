import { Motion } from '../../cards/anim';
import { seatColor } from '../../cards/colors';
import { CardTable, type BarButton } from '../../cards/controls';
import { cardLabel, type Card } from '../../cards/deck';
import { hitCard, inRect, type Placed, type Pt } from '../../cards/layout';
import { CARD_RATIO, drawCard, drawPile, drawSlot, roundRect } from '../../cards/render';
import { confirmDialog } from '../../ui/dialog';
import { h } from '../../ui/dom';
import { readStore, writeStore } from '../../ui/storage';
import type { GameUI, Seat, UICtx } from '../types';
import {
  C,
  clip,
  DISPLAY,
  drawFace,
  drawGroupLabel,
  drawLabel,
  drawLock,
  drawNameTag,
  drawPileRing,
  drawPunch,
  drawTray,
  fitting,
  paintCompartment,
  SKIN,
  suitText,
  textWidth,
  ticketShape,
  wrap,
} from './art';
import { eventText, INVALID_DECLARE_PENALTY, modeConfig, takenOpen, wildName, type IRAction, type IRSettings, type IRView } from './engine';
import { describeGroup, findFinish, groupBySuit, handNeeds, handPoints, suggestGroups, type GroupNote, type HandNeeds } from './hand';
import { dropSpot, layoutHand, moveCard, PILE_LABEL, tableLayout, type Box, type DropSpot, type HandLayout, type TableLayout } from './layout';
import { bestGrouping, classifyGroup, isWildJoker, validateDeclaration } from './melds';
import { renderDeal } from './results';
import { Scenery } from './scenery';
import { sounds } from './sounds';

interface Item {
  uid: number;
  card: Card;
}
interface Hit extends Placed {
  item: Item;
}
interface Drag {
  pointerId: number;
  start: Pt;
  at: Pt;
  uid: number;
  active: boolean;
  touch: boolean;
  /** Layout and sizes when the drag began: targets are read from it, so parting groups never make the target jump. */
  layout: HandLayout;
  sizes: number[];
  from: { group: number; index: number };
  spot: DropSpot | null;
  overPile: boolean;
  /** Above the hand: start a new group at the end. */
  above: boolean;
}
interface Flight {
  card: Card | null;
  from: Placed;
  to: Placed;
  start: number;
  toOpen: boolean;
}
/** What the player's own hand looks like right now; worked out once per change, not per frame. */
interface Reading {
  notes: GroupNote[];
  needs: HandNeeds;
  points: number;
  finish: [number, number] | null;
}

const REDUCED = typeof matchMedia !== 'undefined' && matchMedia('(prefers-reduced-motion: reduce)').matches;
const FLY_MS = REDUCED ? 0 : 340;
const PUNCH_MS = 520;
/** After the last move of a deal the table stays up this long before the result covers it. */
const ENDING_MS = 1000;
const COACH_KEY = 'cg.indian-rummy.coach';
const COACH: readonly [string, string][] = [
  ['Draw, then throw', 'Tap the deck or the open card to take one. Then drag a card onto the open pile, or tap it and choose Discard.'],
  ['Drag cards into groups', 'You need a pure run (one suit, in order, no joker), a second run, and every other card in a run or a set. The label under a group says what it still needs.'],
  ['Finish or get out', 'All 13 cards grouped? Tap Declare. A hopeless hand? Drop before you draw: it costs less than being caught.'],
];

export function createUI(ctx: UICtx<IRAction, IRSettings>): GameUI<IRView> {
  let view: IRView | null = null;
  let viewer: Seat | null = null;
  let canAct = false;
  let turnStart = performance.now();
  let uidSeq = 1;
  let selected = new Set<number>();
  /** Arrangement per local seat (pass & play keeps one for each person). */
  const arranged = new Map<Seat, Item[][]>();
  /** Where a card that just joined the hand comes from. */
  const origins = new Map<number, { p: Placed; delay: number }>();
  const motion = new Motion(REDUCED ? 0 : 240);
  let flights: Flight[] = [];
  /** Card shown on the open pile while the next one is still in the air. */
  let underOpen: Card | null = null;
  let throwFrom: Placed | null = null;
  /** Latest thing each other player did, shown under their name. */
  const deeds = new Map<Seat, string>();
  let freshUid = -1;
  let drag: Drag | null = null;
  let hits: Hit[] = [];
  let reading: Reading | null = null;
  let validSigs = new Set<string>();
  let punches: { sig: string; start: number }[] = [];
  let note = '';
  let noteTimer = 0;
  let endingTimer = 0;
  let ending = false;
  let sortBySuit = false;
  let confirmOpen = false;
  let clock: ReturnType<typeof setInterval> | null = null;
  let lay: TableLayout = tableLayout(360, 500, Math.max(1, ctx.players.length - 1));

  const others = Math.max(1, ctx.players.length - 1);
  const me = (): Seat => viewer ?? ctx.localSeats[0] ?? 0;
  const wild = (c: Card): boolean => !!view && isWildJoker(c, view.wildRank);
  const groups = (): Item[][] => arranged.get(me()) ?? [];
  const cardsOf = (gs: readonly (readonly Item[])[]): Card[][] => gs.map((g) => g.map((i) => i.card));
  const inHand = (): boolean => !!view && Array.isArray(view.hands[me()]) && !view.dropped[me()] && !view.eliminated[me()];
  const locked = (): Card | null => (view && view.turn === me() ? takenOpen(view) : null);
  const dragged = (): Item | undefined => (drag ? groups()[drag.from.group]?.[drag.from.index] : undefined);
  const chosen = (): Item[] => groups().flat().filter((i) => selected.has(i.uid));

  // ---------------------------------------------------------------- drawing

  const drawPiles = (g: CanvasRenderingContext2D, v: IRView, now: number) => {
    const { pileW: cw, wild: wp, deck, open } = lay;
    const labelY = deck.y + (cw * CARD_RATIO) / 2 + 3;
    const maxW = open.x - deck.x - 4;
    const mayDraw = canAct && !v.drawn && !ending;

    drawFace(g, v.wildCard, true, wp.x, wp.y, cw, { angle: -0.05 });
    drawLabel(g, fitting(g, [`${wildName(v.wildRank)} are jokers`, `Joker: ${wildName(v.wildRank)}`, `${wildName(v.wildRank)} wild`], maxW - 8, 13), wp.x, labelY, { bg: C.ticket, fg: C.ink, maxW });

    if (mayDraw) drawPileRing(g, deck.x, deck.y, cw, false);
    if (v.deck > 0) drawPile(g, v.deck, deck.x, deck.y, cw, { showCount: false });
    else drawSlot(g, deck.x, deck.y, cw, 'Reshuffle');
    drawLabel(g, v.deck > 0 ? `Deck ${v.deck}` : 'Reshuffle', deck.x, labelY, { maxW });

    const flying = flights.some((f) => f.toOpen && now < f.start + FLY_MS);
    const top = flying ? underOpen : v.open;
    const target = drag?.active && canThrow() && dragged()?.card !== locked();
    if ((mayDraw && !v.openLocked && v.open) || target) drawPileRing(g, open.x, open.y, cw, !!target && drag!.overPile);
    if (top) drawFace(g, top, wild(top), open.x, open.y, cw, { dim: v.openLocked && !flying });
    else drawSlot(g, open.x, open.y, cw);
    if (v.openLocked && !flying) drawLock(g, open.x + cw * 0.3, open.y - cw * 0.45, cw * 0.17);
    drawLabel(g, target ? 'Throw here' : v.openLocked && !flying ? fitting(g, ['Joker: stays here', 'Joker stays'], maxW - 8, 13) : 'Open pile', open.x, labelY, target ? { bg: C.ticket, fg: C.ink, maxW } : { maxW });
  };

  const drawOthers = (g: CanvasRenderingContext2D, v: IRView, now: number) => {
    lay.opps.forEach((b, k) => {
      const s = (me() + 1 + k) % v.names.length;
      const active = v.phase === 'play' && v.turn === s;
      const out = v.dropped[s]! || v.eliminated[s]!;
      const hand = v.hands[s]!;
      const count = typeof hand === 'number' ? hand : hand.length;
      if (lay.fans && !out) {
        const cw = 34;
        const step = Math.min(8, (b.w - cw - 16) / Math.max(1, count - 1));
        for (let i = 0; i < count; i++) drawCard(g, null, b.x + b.w / 2 + (i - (count - 1) / 2) * step, b.y - 6, cw, { shadow: i === 0 });
      }
      const score = v.scores[s]!;
      drawNameTag(g, b, {
        name: v.names[s]!,
        color: seatColor(s),
        sub: v.eliminated[s] ? [`${score} pts · out of the match`, `Out · ${score}`] : v.dropped[s] ? [`${score} pts · left the deal`, `${score} · dropped`, 'Dropped'] : active ? [`${score} pts · playing`, `${score} pts`] : [`${score} pts`],
        active,
        out,
        timer: active ? timeLeft(v, now) : undefined,
      });
      const deed = deeds.get(s);
      if (deed && !out) drawLabel(g, deed, b.x + b.w / 2, b.y + b.h - 2, { size: lay.fans ? 14 : 12, maxW: b.w, bg: v.last?.seat === s ? 'rgba(48,22,10,.95)' : 'rgba(48,22,10,.6)' });
    });
  };

  const timeLeft = (v: IRView, now: number): number | undefined =>
    v.turnLimitSec > 0 && v.phase === 'play' ? Math.max(0, 1 - (now - turnStart) / (v.turnLimitSec * 1000)) : undefined;

  const drawMe = (g: CanvasRenderingContext2D, v: IRView, now: number) => {
    const b = lay.me;
    const s = me();
    const active = v.phase === 'play' && v.turn === s && !ending;
    ticketShape(g, b, active ? C.ticket : v.dropped[s] || v.eliminated[s] ? '#cdbf9f' : C.paper);
    g.fillStyle = seatColor(s);
    g.fillRect(b.x + 5, b.y, 5, b.h);
    const y1 = b.y + b.h * 0.32;
    const y2 = b.y + b.h * 0.72;
    const left = Math.min(130, b.w * 0.3);
    suitText(g, clip(g, v.names[s]!, left - 18, 16), b.x + 15, y1, { size: 16, color: C.ink });
    suitText(g, `${v.scores[s]} pts`, b.x + 15, y2, { size: 14, weight: 500, color: C.ink });
    const x = b.x + left + 2;
    const w = b.x + b.w - x - 6;
    if (v.eliminated[s] || v.dropped[s]) {
      const text = v.eliminated[s] ? ['You are out of the match. You can keep watching.', 'You are out. Keep watching.', 'You are out'] : ['You left this deal. The next one starts soon.', 'You left this deal'];
      suitText(g, fitting(g, text, w, 15, 500), x, b.y + b.h / 2, { size: 15, weight: 500, color: C.ink });
    } else if (reading) {
      const { needs, points } = reading;
      const parts: [boolean, string[]][] = [
        [needs.pure, ['Pure run', 'Pure']],
        [needs.second, ['2nd run', '2nd']],
        [needs.grouped >= 13, [`${needs.grouped} of 13`, `${needs.grouped}/13`]],
      ];
      const size = w < 190 ? 13.5 : 15;
      const col = Math.min(120, w / 3);
      parts.forEach(([done, label], i) => {
        drawPunch(g, x + i * col + 6, y1, done);
        suitText(g, fitting(g, label, col - 19, size, 600), x + i * col + 16, y1 + 0.5, { size, weight: 600, color: C.ink });
      });
      const caught = [`If somebody declares now you take ${points}`, `Caught now: ${points} points`, `Caught: ${points}`];
      suitText(g, fitting(g, caught, w, 13.5, 500), x, y2, { size: 13.5, weight: 500, color: C.ink });
    }
    const t = active ? timeLeft(v, now) : undefined;
    if (t !== undefined) {
      g.fillStyle = 'rgba(58,33,16,.25)';
      g.fillRect(b.x + 10, b.y + b.h - 4, b.w - 10, 4);
      g.fillStyle = t < 0.25 ? '#c0271c' : C.green;
      g.fillRect(b.x + 10, b.y + b.h - 4, (b.w - 10) * t, 4);
    }
  };

  const promptText = (v: IRView): [string, boolean] => {
    if (note) return [note, true];
    if (ending) return [eventText(v), true];
    const n = selected.size;
    if (!inHand()) return [`${v.names[v.turn]} is playing`, false];
    if (canAct && !v.drawn) return [v.openLocked ? 'Your turn: draw from the deck' : 'Your turn: tap the deck or the open card', true];
    if (n > 1) return [`${n} cards chosen: tap Group to put them together`, true];
    if (canAct) {
      const one = chosen()[0];
      if (one && one.card === locked()) return [`You just took ${cardLabel(one.card)}, so throw another card`, true];
      if (one) return [`Throw ${cardLabel(one.card)}, or finish with it`, true];
      if (reading?.finish) return ['Your hand is complete: tap Declare', true];
      return ['Now throw a card onto the open pile', true];
    }
    if (v.last?.seat === me() && v.last.kind !== 'dealStart') return [eventText(v), false];
    return [`${v.names[v.turn]} is playing`, false];
  };

  const drawPrompt = (g: CanvasRenderingContext2D, v: IRView) => {
    const b = lay.prompt;
    const [text, strong] = promptText(v);
    const color = strong ? C.ticket : C.cream;
    if (lay.kind === 'side') {
      const lines = wrap(g, text, b.w, 16, Math.max(1, Math.floor(b.h / 18)), DISPLAY, 600);
      lines.forEach((t, i) => suitText(g, clip(g, t, b.w, 16, 600), b.x, b.y + 10 + i * 18, { size: 16, weight: 600, color }));
      return;
    }
    let size = lay.kind === 'wide' ? 20 : 17;
    while (size > 12 && textWidth(g, text, size, 600) > b.w) size -= 0.5;
    suitText(g, clip(g, text, b.w, size, 600), b.x + b.w / 2, b.y + b.h / 2, { size, weight: 600, color, align: 'center' });
  };

  const shownGroups = (): Item[][] => {
    const gs = groups();
    if (!drag?.active || drag.overPile || !drag.spot) return gs;
    return moveCard(gs, drag.from, drag.spot);
  };

  const drawHand = (g: CanvasRenderingContext2D, v: IRView, now: number) => {
    hits = [];
    const gs = shownGroups();
    if (gs.length === 0) return;
    const l = layoutHand(gs.map((x) => x.length), lay.hand, lay.kind === 'wide' ? 104 : 88);
    const ch = l.cw * CARD_RATIO;
    const dim = v.dropped[me()]! || v.eliminated[me()]!;
    const lock = locked();
    const moving = !!drag?.active;
    let floating: Item | null = null;
    gs.forEach((grp, gi) => {
      const p = l.groups[gi]!;
      const top = p.cy - ch / 2;
      const info = moving ? describeGroup(grp.map((i) => i.card), v.wildRank) : (reading?.notes[gi] ?? describeGroup(grp.map((i) => i.card), v.wildRank));
      if (!dim) drawTray(g, { x: p.x - 4, y: top - 4, w: p.w + 8, h: ch + 8 }, info.kind);
      grp.forEach((it, k) => {
        const lifted = drag?.uid === it.uid && moving;
        const isSel = selected.has(it.uid) && !moving;
        const target = { x: p.x + l.cw / 2 + k * p.step, y: p.cy - (isSel ? l.lift : 0), angle: 0, w: l.cw };
        const key = `c${it.uid}`;
        const o = origins.get(it.uid);
        if (o) {
          motion.from(key, o.p, o.delay);
          origins.delete(it.uid);
        }
        const q = motion.at(key, target, now);
        if (lifted) {
          floating = it;
          drawSlot(g, q.x, q.y, q.w);
          return;
        }
        drawFace(g, it.card, wild(it.card), q.x, q.y, q.w, { dim, highlight: isSel ? C.ticket : it.uid === freshUid ? '#ffffff' : null });
        if (it.card === lock) drawLock(g, q.x - q.w / 2 + Math.min(p.step / 2, q.w * 0.2), q.y + ch / 2 - q.w * 0.2, q.w * 0.14);
        hits.push({ ...q, item: it });
      });
      if (!dim) {
        const mid = p.x + p.w / 2;
        const y = p.cy + ch / 2 + 5;
        drawGroupLabel(g, mid, y, p.labelW, info.kind, info.title, info.detail, l.labelH > 30 ? 1.25 : 1);
        const sig = signature(grp);
        for (const pn of punches) if (pn.sig === sig) drawPunchFx(g, mid, y + 7, (now - pn.start) / PUNCH_MS);
      }
    });
    if (floating && drag) {
      // On touch the card floats above the finger, so it stays visible.
      const it: Item = floating;
      if (drag.above && !drag.overPile) {
        const b = lay.me;
        g.save();
        roundRect(g, b.x, b.y, b.w, b.h, 6);
        g.fillStyle = 'rgba(48,22,10,.92)';
        g.fill();
        g.setLineDash([6, 5]);
        g.lineWidth = 2;
        g.strokeStyle = C.ticket;
        g.stroke();
        g.restore();
        suitText(g, 'Let go to start a new group', b.x + b.w / 2, b.y + b.h / 2, { size: 17, color: C.ticket, align: 'center' });
      }
      drawFace(g, it.card, wild(it.card), drag.at.x, drag.at.y - (drag.touch ? ch * 0.45 : 6), l.cw * 1.08, { highlight: C.ticket });
    }
  };

  const drawPunchFx = (g: CanvasRenderingContext2D, x: number, y: number, t: number) => {
    if (t < 0 || t >= 1) return;
    g.save();
    g.globalAlpha = 1 - t;
    g.strokeStyle = C.ticket;
    g.lineWidth = 3;
    g.beginPath();
    g.arc(x, y, 8 + t * 26, 0, Math.PI * 2);
    g.stroke();
    g.fillStyle = C.paper;
    for (let i = 0; i < 7; i++) {
      const a = (i / 7) * Math.PI * 2 + 0.4;
      const d = 10 + t * 34;
      g.beginPath();
      g.arc(x + Math.cos(a) * d, y + Math.sin(a) * d + t * t * 26, 2.6, 0, Math.PI * 2);
      g.fill();
    }
    g.restore();
  };

  const drawSign = (g: CanvasRenderingContext2D, v: IRView) => {
    const b = lay.sign;
    const text = `Deal ${v.deal}${v.totalDeals ? ` of ${v.totalDeals}` : ''} · ${modeConfig(v.mode).label}`;
    const size = lay.kind === 'wide' ? 17 : 14;
    const w = textWidth(g, text, size) + 14;
    roundRect(g, b.x, b.y, w, b.h, 4);
    g.fillStyle = C.red;
    g.fill();
    g.lineWidth = 1.5;
    g.strokeStyle = C.ticket;
    g.stroke();
    suitText(g, text, b.x + 7, b.y + b.h / 2 + 1, { size, color: C.cream });
  };

  const drawTicket = (g: CanvasRenderingContext2D, v: IRView, b: Box) => {
    ticketShape(g, b, C.ticket);
    const x = b.x + 14;
    const right = b.x + b.w - 12;
    suitText(g, 'Points so far', x, b.y + 15, { size: 15, color: C.red });
    const line = Math.min(20, (b.h - 30) / v.names.length);
    const order = v.names.map((_, i) => i).sort((a, c) => v.scores[a]! - v.scores[c]!);
    order.forEach((s, i) => {
      const y = b.y + 30 + (i + 0.5) * line;
      const size = Math.min(16, line * 0.88);
      suitText(g, clip(g, v.names[s]!, b.w - 84, size, 600), x, y, { size, weight: 600, color: C.ink });
      suitText(g, v.eliminated[s] ? `${v.scores[s]} out` : String(v.scores[s]), right, y, { size, color: C.ink, align: 'right' });
    });
  };

  const draw = (g: CanvasRenderingContext2D, w: number, hgt: number, now: number) => {
    const v = view;
    if (!v || w < 40 || hgt < 40 || (v.phase !== 'play' && !ending)) return;
    drawSign(g, v);
    drawOthers(g, v, now);
    drawPiles(g, v, now);
    if (lay.ticket) drawTicket(g, v, lay.ticket);
    drawPrompt(g, v);
    drawMe(g, v, now);
    if (Array.isArray(v.hands[me()])) drawHand(g, v, now);

    flights = flights.filter((f) => now < f.start + FLY_MS);
    for (const f of flights) {
      const t = Math.max(0, Math.min(1, (now - f.start) / FLY_MS));
      const k = 1 - Math.pow(1 - t, 3);
      const x = f.from.x + (f.to.x - f.from.x) * k;
      const y = f.from.y + (f.to.y - f.from.y) * k - Math.sin(Math.PI * k) * 18;
      const cw = f.from.w + (f.to.w - f.from.w) * k;
      if (f.card) drawFace(g, f.card, wild(f.card), x, y, cw);
      else drawCard(g, null, x, y, cw);
    }
    punches = punches.filter((p) => now < p.start + PUNCH_MS);
    motion.endFrame();
    const left = Math.max(motion.remaining(now), ...flights.map((f) => f.start + FLY_MS - now), ...punches.map((p) => p.start + PUNCH_MS - now));
    if (left > 0) table.pc.animate(left + 20);
  };

  // ---------------------------------------------------------------- DOM around the canvas

  const helpBtn = h('button', { class: 'ir-help', text: '?', attrs: { type: 'button', 'aria-label': 'Show the tips', title: 'Tips' }, on: { click: () => showCoach(0) } });
  const coach = h('div', { class: 'ir-coach', attrs: { role: 'dialog', 'aria-label': 'Tips', hidden: '' } });
  let coachStep = 0;
  let scenery: Scenery | null = null;
  let dealEl: HTMLElement | null = null;

  const table = new CardTable(ctx.mount, draw, {
    skin: SKIN,
    drawStatic: (g, w, hgt) => {
      lay = tableLayout(w, hgt, others);
      paintCompartment(g, w, hgt, lay);
      scenery?.place(lay.win);
      helpBtn.style.left = `${lay.help.x}px`;
      helpBtn.style.top = `${lay.help.y}px`;
      placeCoach();
    },
  });
  const box = table.pc.box;
  const canvas = table.pc.canvas;
  scenery = new Scenery(box);
  canvas.setAttribute('role', 'img');
  box.append(helpBtn, coach);

  /** Next to what the tip is about, never on top of it. */
  const placeCoach = () => {
    const side = lay.kind === 'side';
    const s = coach.style;
    s.top = s.bottom = s.marginRight = '';
    if (coachStep === 0 && !side) s.top = `${lay.prompt.y}px`;
    else if (coachStep === 1) s.top = '6px';
    else s.bottom = '8px';
    if (coachStep === 2 && side) s.marginRight = '8px';
  };
  const showCoach = (i: number) => {
    coachStep = i;
    const last = i === COACH.length - 1;
    const done = () => {
      coach.hidden = true;
      writeStore(COACH_KEY, '1');
    };
    const btn = (text: string, fn: () => void, cls = '') => h('button', { class: `btn small ${cls}`, text, attrs: { type: 'button' }, on: { click: fn } });
    coach.hidden = false;
    coach.replaceChildren(
      h('h3', { text: COACH[i]![0] }),
      h('p', { text: COACH[i]![1] }),
      h('div', {}, last ? h('span', { text: `${i + 1} of ${COACH.length}` }) : btn('Skip tips', done), btn(last ? 'Got it' : `Next (${i + 1} of ${COACH.length})`, () => (last ? done() : showCoach(i + 1)), 'primary')),
    );
    placeCoach();
  };
  if (readStore(COACH_KEY) !== '1') showCoach(0);

  const say = (text: string, bad = false) => {
    note = text;
    clearTimeout(noteTimer);
    noteTimer = window.setTimeout(() => {
      note = '';
      table.pc.redraw();
    }, 2200);
    if (bad) sounds.no();
    table.pc.redraw();
  };

  // ---------------------------------------------------------------- the player's own arrangement

  const signature = (g: readonly Item[]): string => g.map((i) => i.uid).sort((a, b) => a - b).join(',');

  /** Recompute labels and points after the hand or its arrangement changed. `cheer`: punch newly finished groups. */
  const readHand = (cheer: boolean) => {
    const v = view;
    const hand = v?.hands[me()];
    if (!v || !Array.isArray(hand)) {
      reading = null;
      return;
    }
    const cs = cardsOf(groups());
    reading = {
      notes: cs.map((g) => describeGroup(g, v.wildRank)),
      needs: handNeeds(cs, v.wildRank),
      points: handPoints(hand, v.wildRank),
      finish: v.drawn && v.turn === me() ? findFinish(cs, v.wildRank, locked()) : null,
    };
    const now = new Set(groups().filter((_, i) => reading!.notes[i]!.kind !== 'invalid').map(signature));
    if (cheer) {
      const fresh = [...now].filter((s) => !validSigs.has(s));
      if (fresh.length) {
        sounds.punch();
        if (!REDUCED) punches.push(...fresh.map((sig) => ({ sig, start: performance.now() })));
      }
    }
    validSigs = now;
  };

  const setGroups = (gs: Item[][], cheer: boolean) => {
    arranged.set(me(), gs.filter((g) => g.length > 0));
    readHand(cheer);
    updateBar();
    table.pc.redraw();
  };

  /** Keep the player's arrangement when the hand changes; a drawn card goes to the loose pile at the end. */
  const reconcile = (seat: Seat, hand: readonly Card[], fresh: boolean, from: Placed | null) => {
    if (fresh || !arranged.has(seat)) {
      let i = 0;
      const gs = groupBySuit(hand, view!.wildRank).map((g) => g.map((card) => ({ uid: uidSeq++, card })));
      if (from && !REDUCED) for (const it of gs.flat()) origins.set(it.uid, { p: from, delay: 28 * i++ });
      arranged.set(seat, gs);
      return;
    }
    const left = hand.slice();
    const kept = arranged
      .get(seat)!
      .map((g) =>
        g.filter((it) => {
          const i = left.indexOf(it.card);
          if (i >= 0) left.splice(i, 1);
          return i >= 0;
        }),
      )
      .filter((g) => g.length > 0);
    if (left.length > 0) {
      const added = left.map((card) => ({ uid: uidSeq++, card }));
      const last = kept[kept.length - 1];
      if (last && kept.length > 4 && classifyGroup(last.map((i) => i.card), view!.wildRank) === 'invalid') last.push(...added);
      else kept.push(added);
      freshUid = added[added.length - 1]!.uid;
      if (from) for (const it of added) origins.set(it.uid, { p: from, delay: 0 });
    }
    arranged.set(seat, kept);
  };

  /** Lay the hand out as `target` groups, reusing the cards that are there so they glide to their places. */
  const regroup = (target: Card[][]) => {
    const pool = groups().flat();
    setGroups(target.map((g) => g.map((card) => pool.splice(pool.findIndex((i) => i.card === card), 1)[0]!)), true);
  };

  const doSort = () => {
    const v = view;
    const hand = v?.hands[me()];
    if (!v || !Array.isArray(hand)) return;
    selected.clear();
    sortBySuit = !sortBySuit;
    sounds.tuck();
    regroup(sortBySuit ? suggestGroups(hand, v.wildRank) : groupBySuit(hand, v.wildRank));
    say(sortBySuit ? 'Sorted into the best groups' : 'Sorted by suit');
  };

  const doGroup = () => {
    const pick = chosen();
    if (pick.length === 0) return;
    const rest = groups().map((g) => g.filter((i) => !selected.has(i.uid)));
    selected.clear();
    sounds.tuck();
    setGroups([...rest, pick], true);
  };

  // ---------------------------------------------------------------- moves

  const canThrow = (): boolean => !!view && canAct && view.phase === 'play' && view.drawn;

  const throwCard = (it: Item, from: Placed | null) => {
    if (!canThrow()) return;
    if (it.card === locked()) {
      say(`You just took ${cardLabel(it.card)}, so throw another card`, true);
      return;
    }
    throwFrom = from ?? motion.last(`c${it.uid}`, performance.now());
    selected.clear();
    ctx.act({ t: 'discard', card: it.card });
  };

  /** The card to finish with and the groups to show: the player's own if they work, else the best arrangement. */
  const plan = (): { discard: Item; groups: Card[][]; valid: boolean; sorted: boolean } | null => {
    const v = view;
    if (!v || !canThrow()) return null;
    const gs = groups();
    const sel = chosen();
    const fin = sel.length === 0 ? (reading?.finish ?? null) : null;
    const discard = sel.length === 1 ? sel[0]! : fin ? gs[fin[0]]![fin[1]]! : null;
    if (!discard || discard.card === locked()) return null;
    const mine = cardsOf(gs.map((g) => g.filter((i) => i !== discard)).filter((g) => g.length > 0));
    if (validateDeclaration(mine, v.wildRank)) return { discard, groups: mine, valid: true, sorted: false };
    const best = bestGrouping(mine.flat(), v.wildRank);
    if (best.deadwood.length === 0 && validateDeclaration(best.groups, v.wildRank)) return { discard, groups: best.groups, valid: true, sorted: true };
    return { discard, groups: mine, valid: false, sorted: false };
  };

  const doDeclare = async () => {
    const p = plan();
    if (!p || !view || confirmOpen) return;
    const n = handNeeds(p.groups, view.wildRank);
    const why = !n.pure ? 'there is no pure run' : !n.second ? 'there is no second run' : `only ${n.grouped} of 13 cards are in runs and sets`;
    confirmOpen = true;
    const ok = await confirmDialog({
      title: p.valid ? 'Declare and finish?' : 'This hand is not complete',
      text: p.valid
        ? `You throw ${cardLabel(p.discard.card)} and show your cards. ${p.sorted ? 'Sorted the right way, they are complete' : 'They are complete'}: you take 0 points.`
        : `If you throw ${cardLabel(p.discard.card)}, ${why}. Declaring now costs you ${INVALID_DECLARE_PENALTY} points.`,
      ok: p.valid ? 'Declare' : `Take ${INVALID_DECLARE_PENALTY} points`,
      cancel: 'Keep playing',
      danger: !p.valid,
    });
    confirmOpen = false;
    if (!ok || !canThrow()) return;
    throwFrom = motion.last(`c${p.discard.uid}`, performance.now());
    selected.clear();
    ctx.act({ t: 'declare', discard: p.discard.card, groups: p.groups });
  };

  const dropCost = (v: IRView): number => (v.hasDrawn[me()] ? modeConfig(v.mode).middleDrop : modeConfig(v.mode).firstDrop);

  const doDrop = async () => {
    const v = view;
    if (!v || !canAct || v.drawn || confirmOpen) return;
    confirmOpen = true;
    const cost = dropCost(v);
    const ok = await confirmDialog({
      title: `Drop for ${cost} points?`,
      text: `You leave this deal and take ${cost} points. If you stay and somebody declares, this hand would cost ${reading?.points ?? 80}.`,
      ok: 'Drop',
      cancel: 'Keep playing',
      danger: true,
    });
    confirmOpen = false;
    if (!ok || !canAct || !view || view.drawn || view.turnSeq !== v.turnSeq) return;
    selected.clear();
    ctx.act({ t: 'drop' });
  };

  const updateBar = () => {
    const v = view;
    const mine = v?.phase === 'play' && Array.isArray(v.hands[me()]);
    canvas.setAttribute('aria-label', v && mine ? `${promptText(v)[0]}. Your groups: ${cardsOf(groups()).map((g) => g.map(cardLabel).join(' ')).join('; ')}` : 'Card table');
    if (!v || v.phase === 'over' || (v.phase !== 'play' && ending)) return table.bar.set([]);
    if (v.phase === 'dealOver') return table.bar.set([{ label: `Start deal ${v.deal + 1}`, primary: true, disabled: !canAct, onClick: () => ctx.act({ t: 'next' }) }]);
    const play = inHand();
    const sel = chosen();
    const p = play ? plan() : null;
    const one = sel.length === 1 && canThrow() && sel[0]!.card !== locked();
    const buttons: BarButton[] = [
      { label: 'Sort', disabled: !play, onClick: doSort },
      { label: 'Group', disabled: !play || sel.length < 1, primary: sel.length > 1, onClick: doGroup },
      { label: 'Discard', primary: one && !(p?.valid ?? false), disabled: !one, onClick: () => throwCard(chosen()[0]!, null) },
      { label: 'Declare', primary: !!p?.valid, disabled: !p, onClick: () => void doDeclare() },
      { label: `Drop +${dropCost(v)}`, danger: true, disabled: !play || !canAct || v.drawn, onClick: () => void doDrop() },
    ];
    table.bar.set(buttons);
  };

  // ---------------------------------------------------------------- pointer

  const onDown = (e: PointerEvent) => {
    const v = view;
    if (!v || v.phase !== 'play' || drag) return;
    const p = table.pc.point(e);
    if (inHand()) {
      const i = hitCard(hits, p, 2);
      if (i >= 0) {
        const uid = hits[i]!.item.uid;
        const gs = groups();
        const group = gs.findIndex((g) => g.some((x) => x.uid === uid));
        const sizes = gs.map((g) => g.length);
        drag = {
          pointerId: e.pointerId,
          start: p,
          at: p,
          uid,
          active: false,
          touch: e.pointerType !== 'mouse',
          layout: layoutHand(sizes, lay.hand, lay.kind === 'wide' ? 104 : 88),
          sizes,
          from: { group, index: gs[group]!.findIndex((x) => x.uid === uid) },
          spot: null,
          overPile: false,
          above: false,
        };
        try {
          canvas.setPointerCapture(e.pointerId);
        } catch {
          /* synthetic events have no capture */
        }
        return;
      }
    }
    const { deck, open, pileW } = lay;
    const ph = pileW * CARD_RATIO;
    const on = (c: Pt) => inRect(p, c.x - pileW / 2 - 8, c.y - ph / 2 - 8, pileW + 16, ph + PILE_LABEL + 14);
    const onDeck = on(deck);
    const onOpen = on(open);
    if (!onDeck && !onOpen) return;
    if (!inHand()) return;
    if (!canAct) return say(`Wait: ${v.names[v.turn]} is playing`, true);
    if (v.drawn) {
      const sel = chosen();
      if (onOpen && sel.length === 1) return throwCard(sel[0]!, null);
      return say('You have drawn already. Throw a card', true);
    }
    if (onOpen && v.openLocked) return say('A thrown joker stays there: use the deck', true);
    if (onOpen && !v.open) return;
    ctx.act({ t: onDeck ? 'drawDeck' : 'drawOpen' });
  };

  const onMove = (e: PointerEvent) => {
    if (!drag || e.pointerId !== drag.pointerId) return;
    const p = table.pc.point(e);
    drag.at = p;
    if (!drag.active && Math.hypot(p.x - drag.start.x, p.y - drag.start.y) > (drag.touch ? 10 : 6)) drag.active = true;
    if (!drag.active) return;
    const { open, pileW } = lay;
    const ph = pileW * CARD_RATIO;
    drag.overPile = canThrow() && inRect(p, open.x - pileW / 2 - 14, open.y - ph / 2 - 14, pileW + 28, ph + PILE_LABEL + 28);
    const top = drag.layout.groups[0]!.cy - (drag.layout.cw * CARD_RATIO) / 2;
    drag.above = p.y < top - 12;
    drag.spot = drag.above ? { group: drag.sizes.length, index: 0, fresh: true } : dropSpot(drag.layout, drag.sizes, p, drag.from);
    table.pc.redraw();
  };

  const onUp = (e: PointerEvent) => {
    const d = drag;
    if (!d || e.pointerId !== d.pointerId) return;
    drag = null;
    if (e.type === 'pointercancel') return table.pc.redraw();
    const it = groups()[d.from.group]?.[d.from.index];
    if (!it || it.uid !== d.uid) return table.pc.redraw(); // the hand changed underneath (time ran out)
    if (!d.active) {
      if (selected.has(d.uid)) selected.delete(d.uid);
      else selected.add(d.uid);
      sounds.tuck();
      updateBar();
      return table.pc.redraw();
    }
    const at: Placed = { x: d.at.x, y: d.at.y - (d.touch ? d.layout.cw * 0.6 : 6), angle: 0, w: d.layout.cw * 1.08 };
    if (d.overPile) {
      throwCard(it, at);
      return table.pc.redraw();
    }
    if (!d.spot) return table.pc.redraw();
    sounds.tuck();
    // A selection made before the drag stays; the moved card is where the finger left it.
    setGroups(moveCard(groups(), d.from, d.spot), true);
  };

  canvas.addEventListener('pointerdown', onDown);
  canvas.addEventListener('pointermove', onMove);
  canvas.addEventListener('pointerup', onUp);
  canvas.addEventListener('pointercancel', onUp);

  // ---------------------------------------------------------------- updates

  const seatSpot = (s: Seat): Placed | null => {
    const n = ctx.players.length;
    const b = lay.opps[(s - me() + n) % n - 1];
    return b ? { x: b.x + b.w / 2, y: b.y + b.h / 2, angle: 0, w: 30 } : null;
  };

  /** Cards in the air and sounds for what just happened. */
  const playEvent = (prev: IRView, v: IRView) => {
    const e = v.last;
    if (!e) return;
    const now = performance.now();
    const openAt: Placed = { ...lay.open, angle: 0, w: lay.pileW };
    const deckAt: Placed = { ...lay.deck, angle: 0, w: lay.pileW };
    const mine = e.seat === me();
    const fly = (card: Card | null, from: Placed | null, to: Placed | null, toOpen: boolean) => {
      if (from && to && FLY_MS) flights.push({ card, from, to, start: now, toOpen });
      if (toOpen) underOpen = prev.open;
    };
    const names = seatSpot(e.seat);
    const label = e.card ? cardLabel(e.card) : '';
    switch (e.kind) {
      case 'drawDeck':
        sounds.slide();
        deeds.set(e.seat, 'drew');
        if (!mine) fly(null, deckAt, names, false);
        break;
      case 'drawOpen':
        sounds.slide();
        deeds.set(e.seat, `took ${label}`);
        if (!mine) fly(e.card ?? null, openAt, names, false);
        break;
      case 'discard':
      case 'timeout':
        sounds.land();
        deeds.set(e.seat, `threw ${label}`);
        fly(e.card ?? null, mine ? throwFrom : names, openAt, true);
        if (mine && e.kind === 'timeout') say(`Time ran out: ${label} was thrown for you`);
        break;
      case 'declare':
        sounds.horn();
        fly(e.card ?? null, mine ? throwFrom : names, openAt, true);
        break;
      case 'invalidDeclare':
        sounds.no();
        sounds.thud();
        break;
      case 'drop':
      case 'timeoutDrop':
        sounds.thud();
        break;
      case 'dealStart':
        break;
    }
    throwFrom = null;
  };

  const showDeal = () => {
    ending = false;
    if (!view || view.phase === 'play') return;
    dealEl?.remove();
    dealEl = renderDeal(view, me());
    box.append(dealEl);
    helpBtn.hidden = true;
    coach.hidden = true;
    if (view.phase === 'dealOver') sounds.clink();
    updateBar();
    table.pc.redraw();
  };

  return {
    update(v, who, act) {
      const prev = view;
      const sameEyes = who === viewer || v.phase === 'over';
      const newDeal = !prev || prev.deal !== v.deal || v.moves < prev.moves;
      if (!prev || v.turnSeq !== prev.turnSeq) turnStart = performance.now();
      if (newDeal) {
        arranged.clear();
        deeds.clear();
        flights = [];
        ending = false;
        clearTimeout(endingTimer);
        sortBySuit = false;
        sounds.rails();
      }
      if (newDeal || !sameEyes) {
        selected = new Set();
        validSigs = new Set();
        freshUid = -1;
        flights = [];
        drag = null;
        note = '';
      }
      view = v;
      if (v.phase !== 'over') viewer = who;
      canAct = act;
      scenery?.show(v.deal, lay.win);

      const seat = me();
      const moved = !!prev && !newDeal && prev.moves !== v.moves;
      if (moved && sameEyes) playEvent(prev, v);
      if (!moved && !newDeal && !sameEyes && v.last && v.last.seat !== seat && v.last.card) {
        deeds.set(v.last.seat, `${v.last.kind === 'drawOpen' ? 'took' : 'threw'} ${cardLabel(v.last.card)}`);
      }

      const hand = v.hands[seat];
      if (Array.isArray(hand)) {
        if (moved && (v.turn !== seat || !v.drawn)) freshUid = -1;
        const fromOpen = v.last?.kind === 'drawOpen';
        const from: Placed = { ...(fromOpen ? lay.open : lay.deck), angle: 0, w: lay.pileW };
        const before = groups();
        reconcile(seat, hand, newDeal, from);
        // The dragged card's place is remembered by index: drop the drag if the hand changed.
        if (drag && before !== groups() && signature(before.flat()) !== signature(groups().flat())) drag = null;
        const uids = new Set(groups().flat().map((i) => i.uid));
        for (const u of [...selected]) if (!uids.has(u)) selected.delete(u);
      }
      readHand(false);

      if (v.phase === 'play') {
        dealEl?.remove();
        dealEl = null;
        helpBtn.hidden = false;
      } else if (prev && prev.phase === 'play' && !newDeal) {
        ending = true;
        clearTimeout(endingTimer);
        endingTimer = window.setTimeout(showDeal, ENDING_MS);
      } else if (!ending && !dealEl) showDeal();

      if (v.turnLimitSec > 0 && v.phase === 'play') clock ??= setInterval(() => table.pc.redraw(), 250);
      else if (clock) {
        clearInterval(clock);
        clock = null;
      }
      updateBar();
      table.pc.redraw();
    },
    destroy() {
      if (clock) clearInterval(clock);
      clearTimeout(noteTimer);
      clearTimeout(endingTimer);
      canvas.removeEventListener('pointerdown', onDown);
      canvas.removeEventListener('pointermove', onMove);
      canvas.removeEventListener('pointerup', onUp);
      canvas.removeEventListener('pointercancel', onUp);
      table.destroy();
    },
  };
}
