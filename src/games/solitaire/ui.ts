/**
 * Klondike Solitaire UI: classic layout (stock & waste top-left, 4 foundations top-right, 7 tableau columns).
 * Supports tap-to-auto-move, double-tap to foundation, pointer drag-and-drop with valid target highlight
 * and snap-back, responsive portrait scaling down to 360px, Hint highlight, Auto-finish, Undo, New game,
 * Give up, and a skippable bouncing-card win celebration.
 */
import { Motion } from '../../cards/anim';
import { CardTable, type BarButton } from '../../cards/controls';
import type { Card } from '../../cards/deck';
import { inCard, inRect, type Placed, type Pt } from '../../cards/layout';
import { CARD_RATIO, drawCard, drawPile, drawSlot, GOLD, pill, roundRect } from '../../cards/render';
import { confirmDialog } from '../../ui/dialog';
import type { GameUI, Seat, UICtx } from '../types';
import {
  bestAutoMove,
  canMoveCards,
  canRecycle,
  FOUNDATION_IDS,
  hint,
  TABLEAU_IDS,
  type DestId,
  type FoundationId,
  type PileId,
  type SolitaireAction,
  type SolitaireSettings,
  type SolitaireView,
  type TableauId,
} from './engine';

interface CardHit {
  placed: Placed;
  from: PileId;
  count: number;
  cards: Card[];
  dyUp: number;
}

interface DropBox {
  id: DestId;
  x: number;
  y: number;
  w: number;
  h: number;
  target: Placed;
}

interface DragState {
  pointerId: number;
  from: PileId;
  count: number;
  cards: Card[];
  dyUp: number;
  startPt: Pt;
  curPt: Pt;
  offsetPt: Pt;
  active: boolean;
  hoverTarget: DestId | null;
}

interface ActiveHint {
  action: SolitaireAction;
  until: number;
}

interface BounceCard {
  card: Card;
  x: number;
  y: number;
  vx: number;
  vy: number;
  w: number;
  lastStamp: number;
}

interface TrailStamp {
  card: Card;
  x: number;
  y: number;
  w: number;
}

interface CelebrateState {
  start: number;
  lastTick: number;
  nextLaunch: number;
  launchIdx: number;
  cards: BounceCard[];
  trails: TrailStamp[];
  queue: { card: Card; x: number; y: number; dir: number; w: number }[];
}

const MAX_TRAILS = 96;
const CELEBRATE_MS = 4200;

function drawHighlightBox(g: CanvasRenderingContext2D, cx: number, cy: number, w: number, h: number, color = GOLD): void {
  g.save();
  roundRect(g, cx - w / 2 - 4, cy - h / 2 - 4, w + 8, h + 8, w * 0.1 + 2);
  g.lineWidth = 2.5;
  g.strokeStyle = color;
  g.setLineDash([6, 4]);
  g.stroke();
  g.restore();
}

