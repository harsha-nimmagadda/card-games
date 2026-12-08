/**
 * Teen Patti UI: felt table with seat plates, 3-card hands, tap-to-see flip animation,
 * chip flight & pot-sweep animations, hand-name banner, and responsive action bar.
 */
import { keysFor, Motion } from '../../cards/anim';
import { seatColor } from '../../cards/colors';
import { CardTable, type BarButton } from '../../cards/controls';
import { CARD_RATIO, drawCard, drawChips, drawSeatPlate, feltText, formatChips, GOLD, pill, roundRect, UI_FONT } from '../../cards/render';
import { fan, hitCard, inRect, seatSpots, type Placed, type Pt } from '../../cards/layout';
import type { GameUI, Seat, UICtx } from '../types';
import { activeSeats, betOptions, type TPAction, type TPSettings, type TPView } from './model';
import { evaluateHand } from './ranking';

interface ChipFlight {
  fromX: number;
  fromY: number;
  toX: number;
  toY: number;
  amount: number;
  start: number;
  dur: number;
}

const clamp = (v: number, lo: number, hi: number) => Math.max(lo, Math.min(hi, v));
const easeOut = (t: number) => 1 - Math.pow(1 - t, 3);
const lerp = (a: number, b: number, t: number) => a + (b - a) * t;

function seatTag(v: TPView, s: Seat): string {
  if (v.busted[s]) return 'Out';
  if (v.packed[s]) return 'Packed';
  if (v.chips[s] === 0) return 'All-in';
  return v.seen[s] ? 'Seen' : 'Blind';
}

function plateWidthEstimate(g: CanvasRenderingContext2D, name: string, sub: string, scale: number): number {
  const fs = 12.5 * scale;
  g.save();
  g.font = `700 ${fs}px ${UI_FONT}`;
  const nw = Math.min(g.measureText(name).width, 110 * scale);
  g.font = `500 ${fs * 0.9}px ${UI_FONT}`;
  const sw = g.measureText(sub).width;
  g.restore();
  return Math.max(nw, sw) + 26 * scale + 22 * scale;
}

