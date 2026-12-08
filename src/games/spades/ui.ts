/**
 * Spades canvas UI: 4-seat partnership layout (you bottom, partner top),
 * team-coloured seat plates, bidding buttons in the action bar, center trick with sweep to winner,
 * top scoreboard pill, and canvas hand-over breakdown.
 */
import { Motion } from '../../cards/anim';
import { seatColor } from '../../cards/colors';
import { CardTable } from '../../cards/controls';
import { cardLabel, sortHand, type Card } from '../../cards/deck';
import { fan, hitCard, inRect, type Placed, type Pt } from '../../cards/layout';
import { CARD_RATIO, CREAM, drawCard, drawSeatPlate, feltText, GOLD, pill, roundRect, UI_FONT } from '../../cards/render';
import type { GameUI, Seat, UICtx } from '../types';
import { legalCards, teamOf, type SpadesAction, type SpadesSettings, type SpadesView, type TeamHandBreakdown } from './engine';

const TEAM_COLOR: readonly [string, string] = ['#e8b64c', '#38bdf8'];

let spadesStyled = false;
function ensureSpadesStyle(): void {
  if (spadesStyled || typeof document === 'undefined') return;
  spadesStyled = true;
  const s = document.createElement('style');
  s.textContent = `
.game-spades .card-bar-row { gap: 6px; }
.game-spades .card-bar-row .btn.bid-btn {
  min-width: 42px;
  min-height: 36px;
  padding: 5px 8px;
  font-size: 0.9rem;
}
.game-spades .card-bar-row .btn.bid-nil {
  min-width: 64px;
}
`;
  document.head.append(s);
}

function drawTeamStripe(g: CanvasRenderingContext2D, cx: number, cy: number, w: number, h: number, color: string): void {
  g.save();
  const sw = Math.min(w * 0.56, 56);
  const sh = 3.5;
  roundRect(g, cx - sw / 2, cy + h / 2 - sh / 2, sw, sh, sh / 2);
  g.fillStyle = color;
  g.fill();
  g.restore();
}

function trickSlot(relSeat: number, cx: number, cy: number, cw: number): Placed {
  const dx = cw * 0.72;
  const dy = cw * 0.56;
  switch (relSeat) {
    case 0:
      return { x: cx, y: cy + dy, angle: 0, w: cw };
    case 1:
      return { x: cx - dx, y: cy, angle: 0, w: cw };
    case 2:
      return { x: cx, y: cy - dy, angle: 0, w: cw };
    default:
      return { x: cx + dx, y: cy, angle: 0, w: cw };
  }
}

export interface SpadesLayout {
  cw: number;
  small: number;
  tcw: number;
  plateScale: number;
  ph: number;
  handY: number;
  handTop: number;
  myPlateY: number;
  statusY: number;
  topFanY: number;
  topPlateY: number;
  midTop: number;
  midBot: number;
  cy: number;
  sideX: number;
  sideBlockH: number;
}

/** Zoned vertical layout: header + partner on top, trick in the middle, status line, my plate, my hand at the bottom. */
export function spadesLayout(w: number, h: number): SpadesLayout {
  const plateScale = Math.max(0.88, Math.min(1, w / 430));
  const ph = Math.ceil(40 * plateScale);
  const headerH = 46;
  let cw = Math.round(Math.max(40, Math.min(92, Math.min((w - 16) / 5.6, h / 6.2))));
  for (;;) {
    const ch = cw * CARD_RATIO;
    const small = Math.round(cw * 0.42);
    const sh = small * CARD_RATIO;
    const handY = h - 6 - ch / 2 - cw * 0.34;
    const handTop = handY - ch / 2 - cw * 0.28;
    const myPlateY = handTop - 6 - ph / 2;
    const statusY = myPlateY - ph / 2 - 12;
    const topFanY = headerH + 2 + sh / 2;
    const topPlateY = topFanY + sh / 2 + 4 + ph / 2;
    const midTop = topPlateY + ph / 2 + 6;
    const midBot = statusY - 10;
    const tcw = Math.max(36, Math.min(Math.round(cw * 0.8), Math.floor((midBot - midTop) / 2.7)));
    if (cw <= 36 || midBot - midTop >= cw * 2.1) {
      return {
        cw,
        small,
        tcw,
        plateScale,
        ph,
        handY,
        handTop,
        myPlateY,
        statusY,
        topFanY,
        topPlateY,
        midTop,
        midBot,
        cy: (midTop + midBot) / 2,
        sideX: Math.max(60, Math.min(w * 0.16, 115)),
        sideBlockH: sh + 4 + ph,
      };
    }
    cw -= 2;
  }
}

