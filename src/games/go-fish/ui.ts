/**
 * Go Fish UI: the REFERENCE for card-game UIs. Pattern:
 *  - CardTable = felt canvas + DOM action bar. Draw everything in `draw` from the latest view; never mutate the view.
 *  - Every card has a stable key, and Motion makes it glide to its layout position (deal / take / give animations).
 *  - Hit-test the same placements you drew (keep them in `hits` during draw).
 *  - Only call ctx.act() when canAct; the shell routes it to the host / local engine.
 */
import { keysFor, Motion } from '../../cards/anim';
import { seatColor } from '../../cards/colors';
import { CardTable } from '../../cards/controls';
import { cardLabel, sortHand, type Card } from '../../cards/deck';
import { cardWidth, fan, hitCard, seatSpots, type Placed, type Pt } from '../../cards/layout';
import { CARD_RATIO, drawCard, drawPile, drawSeatPlate, feltText, GOLD } from '../../cards/render';
import type { GameUI, Seat, UICtx } from '../types';
import type { GFAction, GFSettings, GFView } from './engine';

const rankName = (r: string) => cardLabel(r + 'S').slice(0, -1);

export function createUI(ctx: UICtx<GFAction, GFSettings>): GameUI<GFView> {
  let view: GFView | null = null;
  let viewer: Seat | null = null;
  let canAct = false;
  let selected: string | null = null; // selected rank
  let lastMoves = -1;
  const motion = new Motion(320);
  // Hit areas from the last draw.
  let handHits: (Placed & { card: Card })[] = [];
  let plateHits: { seat: Seat; x: number; y: number; w: number; h: number }[] = [];
  let deckPos: Placed = { x: 0, y: 0, angle: 0, w: 60 };
  let spots: Pt[] = [];

  const draw = (g: CanvasRenderingContext2D, w: number, h: number, now: number) => {
    const v = view;
    if (!v) return;
    const n = v.hands.length;
    const me = viewer ?? ctx.localSeats[0] ?? 0;
    const cw = cardWidth(w, h);
    const small = Math.round(cw * 0.5);
    spots = seatSpots(n, me, w, h, { rx: 0.38, ry: 0.36, cy: 0.42 });
    deckPos = { x: w / 2 - cw * 0.7, y: h * 0.42, angle: 0, w: cw };
    plateHits = [];

    // Deck + last event.
    drawPile(g, v.deck, deckPos.x, deckPos.y, cw);
    if (v.last) {
      const e = v.last;
      const text = e.got > 0 ? `${v.names[e.target]} gave ${e.got}× ${rankName(e.rank)}` : e.lucky ? `Lucky catch: ${rankName(e.rank)}!` : `Go fish! (${rankName(e.rank)})`;
      feltText(g, text, w / 2 + cw * 0.55, deckPos.y - 8, { size: Math.max(12, cw * 0.2), align: 'left', maxWidth: w / 2 - cw * 0.8 });
      feltText(g, `${v.names[e.asker]} asked ${v.names[e.target]}`, w / 2 + cw * 0.55, deckPos.y + 14, { size: Math.max(11, cw * 0.16), color: '#b9c4b5', align: 'left', weight: 500, maxWidth: w / 2 - cw * 0.8 });
    }

    // Opponents: mini face-down fans (or face-up at the end) + name plate.
    for (let s = 0; s < n; s++) {
      if (s === me) continue;
      const sp = spots[s]!;
      const hand = v.hands[s]!;
      const count = typeof hand === 'number' ? hand : hand.length;
      const places = fan(count, sp.x, sp.y - small * 0.5, small, Math.min(w * 0.3, 160));
      const keys = typeof hand === 'number' ? places.map((_, i) => `o${s}:${i}`) : keysFor(hand, `o${s}:`);
      places.forEach((p, i) => {
        motion.from(keys[i]!, deckPos);
        const q = motion.at(keys[i]!, p, now);
        drawCard(g, typeof hand === 'number' ? null : hand[i]!, q.x, q.y, q.w, { angle: q.angle });
      });
      const plate = { name: v.names[s] ?? `P${s + 1}`, color: seatColor(s), sub: `${count} cards · ${v.books[s]!.length} books`, active: !v.over && v.turn === s, bot: ctx.players[s]?.kind === 'bot' };
      const sz = drawSeatPlate(g, plate, sp.x, sp.y + small * 0.45, Math.min(1, w / 420));
      plateHits.push({ seat: s, x: sp.x - sz.w / 2, y: sp.y + small * 0.45 - sz.h / 2, w: sz.w, h: sz.h });
      // While choosing a target, outline the plates you can ask.
      if (canAct && selected && count > 0) {
        g.save();
        g.strokeStyle = GOLD;
        g.setLineDash([4, 3]);
        g.lineWidth = 1.5;
        g.strokeRect(sp.x - sz.w / 2 - 4, sp.y + small * 0.45 - sz.h / 2 - 4, sz.w + 8, sz.h + 8);
        g.restore();
      }
    }

    // My hand (or seat 0's at the end of a spectated game).
    const mine = v.hands[me];
    const hand = Array.isArray(mine) ? sortHand(mine, { bySuit: false }) : [];
    const handY = h - (cw * CARD_RATIO) / 2 - cw * 0.32 - 6; // room for the fan's arc
    const places = fan(hand.length, w / 2, handY, cw, w - 24, { arc: 0.6 });
    const keys = keysFor(hand, 'me:');
    // New cards fly in from where they came from: the player who gave them, else the deck.
    const origin = v.last && v.last.asker === me && v.last.got > 0 ? { ...deckPos, x: spots[v.last.target]!.x, y: spots[v.last.target]!.y } : deckPos;
    handHits = [];
    places.forEach((p, i) => {
      const c = hand[i]!;
      const lift = selected === c[0] ? cw * 0.28 : 0;
      motion.from(keys[i]!, origin, lastMoves < 0 ? i * 60 : 0);
      const q = motion.at(keys[i]!, { ...p, y: p.y - lift }, now);
      drawCard(g, c, q.x, q.y, q.w, { angle: q.angle, highlight: lift ? GOLD : null });
      handHits.push({ ...q, card: c });
    });
    const myPlate = { name: v.names[me] ?? 'You', color: seatColor(me), sub: `${v.books[me]!.length} books`, active: !v.over && v.turn === me, bot: ctx.players[me]?.kind === 'bot' };
    drawSeatPlate(g, myPlate, w / 2, handY - cw * CARD_RATIO * 0.5 - 26, Math.min(1, w / 420));

    // My books: one face-up card per book, top-left of my hand.
    v.books[me]!.forEach((r, i) => drawCard(g, r + 'S', 14 + small / 2 + i * small * 0.4, handY - cw * CARD_RATIO * 0.5 - 30 - small * 0.2, small * 0.9));

    if (canAct && !selected) feltText(g, 'Tap a card to choose a rank to ask for', w / 2, handY - cw * CARD_RATIO * 0.5 - 58, { size: 13, color: GOLD });
    motion.endFrame();
    if (motion.busy(now)) table.pc.animate(motion.remaining(now));
  };

  const table = new CardTable(ctx.mount, draw);

  const askAction = (target: Seat) => {
    if (!canAct || !selected || !view) return;
    ctx.act({ t: 'ask', target, rank: selected });
    selected = null;
  };

  const updateBar = () => {
    const v = view;
    if (!v || !canAct || v.over) return table.bar.set([]);
    const me = viewer ?? 0;
    if (!selected) return table.bar.set([{ label: 'Pick a card to ask for', onClick: () => undefined, disabled: true }]);
    const targets = v.hands.map((hd, i) => ({ i, count: typeof hd === 'number' ? hd : hd.length })).filter((t) => t.i !== me && t.count > 0);
    table.bar.set(targets.map((t) => ({ label: `Ask ${v.names[t.i]} for ${rankName(selected!)}s`, primary: targets.length === 1, onClick: () => askAction(t.i) })));
  };

  const onDown = (e: PointerEvent) => {
    if (!canAct || !view) return;
    const p = table.pc.point(e);
    const plate = plateHits.find((r) => p.x >= r.x && p.x <= r.x + r.w && p.y >= r.y && p.y <= r.y + r.h);
    if (plate && selected) return askAction(plate.seat);
    const i = hitCard(handHits, p);
    if (i >= 0) {
      const r = handHits[i]!.card[0]!;
      selected = selected === r ? null : r;
      ctx.sound('click');
      updateBar();
      table.pc.redraw();
    }
  };
  table.pc.canvas.addEventListener('pointerdown', onDown);

  return {
    update(v, who, act) {
      if (lastMoves >= 0 && v.moves !== lastMoves && v.last) {
        const e = v.last;
        ctx.sound(e.books.length ? 'claim' : e.got > 0 ? 'flip' : 'deal');
      } else if (lastMoves < 0) ctx.sound('shuffle');
      view = v;
      viewer = who;
      canAct = act;
      // Drop a selection that is no longer valid (rank gone, not my turn).
      const mine = who !== null ? v.hands[who] : null;
      if (!act || !Array.isArray(mine) || !mine.some((c) => c[0] === selected)) selected = null;
      updateBar();
      table.pc.redraw();
      lastMoves = v.moves;
    },
    destroy() {
      table.pc.canvas.removeEventListener('pointerdown', onDown);
      table.destroy();
    },
  };
}