export function createUI(ctx: UICtx<TPAction, TPSettings>): GameUI<TPView> {
  let view: TPView | null = null;
  let viewer: Seat | null = null;
  let canAct = false;
  let lastMoves = -1;
  let lastHand = -1;
  let wasMyCardsVisible = false;
  let flipStart = 0;

  const motion = new Motion(320);
  const flights: ChipFlight[] = [];
  let pendingFlights: { kind: 'boot' | 'bet' | 'sweep'; seats: Seat[]; amount: number }[] = [];

  let myCardHits: Placed[] = [];
  let seeBtnHit: { x: number; y: number; w: number; h: number } | null = null;
  let lastSpots: Pt[] = [];
  let lastPotPos: Pt = { x: 0, y: 0 };

  const draw = (g: CanvasRenderingContext2D, w: number, h: number, now: number) => {
    const v = view;
    if (!v) return;

    const n = v.names.length;
    const me = viewer ?? ctx.localSeats[0] ?? 0;
    const cw = Math.round(clamp(Math.min(w / 5.8, h / 5.1), 48, 96));
    const small = Math.round(clamp(cw * 0.48, 26, 46));
    const plateScale = clamp(w / 400, 0.88, 1);

    const cy = h * (w < 480 ? 0.37 : 0.39);
    const spots = seatSpots(n, me, w, h, { rx: w < 480 ? 0.36 : 0.39, ry: w < 480 ? 0.27 : 0.3, cy });
    const potPos: Pt = { x: w / 2, y: cy };
    lastSpots = spots;
    lastPotPos = potPos;

    // Queue any chip flights triggered by the latest state update now that we know coordinates.
    if (pendingFlights.length > 0) {
      for (const pf of pendingFlights) {
        if (pf.kind === 'boot') {
          for (const s of pf.seats) {
            const sp = spots[s]!;
            flights.push({ fromX: sp.x, fromY: sp.y, toX: potPos.x, toY: potPos.y, amount: pf.amount, start: now, dur: 380 });
          }
        } else if (pf.kind === 'bet') {
          const sp = spots[pf.seats[0]!]!;
          flights.push({ fromX: sp.x, fromY: sp.y, toX: potPos.x, toY: potPos.y, amount: pf.amount, start: now, dur: 360 });
        } else if (pf.kind === 'sweep') {
          for (const s of pf.seats) {
            const sp = spots[s]!;
            flights.push({ fromX: potPos.x, fromY: potPos.y, toX: sp.x, toY: sp.y, amount: pf.amount, start: now, dur: 520 });
          }
        }
      }
      pendingFlights = [];
      table.pc.animate(560);
    }

    // Centre pot + stake pill.
    const chipR = clamp(w * 0.024, 9, 13);
    const displayPot = v.pot > 0 ? v.pot : v.handResult?.pot ?? 0;
    drawChips(g, v.pot, potPos.x, potPos.y - 10, chipR, { label: false });
    const potLabel = v.pot > 0 ? `Pot ${formatChips(displayPot)}` : `Won ${formatChips(displayPot)}`;
    pill(g, potLabel, potPos.x, potPos.y + 16, { size: Math.max(12, Math.round(cw * 0.18)), border: 'rgba(232,182,76,.55)', fg: GOLD });
    const limitTxt = v.settings.potLimit > 0 ? ` · Limit ${formatChips(v.settings.potLimit * v.settings.boot)}` : '';
    const handTxt = v.settings.matchLength > 0 ? `Hand ${v.hand}/${v.settings.matchLength}` : `Hand ${v.hand}`;
    feltText(g, `${handTxt} · Blind ${formatChips(v.stake)} · Chaal ${formatChips(v.stake * 2)}${limitTxt}`, potPos.x, potPos.y + 39, {
      size: Math.max(11, Math.round(cw * 0.15)),
      color: '#cfe3d5',
      weight: 500,
      maxWidth: w - 36,
    });

    const isTurnActive = (s: Seat) => (v.phase === 'play' || v.phase === 'sideshow') && v.turn === s;

    // Opponents around the table.
    for (let s = 0; s < n; s++) {
      if (s === me) continue;
      const sp = spots[s]!;
      const name = v.names[s] ?? `P${s + 1}`;
      const sub = `${formatChips(v.chips[s]!)} · ${seatTag(v, s)}`;
      const estW = plateWidthEstimate(g, name, sub, plateScale);
      const px = clamp(sp.x, estW / 2 + 6, w - estW / 2 - 6);
      const py = clamp(sp.y, 26, h - cw * CARD_RATIO - 54);

      // Position the opponent's 3 cards slightly towards the centre pot so they don't cover the plate.
      const dx = potPos.x - px;
      const dy = potPos.y - py;
      const dist = Math.hypot(dx, dy) || 1;
      const offset = small * 0.85 + 24;
      const cardSpan = small * 1.95;
      const cardCx = clamp(px + (dx / dist) * offset, cardSpan / 2 + 6, w - cardSpan / 2 - 6);
      const cardCy = clamp(py + (dy / dist) * offset, small * CARD_RATIO * 0.5 + 6, h - cw * CARD_RATIO - 46);

      const hand = v.hands[s]!;
      const count = typeof hand === 'number' ? hand : hand.length;
      const places = fan(count, cardCx, cardCy, small, cardSpan, { arc: 0.25, maxStep: small * 0.52 });
      const keys = typeof hand === 'number' ? places.map((_, i) => `h${v.hand}:o${s}:${i}`) : keysFor(hand, `h${v.hand}:o${s}:`);
      const dim = v.packed[s] || v.busted[s];
      places.forEach((p, i) => {
        motion.from(keys[i]!, { x: potPos.x, y: potPos.y, angle: 0, w: small }, lastMoves <= 0 ? i * 45 : 0);
        const q = motion.at(keys[i]!, p, now);
        drawCard(g, typeof hand === 'number' ? null : hand[i]!, q.x, q.y, q.w, {
          angle: q.angle,
          dim,
          alpha: dim ? 0.55 : 1,
        });
      });

      drawSeatPlate(
        g,
        {
          name,
          color: seatColor(s),
          sub,
          active: isTurnActive(s),
          out: v.packed[s] || v.busted[s],
          badge: v.dealer === s ? 'D' : undefined,
          bot: ctx.players[s]?.kind === 'bot',
        },
        px,
        py,
        plateScale,
      );
    }

    // Viewer's large 3-card hand at the bottom (kept clear of the action bar).
    const mine = v.hands[me];
    const myCount = typeof mine === 'number' ? mine : mine?.length ?? 0;
    const handY = h - (cw * CARD_RATIO) / 2 - 14;
    const mySpan = Math.min(w - 28, cw * 3.1);
    const myPlaces = fan(myCount, w / 2, handY, cw, mySpan, { arc: 0.35, maxStep: cw * 0.78 });
    const myKeys = typeof mine === 'number' ? myPlaces.map((_, i) => `h${v.hand}:me:${i}`) : keysFor(mine ?? [], `h${v.hand}:me:`);
    const myDim = v.packed[me] || v.busted[me];

    myCardHits = [];
    seeBtnHit = null;
    const flipping = flipStart > 0 && now - flipStart < 420;

    myPlaces.forEach((p, i) => {
      motion.from(myKeys[i]!, { x: potPos.x, y: potPos.y, angle: 0, w: cw }, lastMoves <= 0 ? i * 60 : 0);
      const q = motion.at(myKeys[i]!, p, now);
      const card = Array.isArray(mine) ? mine[i]! : null;
      if (flipping && card !== null) {
        const t = clamp((now - (flipStart + i * 50)) / 300, 0, 1);
        const sx = Math.max(0.05, Math.abs(Math.cos(t * Math.PI)));
        const showFace = t >= 0.5;
        g.save();
        g.translate(q.x, q.y);
        g.scale(sx, 1);
        drawCard(g, showFace ? card : null, 0, 0, q.w, { angle: q.angle, dim: myDim, alpha: myDim ? 0.55 : 1 });
        g.restore();
      } else {
        drawCard(g, card, q.x, q.y, q.w, {
          angle: q.angle,
          dim: myDim,
          alpha: myDim ? 0.55 : 1,
          highlight: canAct && v.phase === 'play' && !v.seen[me] ? 'rgba(232,182,76,.65)' : null,
        });
      }
      myCardHits.push(q);
    });

    // Viewer's plate right above their hand.
    const myPlateY = handY - (cw * CARD_RATIO) / 2 - 26;
    const myName = v.names[me] ?? 'You';
    const mySub = `${formatChips(v.chips[me]!)} · ${seatTag(v, me)}`;
    drawSeatPlate(
      g,
      {
        name: myName,
        color: seatColor(me),
        sub: mySub,
        active: isTurnActive(me),
        out: v.packed[me] || v.busted[me],
        badge: v.dealer === me ? 'D' : undefined,
        bot: ctx.players[me]?.kind === 'bot',
      },
      w / 2,
      myPlateY,
      plateScale,
    );

    // "See cards" tap pill over face-down blind cards OR hand-rank pill when seen.
    if (!v.busted[me]) {
      if (!v.seen[me] && !v.packed[me] && canAct && v.phase === 'play') {
        const bx = w / 2;
        const by = handY;
        const label = 'See cards';
        const bw = Math.max(106, cw * 1.55);
        const bh = 32;
        g.save();
        roundRect(g, bx - bw / 2, by - bh / 2, bw, bh, bh / 2);
        g.fillStyle = 'rgba(10, 34, 23, 0.92)';
        g.fill();
        g.lineWidth = 2;
        g.strokeStyle = GOLD;
        g.stroke();
        g.fillStyle = GOLD;
        g.font = `700 13px ${UI_FONT}`;
        g.textAlign = 'center';
        g.textBaseline = 'middle';
        g.fillText(label, bx, by + 0.5);
        g.restore();
        seeBtnHit = { x: bx - bw / 2, y: by - bh / 2, w: bw, h: bh };
      } else if (Array.isArray(mine) && mine.length === 3) {
        const ev = evaluateHand(mine);
        pill(g, ev.name, w / 2, myPlateY - 29, {
          size: Math.max(11, Math.round(cw * 0.16)),
          bg: 'rgba(5,20,13,.85)',
          fg: '#f3ead3',
          border: 'rgba(232,182,76,.4)',
        });
      }
    }

    // Banner between pot and viewer's hand for sideshow prompts or hand-over result.
    const bannerY = (potPos.y + 42 + myPlateY - 32) / 2;
    if (v.phase === 'sideshow' && v.pendingSideshow) {
      const { requester, target } = v.pendingSideshow;
      const msg =
        target === me
          ? `${v.names[requester]} wants a sideshow — Accept or Decline?`
          : `${v.names[requester]} asked ${v.names[target]} for a sideshow…`;
      pill(g, msg, w / 2, bannerY, { size: Math.max(11, Math.round(w < 420 ? 11.5 : 13)), fg: GOLD, border: GOLD });
    } else if ((v.phase === 'handOver' || v.phase === 'over') && v.handResult) {
      const hr = v.handResult;
      const winStr = hr.winners.map((s) => v.names[s] ?? `P${s + 1}`).join(' & ');
      const detail = hr.handName ? ` · ${hr.handName}` : ' · others packed';
      const msg = `${winStr} won ${formatChips(hr.pot)}${detail}`;
      pill(g, msg, w / 2, bannerY, {
        size: Math.max(11.5, Math.round(w < 420 ? 12 : 14)),
        bg: 'rgba(7, 29, 19, 0.94)',
        fg: GOLD,
        border: GOLD,
      });
    } else if (v.last?.type === 'sideshowRes' && v.last.accepted && (v.last.seat === me || v.last.target === me)) {
      const other = v.last.seat === me ? v.last.target : v.last.seat;
      const won = v.last.loser !== me;
      pill(g, `Sideshow vs ${v.names[other]}: ${won ? 'You won!' : 'You packed'}`, w / 2, bannerY, {
        size: 12,
        fg: won ? '#86efac' : '#fca5a5',
        border: won ? '#34d399' : '#f87171',
      });
    }

    // Active chip flight animations.
    let activeFlights = false;
    for (let i = flights.length - 1; i >= 0; i--) {
      const f = flights[i]!;
      const t = (now - f.start) / f.dur;
      if (t >= 1) {
        flights.splice(i, 1);
        continue;
      }
      activeFlights = true;
      const p = easeOut(Math.max(0, t));
      drawChips(g, f.amount, lerp(f.fromX, f.toX, p), lerp(f.fromY, f.toY, p), Math.max(7, chipR * 0.8), { label: false });
    }

    motion.endFrame();
    const animLeft = Math.max(motion.busy(now) ? motion.remaining(now) : 0, flipping ? 430 - (now - flipStart) : 0, activeFlights ? 60 : 0);
    if (animLeft > 0) table.pc.animate(animLeft);
  };

  const table = new CardTable(ctx.mount, draw);

  const updateBar = () => {
    const v = view;
    if (!v || !canAct || v.phase === 'over') return table.bar.set([]);
    const me = viewer ?? ctx.localSeats[0] ?? 0;

    if (v.phase === 'handOver') {
      return table.bar.set([{ label: 'Next hand', primary: true, onClick: () => ctx.act({ t: 'next' }) }]);
    }

    if (v.phase === 'sideshow') {
      if (v.pendingSideshow?.target === me) {
        return table.bar.set([
          { label: 'Decline sideshow', danger: true, onClick: () => ctx.act({ t: 'sideshow', accept: false }) },
          { label: 'Accept sideshow', primary: true, onClick: () => ctx.act({ t: 'sideshow', accept: true }) },
        ]);
      }
      return table.bar.set([]);
    }

    if (v.phase !== 'play' || v.turn !== me) return table.bar.set([]);
    const opts = betOptions(v, me);
    const buttons: BarButton[] = [];
    if (opts.canSee) {
      buttons.push({ label: 'See cards', hint: 'S', onClick: () => ctx.act({ t: 'see' }) });
    }
    buttons.push({ label: 'Pack', danger: true, hint: 'P', onClick: () => ctx.act({ t: 'pack' }) });
    if (opts.canCall) {
      buttons.push({
        label: `${opts.isBlind ? 'Blind' : 'Chaal'} ${formatChips(opts.callAmt)}`,
        primary: true,
        hint: 'C',
        onClick: () => ctx.act({ t: 'call' }),
      });
    }
    if (opts.canRaise) {
      buttons.push({
        label: `${opts.isBlind ? 'Blind ×2' : 'Raise'} ${formatChips(opts.raiseAmt)}`,
        hint: 'R',
        onClick: () => ctx.act({ t: 'raise' }),
      });
    }
    if (opts.canShow) {
      buttons.push({
        label: `Show ${formatChips(opts.showAmt)}`,
        onClick: () => ctx.act({ t: 'show' }),
      });
    }
    if (opts.sideshowTarget !== null) {
      buttons.push({
        label: 'Sideshow',
        onClick: () => ctx.act({ t: 'sideshow' }),
      });
    }
    table.bar.set(buttons);
  };

  const onDown = (e: PointerEvent) => {
    if (!canAct || !view) return;
    const me = viewer ?? ctx.localSeats[0] ?? 0;
    if (view.phase !== 'play' || view.turn !== me || view.seen[me] || view.packed[me]) return;
    const p = table.pc.point(e);
    if ((seeBtnHit && inRect(p, seeBtnHit.x, seeBtnHit.y, seeBtnHit.w, seeBtnHit.h)) || hitCard(myCardHits, p) >= 0) {
      ctx.act({ t: 'see' });
    }
  };
  table.pc.canvas.addEventListener('pointerdown', onDown);

  const onKey = (e: KeyboardEvent) => {
    if (!canAct || !view) return;
    if (document.activeElement?.tagName === 'INPUT' || document.activeElement?.tagName === 'TEXTAREA') return;
    const me = viewer ?? ctx.localSeats[0] ?? 0;
    if (view.phase === 'handOver' && (e.key === ' ' || e.key === 'Enter')) {
      e.preventDefault();
      return ctx.act({ t: 'next' });
    }
    if (view.phase !== 'play' || view.turn !== me) return;
    const opts = betOptions(view, me);
    const k = e.key.toLowerCase();
    if (k === 's' && opts.canSee) ctx.act({ t: 'see' });
    else if (k === 'p') ctx.act({ t: 'pack' });
    else if (k === 'c' && opts.canCall) ctx.act({ t: 'call' });
    else if (k === 'r' && opts.canRaise) ctx.act({ t: 'raise' });
  };
  window.addEventListener('keydown', onKey);

  return {
    update(v, who, act) {
      const me = who ?? ctx.localSeats[0] ?? 0;
      const myVisible = Array.isArray(v.hands[me]);

      if (lastHand !== v.hand) {
        ctx.sound('shuffle');
        const active = activeSeats(v);
        if (lastSpots.length === v.names.length && lastPotPos.x > 0) {
          pendingFlights.push({ kind: 'boot', seats: active, amount: v.settings.boot });
        }
        flipStart = 0;
      } else if (lastMoves >= 0 && v.moves !== lastMoves && v.last) {
        const e = v.last;
        if (e.type === 'see') {
          ctx.sound('flip');
        } else if (e.type === 'pack') {
          ctx.sound('knock');
        } else if (e.type === 'bet' || e.type === 'sideshowReq') {
          ctx.sound('chip');
          pendingFlights.push({ kind: 'bet', seats: [e.seat], amount: e.amount });
        } else if (e.type === 'sideshowRes') {
          ctx.sound(e.accepted ? 'flip' : 'click');
        } else if (e.type === 'show' || e.type === 'forcedShow' || e.type === 'foldWin') {
          if (e.type === 'show') {
            pendingFlights.push({ kind: 'bet', seats: [e.seat], amount: e.amount });
          }
          if (v.handResult) {
            pendingFlights.push({ kind: 'sweep', seats: v.handResult.winners, amount: v.handResult.pot });
            ctx.sound(v.handResult.winners.includes(me) ? 'claim' : 'chips');
          }
        }
      }

      if (lastHand === v.hand && !wasMyCardsVisible && myVisible) {
        flipStart = performance.now();
        table.pc.animate(440);
      }
      wasMyCardsVisible = myVisible;

      view = v;
      viewer = who;
      canAct = act;
      lastMoves = v.moves;
      lastHand = v.hand;
      updateBar();
      table.pc.redraw();
    },
    destroy() {
      table.pc.canvas.removeEventListener('pointerdown', onDown);
      window.removeEventListener('keydown', onKey);
      table.destroy();
    },
  };
}