export function createUI(ctx: UICtx<SolitaireAction, SolitaireSettings>): GameUI<SolitaireView> {
  let view: SolitaireView | null = null;
  let canAct = false;
  let lastMoves = -1;
  let lastFoundationTotal = 0;
  let lastWasWon = false;

  const motion = new Motion(210);
  let cardHits: CardHit[] = [];
  let dropBoxes: DropBox[] = [];
  let stockBox: { x: number; y: number; w: number; h: number; cx: number; cy: number; cw: number } = { x: 0, y: 0, w: 0, h: 0, cx: 0, cy: 0, cw: 48 };
  let foundationPlaced: Placed[] = [];
  let stockPlaced: Placed = { x: 0, y: 0, angle: 0, w: 48 };

  let drag: DragState | null = null;
  let pressedStock = false;
  let activeHint: ActiveHint | null = null;
  let notice: { text: string; until: number } | null = null;
  let overlayTimer: ReturnType<typeof setTimeout> | null = null;
  let celebrate: CelebrateState | null = null;

  const scheduleOverlayClear = (ms: number) => {
    if (overlayTimer) clearTimeout(overlayTimer);
    overlayTimer = setTimeout(() => {
      overlayTimer = null;
      const now = performance.now();
      if (activeHint && now >= activeHint.until) activeHint = null;
      if (notice && now >= notice.until) notice = null;
      table.pc.redraw();
    }, ms + 16);
  };

  const isDraggedCard = (from: PileId, cardIndexFromEnd: number): boolean => {
    if (!drag || !drag.active || drag.from !== from) return false;
    return cardIndexFromEnd < drag.count;
  };

  const draw = (g: CanvasRenderingContext2D, w: number, h: number, now: number) => {
    const v = view;
    if (!v) return;

    const gap = Math.max(4, Math.min(14, Math.floor(w * 0.014)));
    const cw = Math.max(36, Math.floor(Math.min(100, (w - 8 * gap) / 7, h / 5.1)));
    const ch = cw * CARD_RATIO;
    const totalW = 7 * cw + 6 * gap;
    const x0 = (w - totalW) / 2 + cw / 2;
    const colX = (col: number) => x0 + col * (cw + gap);

    const topMargin = Math.max(8, Math.min(18, Math.floor(h * 0.025)));
    const yTop = topMargin + ch / 2;
    const rowGap = Math.max(12, Math.min(24, Math.floor(cw * 0.24)));
    const yTab = yTop + ch + rowGap;

    cardHits = [];
    dropBoxes = [];
    foundationPlaced = [];

    // Expire hint / notice cleanly.
    if (activeHint && now >= activeHint.until) activeHint = null;
    if (notice && now >= notice.until) notice = null;

    // 1. Stock (col 0)
    const sx = colX(0);
    stockPlaced = { x: sx, y: yTop, angle: 0, w: cw };
    stockBox = { x: sx - cw / 2, y: yTop - ch / 2, w: cw, h: ch, cx: sx, cy: yTop, cw };
    if (v.stock > 0) {
      drawPile(g, v.stock, sx, yTop, cw, { showCount: false });
      pill(g, String(v.stock), sx, yTop + ch / 2 - 2, { size: Math.max(11, Math.round(cw * 0.19)) });
    } else {
      drawSlot(g, sx, yTop, cw, canRecycle(v) ? '↻' : '✕');
    }
    if (activeHint?.action.t === 'draw') {
      drawHighlightBox(g, sx, yTop, cw, ch, '#38bdf8');
    }

    // 2. Waste (col 1, fanned into col 2 gap)
    const wx = colX(1);
    const wasteStep = Math.round(cw * 0.32);
    if (v.waste.length === 0) {
      drawSlot(g, wx, yTop, cw);
    } else {
      v.waste.forEach((c, i) => {
        const fromEnd = v.waste.length - 1 - i;
        const target: Placed = { x: wx + i * wasteStep, y: yTop, angle: 0, w: cw };
        if (isDraggedCard('w', fromEnd)) {
          return;
        }
        motion.from(c, stockPlaced);
        const q = motion.at(c, target, now);
        const isHintSrc = activeHint?.action.t === 'move' && activeHint.action.from === 'w' && fromEnd === 0;
        drawCard(g, c, q.x, q.y, q.w, { highlight: isHintSrc ? '#38bdf8' : null });
        if (fromEnd === 0) {
          cardHits.push({ placed: q, from: 'w', count: 1, cards: [c], dyUp: 0 });
        }
      });
      if (v.wasteCount > 0) {
        const topX = wx + (v.waste.length - 1) * wasteStep;
        pill(g, String(v.wasteCount), topX, yTop + ch / 2 - 2, { size: Math.max(11, Math.round(cw * 0.19)) });
      }
    }

    // 3. Foundations (cols 3..6)
    for (let f = 0; f < 4; f++) {
      const fid: FoundationId = FOUNDATION_IDS[f]!;
      const fx = colX(3 + f);
      const fp = v.foundations[f]!;
      const fTarget: Placed = { x: fx, y: yTop, angle: 0, w: cw };
      foundationPlaced.push(fTarget);
      drawSlot(g, fx, yTop, cw, 'A');

      const draggedTop = isDraggedCard(fid, 0);
      const visibleCount = draggedTop ? fp.length - 1 : fp.length;
      if (visibleCount > 1) {
        const under = fp[visibleCount - 2]!;
        drawCard(g, under, fx, yTop, cw, { shadow: false });
      }
      if (visibleCount > 0) {
        const top = fp[visibleCount - 1]!;
        const q = motion.at(top, fTarget, now);
        drawCard(g, top, q.x, q.y, q.w);
        if (!draggedTop) {
          cardHits.push({ placed: q, from: fid, count: 1, cards: [top], dyUp: 0 });
        }
      }

      dropBoxes.push({ id: fid, x: fx - cw / 2, y: yTop - ch / 2, w: cw, h: ch, target: fTarget });
      if (drag?.active && drag.hoverTarget === fid) {
        drawHighlightBox(g, fx, yTop, cw, ch, GOLD);
      } else if (activeHint?.action.t === 'move' && activeHint.action.to === fid) {
        drawHighlightBox(g, fx, yTop, cw, ch, '#38bdf8');
      }
    }

    // 4. Tableau (cols 0..6)
    const availH = Math.max(ch + 16, h - 10 - (yTab - ch / 2));
    const baseDown = Math.max(6, Math.round(ch * 0.14));
    const baseUp = Math.max(16, Math.round(ch * 0.28));

    for (let col = 0; col < 7; col++) {
      const tid: TableauId = TABLEAU_IDS[col]!;
      const tx = colX(col);
      const pile = v.tableau[col]!;
      drawSlot(g, tx, yTab, cw, 'K');

      const nDown = pile.down.length;
      const nUp = pile.up.length;
      let dyDown = nDown > 0 ? baseDown : 0;
      let dyUp = nUp > 1 ? baseUp : 0;
      const needed = ch + nDown * dyDown + Math.max(0, nUp - 1) * dyUp;
      if (needed > availH) {
        if (nDown > 0) {
          dyDown = Math.max(4, Math.floor(baseDown * 0.45));
        }
        const remAfterDown = availH - ch - nDown * dyDown;
        if (nUp > 1) {
          dyUp = Math.max(11, Math.floor(remAfterDown / (nUp - 1)));
        }
        const checkNeeded = ch + nDown * dyDown + Math.max(0, nUp - 1) * dyUp;
        if (checkNeeded > availH && nDown > 0) {
          dyDown = Math.max(3, Math.floor((availH - ch - Math.max(0, nUp - 1) * dyUp) / nDown));
        }
      }

      let curY = yTab;
      for (let i = 0; i < nDown; i++) {
        const c = pile.down[i] ?? null;
        drawCard(g, c, tx, curY, cw);
        curY += dyDown;
      }

      let dropY = yTab;
      for (let i = 0; i < nUp; i++) {
        const c = pile.up[i]!;
        const fromEnd = nUp - 1 - i;
        const count = nUp - i;
        const target: Placed = { x: tx, y: curY, angle: 0, w: cw };
        if (!isDraggedCard(tid, fromEnd)) {
          const isHintSrc = activeHint?.action.t === 'move' && activeHint.action.from === tid && count <= activeHint.action.count;
          const q = motion.at(c, target, now);
          drawCard(g, c, q.x, q.y, q.w, { highlight: isHintSrc ? '#38bdf8' : null });
          cardHits.push({ placed: q, from: tid, count, cards: pile.up.slice(i), dyUp });
          dropY = curY;
        }
        curY += dyUp;
      }

      const dropTarget: Placed = { x: tx, y: dropY, angle: 0, w: cw };
      const boxTop = nDown + nUp === 0 ? yTab - ch / 2 : yTab - ch / 2;
      const boxBottom = Math.max(yTab + ch / 2, dropY + ch / 2 + 10);
      dropBoxes.push({ id: tid, x: tx - cw / 2, y: boxTop, w: cw, h: boxBottom - boxTop, target: dropTarget });

      if (drag?.active && drag.hoverTarget === tid) {
        drawHighlightBox(g, tx, dropY, cw, ch, GOLD);
      } else if (activeHint?.action.t === 'move' && activeHint.action.to === tid) {
        drawHighlightBox(g, tx, dropY, cw, ch, '#38bdf8');
      }
    }

    // 5. Dragged stack on top of everything.
    if (drag?.active) {
      const leadX = drag.curPt.x - drag.offsetPt.x;
      const leadY = drag.curPt.y - drag.offsetPt.y;
      const step = drag.dyUp || baseUp;
      drag.cards.forEach((c, idx) => {
        const p: Placed = { x: leadX, y: leadY + idx * step, angle: 0, w: cw };
        motion.at(c, p, now, 0);
        drawCard(g, c, p.x, p.y, p.w, { highlight: idx === 0 ? GOLD : null });
      });
    }

    // 6. Win celebration bouncing cards.
    if (celebrate) {
      const elapsed = now - celebrate.start;
      if (elapsed >= CELEBRATE_MS) {
        celebrate = null;
      } else {
        const dt = Math.min(0.05, Math.max(0, (now - celebrate.lastTick) / 1000));
        celebrate.lastTick = now;

        while (celebrate.launchIdx < celebrate.queue.length && now >= celebrate.nextLaunch) {
          const item = celebrate.queue[celebrate.launchIdx++]!;
          const pos = foundationPlaced[celebrate.launchIdx % 4] ?? { x: item.x, y: item.y, w: cw };
          celebrate.cards.push({
            card: item.card,
            x: pos.x,
            y: pos.y,
            vx: item.dir * (140 + ((celebrate.launchIdx * 53) % 150)),
            vy: -(90 + ((celebrate.launchIdx * 37) % 140)),
            w: cw,
            lastStamp: now,
          });
          celebrate.nextLaunch = now + 135;
        }

        const floorY = h - ch / 2;
        for (const bc of celebrate.cards) {
          bc.vy += 980 * dt;
          bc.x += bc.vx * dt;
          bc.y += bc.vy * dt;
          if (bc.y > floorY) {
            bc.y = floorY;
            bc.vy = -Math.abs(bc.vy) * 0.82;
          }
          if (now - bc.lastStamp >= 28 && bc.x > -cw && bc.x < w + cw) {
            bc.lastStamp = now;
            if (celebrate.trails.length >= MAX_TRAILS) celebrate.trails.shift();
            celebrate.trails.push({ card: bc.card, x: bc.x, y: bc.y, w: bc.w });
          }
        }
        celebrate.cards = celebrate.cards.filter((bc) => bc.x > -cw * 1.5 && bc.x < w + cw * 1.5);

        for (const tr of celebrate.trails) {
          drawCard(g, tr.card, tr.x, tr.y, tr.w, { shadow: false });
        }
        for (const bc of celebrate.cards) {
          drawCard(g, bc.card, bc.x, bc.y, bc.w);
        }
      }
    }

    // 7. Transient notice pill (e.g. "No moves available")
    if (notice) {
      pill(g, notice.text, w / 2, h - 22, { size: 13, border: GOLD });
    }

    motion.endFrame();
    if (celebrate) {
      table.pc.animate(60);
    } else if (motion.busy(now)) {
      table.pc.animate(motion.remaining(now));
    }
  };

  const table = new CardTable(ctx.mount, draw);

  const startCelebration = (v: SolitaireView) => {
    const now = performance.now();
    const queue: CelebrateState['queue'] = [];
    for (let rankIdx = 12; rankIdx >= 6; rankIdx--) {
      for (let f = 0; f < 4; f++) {
        const card = v.foundations[f]![rankIdx];
        if (!card) continue;
        const pos = foundationPlaced[f] ?? { x: table.pc.w * 0.65, y: 60, w: 60 };
        queue.push({ card, x: pos.x, y: pos.y, dir: f % 2 === 0 ? -1 : 1, w: pos.w });
      }
    }
    celebrate = {
      start: now,
      lastTick: now,
      nextLaunch: now,
      launchIdx: 0,
      cards: [],
      trails: [],
      queue,
    };
    table.pc.animate(CELEBRATE_MS);
  };

  const findHit = (p: Pt): CardHit | null => {
    // Search in reverse draw order so top-most overlapping tableau cards hit first.
    for (let i = cardHits.length - 1; i >= 0; i--) {
      const hit = cardHits[i]!;
      if (inCard(hit.placed, p, 3)) return hit;
    }
    return null;
  };

  const findDropTarget = (d: DragState): DestId | null => {
    if (!view) return null;
    const leadX = d.curPt.x - d.offsetPt.x;
    const leadY = d.curPt.y - d.offsetPt.y;
    const leadW = stockBox.cw;
    const leadH = leadW * CARD_RATIO;
    let best: { id: DestId; dist: number } | null = null;
    for (const box of dropBoxes) {
      if (box.id === d.from) continue;
      if (!canMoveCards(view, d.from, box.id, d.count)) continue;
      const padX = leadW * 0.45;
      const padY = leadH * 0.45;
      if (leadX >= box.x - padX && leadX <= box.x + box.w + padX && leadY >= box.y - padY && leadY <= box.y + box.h + padY) {
        const dist = Math.hypot(leadX - box.target.x, leadY - box.target.y);
        if (!best || dist < best.dist) best = { id: box.id, dist };
      }
    }
    return best ? best.id : null;
  };

  const triggerHint = () => {
    if (!view || !canAct || view.over || view.auto) return;
    const m = hint(view);
    if (!m) {
      ctx.sound('error');
      notice = { text: 'No more moves available', until: performance.now() + 1800 };
      scheduleOverlayClear(1800);
      table.pc.redraw();
      return;
    }
    ctx.sound('click');
    activeHint = { action: m, until: performance.now() + 2600 };
    scheduleOverlayClear(2600);
    table.pc.redraw();
  };

  const triggerNewGame = () => {
    if (!view) return;
    void confirmDialog({
      title: 'Start a new game?',
      text: 'Deal a new hand and reset the current score.',
      ok: 'New game',
      cancel: 'Cancel',
      danger: true,
    }).then((yes) => {
      if (yes) ctx.act({ t: 'new' });
    });
  };

  const triggerGiveUp = () => {
    if (!view || view.over) return;
    void confirmDialog({
      title: 'Give up this game?',
      text: 'End this deal and record your current score.',
      ok: 'Give up',
      cancel: 'Keep playing',
      danger: true,
    }).then((yes) => {
      if (yes) ctx.act({ t: 'resign' });
    });
  };

  const updateBar = () => {
    const v = view;
    if (!v || v.over) return table.bar.set([]);
    const buttons: BarButton[] = [
      { label: 'New game', onClick: triggerNewGame },
      { label: 'Undo', onClick: () => ctx.act({ t: 'undo' }), disabled: !canAct || !v.canUndo, hint: 'Z' },
      { label: 'Hint', onClick: triggerHint, disabled: !canAct || v.auto, hint: 'H' },
    ];
    if (v.canAuto && canAct) {
      buttons.push({ label: 'Auto-finish', primary: true, onClick: () => ctx.act({ t: 'auto' }) });
    } else {
      buttons.push({ label: 'Give up', danger: true, onClick: triggerGiveUp, disabled: !canAct || v.auto });
    }
    table.bar.set(buttons);
  };

  const onDown = (e: PointerEvent) => {
    if (celebrate) {
      celebrate = null;
      table.pc.redraw();
      return;
    }
    if (!canAct || !view || view.over || view.auto) return;
    const p = table.pc.point(e);
    activeHint = null;

    if (inRect(p, stockBox.x - 4, stockBox.y - 4, stockBox.w + 8, stockBox.h + 8)) {
      pressedStock = true;
      try {
        table.pc.canvas.setPointerCapture(e.pointerId);
      } catch {
        // ignore if unsupported
      }
      return;
    }

    const hit = findHit(p);
    if (!hit) return;
    drag = {
      pointerId: e.pointerId,
      from: hit.from,
      count: hit.count,
      cards: hit.cards,
      dyUp: hit.dyUp,
      startPt: p,
      curPt: p,
      offsetPt: { x: p.x - hit.placed.x, y: p.y - hit.placed.y },
      active: false,
      hoverTarget: null,
    };
    try {
      table.pc.canvas.setPointerCapture(e.pointerId);
    } catch {
      // ignore if unsupported
    }
  };

  const onMove = (e: PointerEvent) => {
    if (!drag || e.pointerId !== drag.pointerId) return;
    const p = table.pc.point(e);
    drag.curPt = p;
    if (!drag.active && Math.hypot(p.x - drag.startPt.x, p.y - drag.startPt.y) >= 6) {
      drag.active = true;
    }
    if (drag.active) {
      drag.hoverTarget = findDropTarget(drag);
      table.pc.redraw();
    }
  };

  const onUp = (e: PointerEvent) => {
    const p = table.pc.point(e);
    if (pressedStock) {
      pressedStock = false;
      if (canAct && view && !view.over && !view.auto && inRect(p, stockBox.x - 10, stockBox.y - 10, stockBox.w + 20, stockBox.h + 20)) {
        if (view.stock > 0 || canRecycle(view)) ctx.act({ t: 'draw' });
        else ctx.sound('error');
      }
      return;
    }
    if (!drag || e.pointerId !== drag.pointerId) return;
    const d = drag;
    drag = null;

    if (!canAct || !view || view.over || view.auto) {
      table.pc.redraw();
      return;
    }

    if (d.active) {
      const target = findDropTarget(d);
      if (target) {
        ctx.act({ t: 'move', from: d.from, to: target, count: d.count });
      } else {
        ctx.sound('error');
        table.pc.redraw();
      }
    } else {
      // Single tap: auto-move to best destination (foundation first for single cards, then non-empty tableau).
      const dest = bestAutoMove(view, d.from, d.count);
      if (dest) {
        ctx.act({ t: 'move', from: d.from, to: dest, count: d.count });
      } else {
        ctx.sound('error');
        table.pc.redraw();
      }
    }
  };

  const onCancel = (e: PointerEvent) => {
    if (pressedStock) pressedStock = false;
    if (drag && e.pointerId === drag.pointerId) {
      drag = null;
      table.pc.redraw();
    }
  };

  const onKeyDown = (e: KeyboardEvent) => {
    if (!canAct || !view || view.over || view.auto) return;
    if (document.querySelector('.modal-backdrop')) return;
    if (e.target instanceof HTMLInputElement || e.target instanceof HTMLTextAreaElement) return;
    if ((e.key === 'z' || e.key === 'Z') && (e.ctrlKey || e.metaKey || !e.shiftKey)) {
      if (view.canUndo) {
        e.preventDefault();
        ctx.act({ t: 'undo' });
      }
    } else if (e.key === 'h' || e.key === 'H') {
      e.preventDefault();
      triggerHint();
    } else if (e.key === ' ') {
      e.preventDefault();
      if (view.stock > 0 || canRecycle(view)) ctx.act({ t: 'draw' });
    }
  };

  table.pc.canvas.addEventListener('pointerdown', onDown);
  table.pc.canvas.addEventListener('pointermove', onMove);
  table.pc.canvas.addEventListener('pointerup', onUp);
  table.pc.canvas.addEventListener('pointercancel', onCancel);
  window.addEventListener('keydown', onKeyDown);

  return {
    update(v, _who: Seat | null, act: boolean) {
      const fTotal = v.foundations.reduce((a, f) => a + f.length, 0);
      if (lastMoves < 0 || (v.moves === 0 && lastMoves > 0)) {
        ctx.sound('shuffle');
        celebrate = null;
      } else if (v.moves !== lastMoves) {
        if (fTotal > lastFoundationTotal) ctx.sound('claim');
        else if (v.moves < lastMoves) ctx.sound('flip'); // undo
        else if (v.wasteCount !== view?.wasteCount && v.stock !== view?.stock) ctx.sound('deal');
        else ctx.sound('flip');
      }

      view = v;
      canAct = act;
      lastMoves = v.moves;
      lastFoundationTotal = fTotal;
      activeHint = null;

      if (v.won && !lastWasWon) {
        startCelebration(v);
      }
      lastWasWon = v.won;

      updateBar();
      table.pc.redraw();
    },
    destroy() {
      if (overlayTimer) clearTimeout(overlayTimer);
      celebrate = null;
      drag = null;
      table.pc.canvas.removeEventListener('pointerdown', onDown);
      table.pc.canvas.removeEventListener('pointermove', onMove);
      table.pc.canvas.removeEventListener('pointerup', onUp);
      table.pc.canvas.removeEventListener('pointercancel', onCancel);
      window.removeEventListener('keydown', onKeyDown);
      table.destroy();
    },
  };
}