export function createUI(ctx: UICtx<SpadesAction, SpadesSettings>): GameUI<SpadesView> {
  ensureSpadesStyle();
  let view: SpadesView | null = null;
  let viewer: Seat | null = null;
  let canAct = false;
  let selectedCard: Card | null = null;
  let showLastTrick = false;
  let lastMoves = -1;
  let lastHand = 0;
  let trickDoneAt = 0;
  let handOverAt = 0;

  const motion = new Motion(280);
  let handHits: (Placed & { card: Card; legal: boolean })[] = [];
  let centerHit: { x: number; y: number; w: number; h: number } | null = null;
  let lastTrickBtnHit: { x: number; y: number; w: number; h: number } | null = null;

  const drawBreakdown = (g: CanvasRenderingContext2D, v: SpadesView, w: number, h: number, myTeam: 0 | 1, now: number) => {
    const bd = v.handBreakdown;
    if (!bd) return;
    const oppTeam: 0 | 1 = myTeam === 0 ? 1 : 0;
    const cols: [string, TeamHandBreakdown, string][] = [
      ['Us', bd[myTeam], TEAM_COLOR[myTeam]],
      ['Them', bd[oppTeam], TEAM_COLOR[oppTeam]],
    ];

    const pw = Math.min(w - 20, 420);
    const ph = Math.min(h - 70, 248);
    const px = (w - pw) / 2;
    const py = Math.max(48, (h - ph) / 2 - 10);

    g.save();
    roundRect(g, px, py, pw, ph, 14);
    g.fillStyle = 'rgba(6, 26, 17, 0.94)';
    g.fill();
    g.lineWidth = 1.5;
    g.strokeStyle = 'rgba(232, 182, 76, 0.75)';
    g.stroke();

    const titleFs = Math.max(13, Math.min(16, pw * 0.042));
    const bodyFs = Math.max(11, Math.min(13, pw * 0.034));
    feltText(g, `Hand ${v.handNumber} Breakdown`, w / 2, py + 22, { size: titleFs, color: GOLD, weight: 700 });

    const colW = (pw - 24) / 2;
    cols.forEach(([label, t, color], idx) => {
      const cx = px + 12 + colW * idx + colW / 2;
      const boxX = px + 12 + colW * idx + 4;
      const boxW = colW - 8;
      roundRect(g, boxX, py + 40, boxW, ph - 74, 10);
      g.fillStyle = 'rgba(255,255,255,0.04)';
      g.fill();
      g.lineWidth = 1;
      g.strokeStyle = 'rgba(255,255,255,0.12)';
      g.stroke();

      // Team header & stripe
      g.fillStyle = color;
      roundRect(g, boxX + 10, py + 46, boxW - 20, 3, 1.5);
      g.fill();

      g.textAlign = 'center';
      g.textBaseline = 'middle';
      g.fillStyle = color;
      g.font = `700 ${bodyFs + 1}px ${UI_FONT}`;
      g.fillText(label, cx, py + 60);

      const lines: { text: string; color?: string; bold?: boolean }[] = [];
      if (t.contract > 0) {
        const made = t.tricks >= t.contract;
        const sign = t.contractPoints >= 0 ? '+' : '';
        lines.push({
          text: `Bid ${t.contract} · Won ${t.tricks} (${sign}${t.contractPoints})`,
          color: made ? CREAM : '#fca5a5',
        });
      } else {
        lines.push({ text: 'No team contract', color: '#b9c4b5' });
      }
      for (const nil of t.nils) {
        const name = v.names[nil.seat] ?? `P${nil.seat + 1}`;
        lines.push({
          text: `${name} Nil ${nil.made ? '✓ +100' : `✗ -100 (${nil.tricks})`}`,
          color: nil.made ? '#86efac' : '#fca5a5',
        });
      }
      if (t.bagPenalty < 0) {
        lines.push({ text: `10-bag penalty: ${t.bagPenalty}`, color: '#fca5a5' });
      }
      const dSign = t.delta >= 0 ? '+' : '';
      lines.push({ text: `Hand: ${dSign}${t.delta}`, color: t.delta >= 0 ? GOLD : '#fca5a5', bold: true });
      lines.push({ text: `Total: ${t.scoreAfter} (${t.bagsAfter} bags)`, color: CREAM, bold: true });

      let ly = py + 82;
      const step = Math.min(24, (ph - 102) / Math.max(1, lines.length));
      for (const ln of lines) {
        g.fillStyle = ln.color ?? CREAM;
        g.font = `${ln.bold ? 700 : 500} ${bodyFs}px ${UI_FONT}`;
        g.fillText(ln.text, cx, ly, boxW - 12);
        ly += step;
      }
    });

    const elapsed = Math.max(0, now - handOverAt);
    const rem = Math.max(0, Math.ceil((v.timerMs - elapsed) / 1000));
    const willEnd =
      (v.teamScores[0] >= v.settings.target ||
        v.teamScores[1] >= v.settings.target ||
        v.teamScores[0] <= -200 ||
        v.teamScores[1] <= -200) &&
      v.teamScores[0] !== v.teamScores[1];
    const footText = willEnd ? `Match results in ${rem}s…` : `Next hand in ${rem}s…`;
    feltText(g, footText, w / 2, py + ph - 16, { size: 11, color: '#b9c4b5', weight: 500 });
    g.restore();
  };

  const drawLastTrickPopup = (g: CanvasRenderingContext2D, v: SpadesView, w: number, cy: number, cw: number) => {
    if (!showLastTrick || !v.lastTrick) return;
    const miniW = Math.max(36, Math.round(cw * 0.72));
    const pw = miniW * 4 + 48;
    const ph = miniW * CARD_RATIO + 48;
    const px = Math.max(8, Math.min(w - pw - 8, w - pw - 14));
    const py = Math.max(52, cy - ph / 2);

    g.save();
    roundRect(g, px, py, pw, ph, 12);
    g.fillStyle = 'rgba(5, 22, 14, 0.94)';
    g.fill();
    g.lineWidth = 1.2;
    g.strokeStyle = 'rgba(232, 182, 76, 0.65)';
    g.stroke();

    const winnerName = v.names[v.lastTrick.winner] ?? `P${v.lastTrick.winner + 1}`;
    feltText(g, `Last trick · ${winnerName} won`, px + pw / 2, py + 14, { size: 11.5, color: GOLD });

    v.lastTrick.cards.forEach((tc, i) => {
      const cx = px + 14 + miniW / 2 + i * (miniW + 6);
      const cardY = py + 28 + (miniW * CARD_RATIO) / 2;
      drawCard(g, tc.card, cx, cardY, miniW, { highlight: tc.seat === v.lastTrick!.winner ? GOLD : null });
    });
    g.restore();
  };

  const draw = (g: CanvasRenderingContext2D, w: number, h: number, now: number) => {
    const v = view;
    if (!v) return;
    const me = viewer ?? ctx.localSeats[0] ?? 0;
    const myTeam = teamOf(me);
    const oppTeam: 0 | 1 = myTeam === 0 ? 1 : 0;

    const L = spadesLayout(w, h);
    const { cw, small, plateScale, tcw, handY, myPlateY, topFanY, topPlateY, cy } = L;

    const spots: (Pt & { side: 'bottom' | 'left' | 'top' | 'right' })[] = Array.from({ length: 4 }, (_, s) => {
      const k = (s - me + 4) % 4;
      if (k === 0) return { x: w / 2, y: myPlateY, side: 'bottom' };
      if (k === 1) return { x: L.sideX, y: cy, side: 'left' };
      if (k === 2) return { x: w / 2, y: topPlateY, side: 'top' };
      return { x: w - L.sideX, y: cy, side: 'right' };
    });

    // Top Scoreboard Pill
    const scoreText = `Us ${v.teamScores[myTeam]} (${v.teamBags[myTeam]} bags) · Them ${v.teamScores[oppTeam]} (${v.teamBags[oppTeam]} bags)`;
    const pillSize = Math.max(11, Math.min(13, w * 0.032));
    pill(g, scoreText, w / 2, 18, { size: pillSize, bg: 'rgba(5,20,13,.88)', border: 'rgba(201,164,76,.5)' });
    const subInfo = `Hand ${v.handNumber} · To ${v.settings.target}${v.spadesBroken ? ' · ♠ Broken' : ''}`;
    feltText(g, subInfo, w / 2, 38, { size: 11, color: v.spadesBroken ? GOLD : '#b9c4b5', weight: 500 });

    // Last trick toggle pill (top-right on wide screens, right of player plate on narrow screens)
    lastTrickBtnHit = null;
    if (v.lastTrick && v.phase !== 'handOver' && v.phase !== 'over') {
      const lx = w - 48;
      const ly = w >= 560 ? 18 : myPlateY;
      const lsz = pill(g, showLastTrick ? 'Hide last' : 'Last trick', lx, ly, {
        size: 11,
        bg: showLastTrick ? 'rgba(232,182,76,.22)' : 'rgba(5,20,13,.8)',
        fg: GOLD,
        border: 'rgba(201,164,76,.45)',
      });
      lastTrickBtnHit = { x: lx - lsz.w / 2, y: ly - lsz.h / 2, w: lsz.w, h: lsz.h };
    }

    // Opponents (seats != me)
    for (let s = 0; s < 4; s++) {
      if (s === me) continue;
      const sp = spots[s]!;
      const hand = v.hands[s]!;
      const count = typeof hand === 'number' ? hand : hand.length;
      const sideTop = cy - L.sideBlockH / 2;
      const fanY = sp.side === 'top' ? topFanY : sideTop + (small * CARD_RATIO) / 2;
      const maxFanW = sp.side === 'top' ? Math.min(w * 0.42, 180) : Math.min(w * 0.22, 100);
      const places = fan(count, sp.x, fanY, small, maxFanW);
      places.forEach((p, i) => {
        const key = `opp:${s}:${i}`;
        motion.from(key, { x: w / 2, y: cy, angle: 0, w: small });
        const q = motion.at(key, p, now);
        drawCard(g, typeof hand === 'number' ? null : hand[i]!, q.x, q.y, q.w, { angle: q.angle });
      });

      const bid = v.bids[s];
      const bidTxt = bid === null ? (v.phase === 'bid' && v.turn === s ? 'Bidding…' : '—') : bid === 0 ? 'Nil' : String(bid);
      const sub = v.phase === 'bid' ? (bid === null ? bidTxt : `Bid ${bidTxt}`) : `Bid ${bidTxt} · Won ${v.tricksWon[s]}`;
      const plateY = sp.side === 'top' ? topPlateY : sideTop + L.sideBlockH - L.ph / 2;
      const sz = drawSeatPlate(
        g,
        {
          name: v.names[s] ?? `P${s + 1}`,
          color: seatColor(s),
          sub,
          active: (v.phase === 'bid' || v.phase === 'play') && v.turn === s,
          badge: v.dealer === s ? 'D' : undefined,
          bot: ctx.players[s]?.kind === 'bot',
        },
        sp.x,
        plateY,
        plateScale,
      );
      drawTeamStripe(g, sp.x, plateY, sz.w, sz.h, TEAM_COLOR[teamOf(s)]);
    }

    // Center Trick
    centerHit = { x: w / 2 - tcw * 1.3, y: cy - tcw * 1.2, w: tcw * 2.6, h: tcw * 2.4 };
    if (v.trick.length > 0) {
      const sweepProgress =
        v.phase === 'trickDone' && v.trickWinner !== null ? Math.max(0, Math.min(1, (now - trickDoneAt - 750) / 380)) : 0;
      const winSpot = v.trickWinner !== null ? spots[v.trickWinner]! : { x: w / 2, y: cy };
      const easeSweep = sweepProgress * sweepProgress;

      for (const tc of v.trick) {
        const rel = (tc.seat - me + 4) % 4;
        const base = trickSlot(rel, w / 2, cy, tcw);
        const origin =
          tc.seat === me ? { x: w / 2, y: handY, angle: 0, w: cw } : { x: spots[tc.seat]!.x, y: spots[tc.seat]!.y, angle: 0, w: small };
        const key = `card:${tc.card}`;
        motion.from(key, origin);
        const q = motion.at(key, base, now);
        const drawX = q.x + (winSpot.x - q.x) * easeSweep;
        const drawY = q.y + (winSpot.y - q.y) * easeSweep;
        const drawW = q.w * (1 - 0.35 * easeSweep);
        const isWin = v.phase === 'trickDone' && v.trickWinner === tc.seat;
        drawCard(g, tc.card, drawX, drawY, drawW, {
          angle: q.angle,
          highlight: isWin ? GOLD : null,
          alpha: 1 - 0.55 * easeSweep,
        });
      }
    }
    if (v.phase === 'trickDone' && v.trickWinner !== null) {
      feltText(g, `${v.names[v.trickWinner]} wins the trick`, w / 2, L.statusY, { size: 12.5, color: GOLD, weight: 700 });
    } else if (v.phase === 'bid') {
      feltText(g, v.turn === me && canAct ? 'Choose your bid below' : `Waiting for ${v.names[v.turn]} to bid…`, w / 2, L.statusY, {
        size: 13,
        color: v.turn === me && canAct ? GOLD : CREAM,
      });
    }

    // My hand (bottom)
    const mine = v.hands[me];
    const hand = Array.isArray(mine) ? sortHand(mine, { aceHigh: true, bySuit: true }) : [];
    const legal = v.phase === 'play' && canAct ? new Set(legalCards(hand, v.trick, v.spadesBroken)) : null;
    const places = fan(hand.length, w / 2, handY, cw, w - 16 - cw * 0.14, { arc: 0.55 });
    handHits = [];
    places.forEach((p, i) => {
      const c = hand[i]!;
      const isLegal = legal ? legal.has(c) : true;
      const isSel = selectedCard === c;
      const lift = isSel ? cw * 0.28 : 0;
      const key = `card:${c}`;
      motion.from(key, { x: w / 2, y: cy, angle: 0, w: cw }, lastMoves <= 0 ? i * 35 : 0);
      const q = motion.at(key, { ...p, y: p.y - lift }, now);
      drawCard(g, c, q.x, q.y, q.w, {
        angle: q.angle,
        highlight: isSel ? GOLD : null,
        dim: legal !== null && !isLegal,
      });
      handHits.push({ ...q, card: c, legal: isLegal });
    });

    // My seat plate
    const myBid = v.bids[me];
    const myBidTxt = myBid === null ? (v.phase === 'bid' && v.turn === me ? 'Bidding…' : '—') : myBid === 0 ? 'Nil' : String(myBid);
    const mySub = v.phase === 'bid' ? (myBid === null ? myBidTxt : `Bid ${myBidTxt}`) : `Bid ${myBidTxt} · Won ${v.tricksWon[me]}`;
    const mySz = drawSeatPlate(
      g,
      {
        name: v.names[me] ?? 'You',
        color: seatColor(me),
        sub: mySub,
        active: (v.phase === 'bid' || v.phase === 'play') && v.turn === me,
        badge: v.dealer === me ? 'D' : undefined,
        bot: ctx.players[me]?.kind === 'bot',
      },
      w / 2,
      myPlateY,
      plateScale,
    );
    drawTeamStripe(g, w / 2, myPlateY, mySz.w, mySz.h, TEAM_COLOR[myTeam]);

    if (v.phase === 'play' && canAct) {
      const hint = selectedCard ? `Tap ${cardLabel(selectedCard)} again to play` : 'Tap a highlighted card to play';
      feltText(g, hint, w / 2, L.statusY, { size: 12, color: GOLD });
    }

    if (v.phase === 'handOver') {
      drawBreakdown(g, v, w, h, myTeam, now);
    }

    drawLastTrickPopup(g, v, w, cy, cw);

    motion.endFrame();
    const keepAnimating = motion.busy(now) || v.phase === 'trickDone' || v.phase === 'handOver';
    if (keepAnimating) table.pc.animate(v.phase === 'handOver' ? 1000 : Math.max(motion.remaining(now), 1200));
  };

  const table = new CardTable(ctx.mount, draw);

  const playSelected = () => {
    if (!canAct || !view || view.phase !== 'play' || !selectedCard) return;
    ctx.act({ t: 'play', card: selectedCard });
    selectedCard = null;
  };

  const updateBar = () => {
    const v = view;
    if (!v || !canAct || v.phase === 'over' || v.phase === 'trickDone') {
      table.bar.set([]);
      return;
    }
    if (v.phase === 'bid') {
      const start = v.settings.nil ? 0 : 1;
      const btns = [];
      for (let n = start; n <= 13; n++) {
        const label = n === 0 ? '0 (Nil)' : String(n);
        btns.push({
          label,
          onClick: () => {
            ctx.sound('click');
            ctx.act({ t: 'bid', n });
          },
        });
      }
      table.bar.set(btns);
      // Tag bid buttons with compact class for wrapping on 360px screens
      const row = table.bar.el.querySelector('.card-bar-row');
      if (row) {
        row.querySelectorAll('button').forEach((btn, idx) => {
          btn.classList.add('bid-btn');
          if (start === 0 && idx === 0) btn.classList.add('bid-nil');
        });
      }
      return;
    }
    if (v.phase === 'play') {
      if (selectedCard) {
        table.bar.set([
          { label: `Play ${cardLabel(selectedCard)}`, primary: true, onClick: playSelected },
          {
            label: 'Cancel',
            onClick: () => {
              selectedCard = null;
              updateBar();
              table.pc.redraw();
            },
          },
        ]);
      } else {
        table.bar.set([{ label: 'Pick a card to play', onClick: () => undefined, disabled: true }]);
      }
      return;
    }
    if (v.phase === 'handOver') {
      const willEnd =
        (v.teamScores[0] >= v.settings.target ||
          v.teamScores[1] >= v.settings.target ||
          v.teamScores[0] <= -200 ||
          v.teamScores[1] <= -200) &&
        v.teamScores[0] !== v.teamScores[1];
      table.bar.set([
        {
          label: willEnd ? 'See Results' : 'Next Hand',
          primary: true,
          onClick: () => {
            ctx.sound('click');
            ctx.act({ t: 'next' });
          },
        },
      ]);
    }
  };

  const onDown = (e: PointerEvent) => {
    if (!view) return;
    const p = table.pc.point(e);

    if (lastTrickBtnHit && inRect(p, lastTrickBtnHit.x, lastTrickBtnHit.y, lastTrickBtnHit.w, lastTrickBtnHit.h)) {
      showLastTrick = !showLastTrick;
      ctx.sound('click');
      table.pc.redraw();
      return;
    }

    if (!canAct || view.phase !== 'play') return;

    if (selectedCard && centerHit && inRect(p, centerHit.x, centerHit.y, centerHit.w, centerHit.h)) {
      playSelected();
      return;
    }

    const idx = hitCard(handHits, p);
    if (idx >= 0) {
      const hit = handHits[idx]!;
      if (!hit.legal) {
        ctx.sound('error');
        return;
      }
      if (selectedCard === hit.card) {
        playSelected();
      } else {
        selectedCard = hit.card;
        ctx.sound('click');
        updateBar();
        table.pc.redraw();
      }
    }
  };
  table.pc.canvas.addEventListener('pointerdown', onDown);

  return {
    update(v, who, act) {
      const prevMoves = lastMoves;
      const prevPhase = view?.phase;
      if (lastHand !== v.handNumber) {
        lastHand = v.handNumber;
        ctx.sound('shuffle');
        showLastTrick = false;
      } else if (prevMoves >= 0 && v.moves !== prevMoves) {
        if (v.phase === 'trickDone' && prevPhase !== 'trickDone') {
          trickDoneAt = performance.now();
          ctx.sound('claim');
        } else if (v.phase === 'handOver' && prevPhase !== 'handOver') {
          handOverAt = performance.now();
          ctx.sound('chips');
        } else if (v.phase === 'play' && prevPhase === 'play') {
          ctx.sound('deal');
        }
      }

      view = v;
      viewer = who;
      canAct = act;
      lastMoves = v.moves;

      const me = who ?? ctx.localSeats[0] ?? 0;
      const mine = v.hands[me];
      if (!act || v.phase !== 'play' || !Array.isArray(mine) || !mine.includes(selectedCard ?? '')) {
        selectedCard = null;
      }

      updateBar();
      table.pc.redraw();
      if (v.phase === 'trickDone') table.pc.animate(1250);
      if (v.phase === 'handOver') table.pc.animate(6100);
    },
    destroy() {
      table.pc.canvas.removeEventListener('pointerdown', onDown);
      table.destroy();
    },
  };
}
