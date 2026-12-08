/**
 * Bluff UI: felt table + fanned hand + 13-rank picker + messy pile + speech bubble + red "Bluff!" countdown button.
 */
import { keysFor, Motion } from '../../cards/anim';
import { seatColor } from '../../cards/colors';
import { CardTable } from '../../cards/controls';
import { RANKS, sortHand, type Card } from '../../cards/deck';
import { fan, hitCard, type Placed, type Pt } from '../../cards/layout';
import { CARD_RATIO, CREAM, drawCard, drawSeatPlate, drawSlot, feltText, GOLD, pill, roundRect, UI_FONT } from '../../cards/render';
import type { GameUI, Seat, UICtx } from '../types';
import { ordinal, rankWord, type BluffAction, type BluffReveal, type BluffSettings, type BluffView } from './engine';

const RANK_LABELS: { r: string; label: string }[] = RANKS.split('').map((r) => ({ r, label: r === 'T' ? '10' : r }));

function drawSpeechBubble(
  g: CanvasRenderingContext2D,
  text: string,
  cx: number,
  cy: number,
  target: Pt,
  borderColor: string,
  size: number,
): void {
  g.save();
  g.font = `700 ${size}px ${UI_FONT}`;
  const tw = g.measureText(text).width;
  const bw = tw + size * 1.4;
  const bh = size * 1.9;
  const x = cx - bw / 2;
  const y = cy - bh / 2;

  // Tail pointing toward speaker
  const dx = target.x - cx;
  const dy = target.y - cy;
  const len = Math.hypot(dx, dy) || 1;
  const ux = dx / len;
  const uy = dy / len;
  const px = -uy;
  const py = ux;
  const tipX = cx + ux * Math.min(len * 0.45, Math.max(bw, bh) * 0.55 + 12);
  const tipY = cy + uy * Math.min(len * 0.45, Math.max(bw, bh) * 0.55 + 12);
  const baseX = cx + ux * (Math.min(bw, bh) * 0.35);
  const baseY = cy + uy * (Math.min(bw, bh) * 0.35);

  g.fillStyle = '#fdfcf7';
  g.strokeStyle = borderColor;
  g.lineWidth = 2;

  g.beginPath();
  g.moveTo(baseX + px * 6, baseY + py * 6);
  g.lineTo(tipX, tipY);
  g.lineTo(baseX - px * 6, baseY - py * 6);
  g.closePath();
  g.fill();
  g.stroke();

  roundRect(g, x, y, bw, bh, bh / 2);
  g.fill();
  g.stroke();

  g.fillStyle = '#14221a';
  g.textAlign = 'center';
  g.textBaseline = 'middle';
  g.fillText(text, cx, cy + 0.5);
  g.restore();
}

export interface BluffLayout {
  cw: number;
  ch: number;
  lift: number;
  arc: number;
  handCy: number;
  handSpan: number;
  plateCy: number;
  plateH: number;
  plateScale: number;
  /** Opponent card width. */
  sw: number;
  opp: { x: number; slotW: number; cardsCy: number; plateCy: number }[];
  mid: { top: number; bottom: number; cy: number; cw: number; lineA: number; lineB: number; lineC: number };
}

const SLOT = 24; // height of one text line in the centre zone

/**
 * Zoned vertical layout for a w x h canvas: opponents (top) · centre (3 text lines + pile) · my plate · my hand (bottom).
 * Picks the biggest card width at which every zone fits.
 */
export function computeLayout(w: number, h: number, nOpp: number, _nHand = 0): BluffLayout {
  const plateScale = Math.max(0.8, Math.min(1, w / 450));
  const plateH = 40 * plateScale;
  const arc = 0.3;
  const perRowMax = Math.max(1, Math.floor(w / (122 * plateScale)));
  const rows = Math.max(1, Math.ceil(nOpp / perRowMax));
  const perRow = Math.max(1, Math.ceil(nOpp / rows));
  const maxCw = Math.min(100, w / 6.4, h * 0.2);
  const top = 6;
  let cw = 36;
  for (let c = Math.floor(maxCw); c >= 36; c--) {
    const sh = Math.max(24, Math.round(c * 0.5)) * CARD_RATIO;
    const oppH = rows * (sh + 3 + plateH + 6);
    const handH = c * CARD_RATIO * 1.25 + arc * c * 0.5 + 3 + 8;
    const midMin = SLOT * 4 + c * 0.8 * CARD_RATIO;
    if (top + oppH + midMin + 4 + plateH + 4 + handH <= h) {
      cw = c;
      break;
    }
  }
  const ch = cw * CARD_RATIO;
  const lift = ch * 0.25;
  const handCy = h - 8 - 3 - arc * cw * 0.25 - ch / 2;
  const plateCy = handCy - ch / 2 - lift - 4 - plateH / 2;
  const sw = Math.max(24, Math.round(cw * 0.5));
  const sh = sw * CARD_RATIO;
  const cell = sh + 3 + plateH + 6;
  const opp: BluffLayout['opp'] = [];
  for (let i = 0; i < nOpp; i++) {
    const r = Math.floor(i / perRow);
    const inRow = Math.min(perRow, nOpp - r * perRow);
    const j = i - r * perRow;
    const slotW = w / inRow;
    const y0 = top + r * cell;
    opp.push({ x: slotW * (j + 0.5), slotW, cardsCy: y0 + sh / 2, plateCy: y0 + sh + 3 + plateH / 2 });
  }
  const midTop = top + rows * cell + 2;
  const midBottom = plateCy - plateH / 2 - 4;
  const M = midBottom - midTop;
  const midCw = Math.max(32, Math.min(cw * 1.4, (M - SLOT * 4) / CARD_RATIO, (w - 2 * 90) / 1.8));
  const group = SLOT * 3 + midCw * CARD_RATIO + 8;
  const g0 = midTop + Math.max(0, (M - group) / 2);
  return {
    cw,
    ch,
    lift,
    arc,
    handCy,
    handSpan: w - 28,
    plateCy,
    plateH,
    plateScale,
    sw,
    opp,
    mid: {
      top: midTop,
      bottom: midBottom,
      cy: g0 + SLOT + 4 + (midCw * CARD_RATIO) / 2,
      cw: midCw,
      lineA: g0 + SLOT / 2,
      lineB: g0 + SLOT + 8 + midCw * CARD_RATIO + SLOT / 2,
      lineC: g0 + SLOT * 2 + 8 + midCw * CARD_RATIO + SLOT / 2,
    },
  };
}

export function createUI(ctx: UICtx<BluffAction, BluffSettings>): GameUI<BluffView> {
  ensureBluffStyle();

  let view: BluffView | null = null;
  let viewer: Seat | null = null;
  let canAct = false;
  let lastMoves = -1;
  let lastWindowSeq = -1;
  let windowStartedAt = 0;
  let revealHold: { rev: BluffReveal; moves: number; until: number } | null = null;

  // Selected card keys (from keysFor(sortedHand, 'me:')) so duplicates in 2-deck games are tracked cleanly.
  const selectedKeys = new Set<string>();
  let chosenRank: string | null = null;

  const motion = new Motion(300);
  let handHits: (Placed & { card: Card; key: string })[] = [];
  let bluffBtnHit: { cx: number; cy: number; r: number } | null = null;

  // 13-rank selector strip mounted inside the action bar when starting a round.
  const rankRow = document.createElement('div');
  rankRow.className = 'bluff-ranks';
  rankRow.hidden = true;
  const rankButtons = new Map<string, HTMLButtonElement>();
  for (const { r, label } of RANK_LABELS) {
    const b = document.createElement('button');
    b.type = 'button';
    b.className = 'bluff-rank-btn';
    b.textContent = label;
    b.setAttribute('aria-label', `Declare ${rankWord(r, 2)}`);
    b.addEventListener('click', () => {
      chosenRank = chosenRank === r ? null : r;
      ctx.sound('click');
      syncRankButtons();
      updateBar();
      table.pc.redraw();
    });
    rankButtons.set(r, b);
    rankRow.append(b);
  }

  const syncRankButtons = () => {
    const v = view;
    const me = viewer ?? 0;
    const mine = v && Array.isArray(v.hands[me]) ? (v.hands[me] as Card[]) : [];
    const counts = new Map<string, number>();
    for (const c of mine) counts.set(c[0]!, (counts.get(c[0]!) ?? 0) + 1);
    for (const { r } of RANK_LABELS) {
      const btn = rankButtons.get(r)!;
      btn.classList.toggle('on', chosenRank === r);
      btn.classList.toggle('has', (counts.get(r) ?? 0) > 0);
    }
  };

  const getSortedMyHand = (v: BluffView, me: Seat): Card[] => {
    const mine = v.hands[me];
    return Array.isArray(mine) ? sortHand(mine, { bySuit: false }) : [];
  };

  const selectedCardsFromView = (v: BluffView, me: Seat): Card[] => {
    const hand = getSortedMyHand(v, me);
    const keys = keysFor(hand, 'me:');
    const out: Card[] = [];
    for (let i = 0; i < hand.length; i++) {
      if (selectedKeys.has(keys[i]!)) out.push(hand[i]!);
    }
    return out;
  };

  const clearSelection = () => {
    selectedKeys.clear();
    chosenRank = null;
  };

  const playAction = () => {
    if (!view || !canAct || viewer === null) return;
    const me = viewer;
    if (view.turn !== me) return;
    const cards = selectedCardsFromView(view, me);
    if (cards.length < 1 || cards.length > view.maxPlay) return;
    const rank = view.declaredRank ?? chosenRank;
    if (!rank) return;
    clearSelection();
    ctx.act({ t: 'play', cards, rank });
  };

  const passAction = () => {
    if (!view || !canAct || viewer === null || view.turn !== viewer || view.declaredRank === null) return;
    clearSelection();
    ctx.act({ t: 'pass' });
  };

  const callAction = () => {
    if (!view || !canAct || viewer === null) return;
    if (!view.window.open || !view.window.callers.includes(viewer)) return;
    clearSelection();
    ctx.act({ t: 'call' });
  };

  const draw = (g: CanvasRenderingContext2D, w: number, h: number, now: number) => {
    const v = view;
    if (!v) return;
    const n = v.hands.length;
    const me = viewer ?? ctx.localSeats[0] ?? 0;
    const myHand = getSortedMyHand(v, me);
    const opps: Seat[] = [];
    for (let k = 1; k < n; k++) opps.push((me + k) % n);
    const L = computeLayout(w, h, opps.length, myHand.length);
    const { cw, mid } = L;
    const pilePos: Pt = { x: w / 2, y: mid.cy };
    const pilePlaced: Placed = { x: pilePos.x, y: pilePos.y, angle: 0, w: mid.cw };
    const capSize = Math.max(11, Math.min(14, cw * 0.22));
    const spotOf = new Map<Seat, Pt>();
    opps.forEach((s, i) => spotOf.set(s, { x: L.opp[i]!.x, y: L.opp[i]!.cardsCy }));

    const rev = v.reveal ?? (revealHold && now < revealHold.until ? revealHold.rev : null);
    const revMoves = v.reveal ? v.moves : (revealHold?.moves ?? 0);
    if (!v.reveal && revealHold && now < revealHold.until) table.pc.animate(revealHold.until - now);

    // 1. Centre: pile or reveal, with three separate text slots (A above, B below, C hint)
    if (rev) {
      const places = fan(rev.cards.length, pilePos.x, pilePos.y, mid.cw, w - 24, { maxStep: mid.cw * 0.72 });
      const revKeys = keysFor(rev.cards, `rev:${revMoves}:`);
      places.forEach((p, i) => {
        motion.from(revKeys[i]!, { ...pilePlaced, w: mid.cw * 0.7 }, i * 35);
        const q = motion.at(revKeys[i]!, p, now);
        drawCard(g, rev.cards[i]!, q.x, q.y, q.w, { faceDown: false, highlight: rev.wasBluff ? '#ef4444' : '#22c55e' });
      });
      pill(g, rev.wasBluff ? 'Bluff!' : 'Truth!', w / 2, mid.lineA, {
        size: capSize + 2,
        bg: rev.wasBluff ? '#b91c1c' : '#15803d',
        fg: '#fff',
        border: '#fdfcf7',
      });
      pill(g, `${v.names[rev.loser]} takes ${rev.pileSize}`, w / 2, mid.lineB, { size: capSize });
    } else if (v.pile > 0) {
      const lastCount = v.lastPlay?.count ?? 0;
      const underCount = Math.max(0, v.pile - lastCount);
      const stackLayers = Math.min(9, underCount);
      const pw = mid.cw * 0.94;
      for (let i = 0; i < stackLayers; i++) {
        const dx = (((i * 37) % 11) - 5) * 1.6;
        const dy = (((i * 53) % 9) - 4) * 1.3;
        const ang = (((i * 29) % 13) - 6) * 0.04;
        drawCard(g, null, pilePos.x + dx - mid.cw * 0.08, pilePos.y + dy, pw, { angle: ang, shadow: i === 0 });
      }
      if (v.lastPlay) {
        const lp = v.lastPlay;
        const lpW = pw;
        const lpPlaces = fan(lp.count, pilePos.x + mid.cw * 0.18, pilePos.y, lpW, mid.cw * 1.5, { arc: 0.2, maxStep: lpW * 0.28 });
        const fromSpot = spotOf.get(lp.seat) ?? { x: w / 2, y: h - 40 };
        lpPlaces.forEach((p, i) => {
          const k = `lp:${v.window.seq}:${i}`;
          motion.from(k, { x: fromSpot.x, y: fromSpot.y, angle: 0, w: lpW * 0.6 }, i * 35);
          const q = motion.at(k, p, now);
          drawCard(g, null, q.x, q.y, q.w, { angle: q.angle, highlight: v.window.open ? seatColor(lp.seat) : null });
        });
        drawSpeechBubble(g, `${lp.count} ${rankWord(lp.rank, lp.count)}`, w / 2, mid.lineA, { x: w / 2, y: mid.lineA - 40 }, seatColor(lp.seat), Math.max(12, Math.min(15, cw * 0.22)));
      }
      pill(g, `${v.pile} in pile${v.discarded > 0 ? ` · ${v.discarded} discarded` : ''}`, w / 2, mid.lineB, { size: capSize });
    } else {
      drawSlot(g, pilePos.x, pilePos.y, mid.cw, v.declaredRank ? rankWord(v.declaredRank, 2) : 'Start');
      if (v.discarded > 0) pill(g, `${v.discarded} discarded`, w / 2, mid.lineB, { size: capSize, fg: CREAM });
    }

    if (!rev && v.declaredRank && !v.lastPlay) {
      pill(g, `Rank: ${rankWord(v.declaredRank, 2)}`, w / 2, mid.lineA, { size: capSize, border: GOLD });
    }

    // 2. Opponents across the top zone (cards, then plate underneath)
    opps.forEach((s, i) => {
      const o = L.opp[i]!;
      const hand = v.hands[s]!;
      const count = typeof hand === 'number' ? hand : hand.length;
      const finIdx = v.finished.indexOf(s);
      const isFin = finIdx >= 0;
      const places = fan(count, o.x, o.cardsCy, L.sw, Math.min(o.slotW - 12, 150));
      const keys = typeof hand === 'number' ? places.map((_, j) => `o${s}:${j}`) : keysFor(hand, `o${s}:`);
      const origin = rev && rev.loser === s ? pilePlaced : { x: w / 2, y: mid.cy, angle: 0, w: L.sw };
      places.forEach((p, j) => {
        motion.from(keys[j]!, origin, lastMoves < 0 ? j * 18 : 0);
        const q = motion.at(keys[j]!, p, now);
        drawCard(g, typeof hand === 'number' ? null : hand[j]!, q.x, q.y, q.w, { angle: q.angle });
      });
      let sub = isFin ? `Finished ${ordinal(finIdx + 1)}` : `${count} card${count === 1 ? '' : 's'}`;
      if (!isFin && v.passed.includes(s)) sub += ' · Pass';
      drawSeatPlate(
        g,
        {
          name: v.names[s] ?? `P${s + 1}`,
          color: seatColor(s),
          sub,
          active: !v.over && v.turn === s,
          out: isFin,
          badge: isFin ? ordinal(finIdx + 1) : undefined,
          bot: ctx.players[s]?.kind === 'bot',
        },
        o.x,
        o.plateCy,
        L.plateScale,
      );
    });

    // 3. My plate, then my hand at the bottom
    const myPlaces = fan(myHand.length, w / 2, L.handCy, cw, L.handSpan, { arc: L.arc });
    const myKeys = keysFor(myHand, 'me:');
    const myOrigin = rev && rev.loser === me ? pilePlaced : { x: w / 2, y: mid.cy, angle: 0, w: cw };

    handHits = [];
    myPlaces.forEach((p, i) => {
      const c = myHand[i]!;
      const k = myKeys[i]!;
      const isSel = selectedKeys.has(k);
      motion.from(k, myOrigin, lastMoves < 0 ? i * 25 : 0);
      const q = motion.at(k, { ...p, y: p.y - (isSel ? L.lift : 0) }, now);
      drawCard(g, c, q.x, q.y, q.w, { angle: q.angle, highlight: isSel ? GOLD : null });
      handHits.push({ ...q, card: c, key: k });
    });

    const myFinIdx = v.finished.indexOf(me);
    const myIsFin = myFinIdx >= 0;
    const mySub = myIsFin ? `Finished ${ordinal(myFinIdx + 1)}` : `${myHand.length} card${myHand.length === 1 ? '' : 's'}${v.passed.includes(me) ? ' · Pass' : ''}`;
    drawSeatPlate(
      g,
      {
        name: v.names[me] ?? 'You',
        color: seatColor(me),
        sub: mySub,
        active: !v.over && v.turn === me,
        out: myIsFin,
        badge: myIsFin ? ordinal(myFinIdx + 1) : undefined,
        bot: ctx.players[me]?.kind === 'bot',
      },
      w / 2,
      L.plateCy,
      L.plateScale,
    );

    // 4. Big red "Bluff!" button with shrinking countdown ring, beside the pile
    bluffBtnHit = null;
    const showBluffBtn = canAct && !v.over && v.window.open && v.window.callers.includes(me);
    if (showBluffBtn) {
      const elapsed = Math.max(0, now - windowStartedAt);
      const frac = Math.max(0, Math.min(1, 1 - elapsed / v.window.limitMs));
      const r = Math.max(26, Math.min(40, cw * 0.55, (mid.bottom - mid.top) * 0.22));
      const bx = Math.min(w - r - 12, pilePos.x + mid.cw * 1.05 + r + 10);
      const by = pilePos.y;

      g.save();
      g.beginPath();
      g.arc(bx, by + 3, r, 0, Math.PI * 2);
      g.fillStyle = 'rgba(0,0,0,.38)';
      g.fill();
      g.beginPath();
      g.arc(bx, by, r, 0, Math.PI * 2);
      g.fillStyle = '#dc2626';
      g.fill();
      g.lineWidth = 2;
      g.strokeStyle = '#fecaca';
      g.stroke();
      if (frac > 0) {
        g.beginPath();
        g.arc(bx, by, r + 5, -Math.PI / 2, -Math.PI / 2 + Math.PI * 2 * frac);
        g.lineWidth = 4;
        g.lineCap = 'round';
        g.strokeStyle = frac < 0.28 ? '#fde047' : '#fff';
        g.stroke();
      }
      g.fillStyle = '#fff';
      g.font = `800 ${Math.max(12, r * 0.38)}px ${UI_FONT}`;
      g.textAlign = 'center';
      g.textBaseline = 'middle';
      g.fillText('BLUFF!', bx, by + 0.5);
      g.restore();

      bluffBtnHit = { cx: bx, cy: by, r: r + 8 };
      if (frac > 0) table.pc.animate(Math.max(16, v.window.limitMs - elapsed));
    } else if (canAct && !v.over && v.turn === me && selectedKeys.size === 0) {
      const hint = v.declaredRank
        ? `Tap 1–${v.maxPlay} cards to play as ${rankWord(v.declaredRank, 2)}, or Pass`
        : `Tap 1–${v.maxPlay} cards and pick a rank to start`;
      feltText(g, hint, w / 2, mid.lineC, { size: Math.max(11, Math.min(13, w * 0.032)), color: GOLD, maxWidth: w - 24 });
    }

    motion.endFrame();
    if (motion.busy(now)) table.pc.animate(motion.remaining(now));
  };

  const table = new CardTable(ctx.mount, draw);
  table.bar.el.insertBefore(rankRow, table.bar.el.firstChild);

  const updateBar = () => {
    const v = view;
    const me = viewer ?? 0;
    const isMyTurn = !!v && canAct && !v.over && v.turn === me;
    const showRanks = isMyTurn && v.declaredRank === null;
    rankRow.hidden = !showRanks;
    if (showRanks) syncRankButtons();

    if (!v || !canAct || v.over) {
      table.bar.set([]);
      return;
    }

    if (!isMyTurn) {
      if (v.window.open && v.window.callers.includes(me)) {
        table.bar.set([{ label: 'Call Bluff!', danger: true, onClick: callAction }]);
      } else {
        table.bar.set([]);
      }
      return;
    }

    const count = selectedCardsFromView(v, me).length;
    if (v.declaredRank === null) {
      const btns = [];
      if (count > 0 && chosenRank) {
        btns.push({
          label: `Play ${count} as ${rankWord(chosenRank, count)}`,
          primary: true,
          onClick: playAction,
        });
      } else if (count > 0) {
        btns.push({ label: 'Pick a rank above', disabled: true, onClick: () => undefined });
      } else if (chosenRank) {
        btns.push({ label: `Select 1–${v.maxPlay} cards`, disabled: true, onClick: () => undefined });
      } else {
        btns.push({ label: 'Select cards & rank', disabled: true, onClick: () => undefined });
      }
      if (count > 0) {
        btns.push({
          label: 'Clear',
          onClick: () => {
            selectedKeys.clear();
            updateBar();
            table.pc.redraw();
          },
        });
      }
      table.bar.set(btns);
    } else {
      const rank = v.declaredRank;
      table.bar.set([
        count > 0
          ? { label: `Play ${count} as ${rankWord(rank, count)}`, primary: true, onClick: playAction }
          : { label: `Play as ${rankWord(rank, 2)}`, disabled: true, onClick: () => undefined },
        { label: 'Pass', onClick: passAction },
      ]);
    }
  };

  const onDown = (e: PointerEvent) => {
    if (!canAct || !view || viewer === null) return;
    const p = table.pc.point(e);

    // Check big red Bluff! button first
    if (bluffBtnHit && Math.hypot(p.x - bluffBtnHit.cx, p.y - bluffBtnHit.cy) <= bluffBtnHit.r) {
      callAction();
      return;
    }

    if (view.turn !== viewer) return;
    const idx = hitCard(handHits, p);
    if (idx >= 0) {
      const hit = handHits[idx]!;
      if (selectedKeys.has(hit.key)) {
        selectedKeys.delete(hit.key);
      } else if (selectedKeys.size < view.maxPlay) {
        selectedKeys.add(hit.key);
      } else {
        ctx.sound('error');
        return;
      }
      ctx.sound('click');
      updateBar();
      table.pc.redraw();
    }
  };
  table.pc.canvas.addEventListener('pointerdown', onDown);

  return {
    update(v, who, act) {
      if (lastMoves < 0) {
        ctx.sound('shuffle');
      } else if (v.moves !== lastMoves && v.lastEvent) {
        const ev = v.lastEvent;
        if (ev.t === 'call' && v.reveal) {
          ctx.sound(v.reveal.wasBluff ? 'claim' : 'flip');
        } else if (ev.t === 'play') {
          ctx.sound('deal');
        } else if (ev.t === 'discard') {
          ctx.sound('knock');
        } else if (ev.t === 'pass') {
          ctx.sound('click');
        }
        if (ev.finishedSeat !== undefined && ev.finishedSeat === who) {
          ctx.sound('win');
        }
      }

      if (v.window.open && v.window.seq !== lastWindowSeq) {
        lastWindowSeq = v.window.seq;
        windowStartedAt = performance.now();
      }

      // Drop invalid selection when turn/state changes or cards disappeared.
      if (!act || who === null || v.turn !== who || v.moves !== lastMoves) {
        clearSelection();
      }

      // Keep the revealed cards on screen for a moment even if the next move follows quickly.
      if (v.reveal && v.moves !== lastMoves) revealHold = { rev: v.reveal, moves: v.moves, until: performance.now() + 2200 };
      view = v;
      viewer = who;
      canAct = act;
      lastMoves = v.moves;

      updateBar();
      table.pc.redraw();
    },
    destroy() {
      table.pc.canvas.removeEventListener('pointerdown', onDown);
      table.destroy();
    },
  };
}

let styled = false;
function ensureBluffStyle(): void {
  if (styled || typeof document === 'undefined') return;
  styled = true;
  const s = document.createElement('style');
  s.textContent = `
.bluff-ranks {
  display: grid;
  grid-template-columns: repeat(13, minmax(0, 1fr));
  gap: 4px;
  max-width: 580px;
  width: 100%;
  margin: 0 auto;
}
@media (max-width: 520px) {
  .bluff-ranks {
    grid-template-columns: repeat(7, minmax(0, 1fr));
  }
}
.bluff-rank-btn {
  min-height: 32px;
  padding: 2px 0;
  border-radius: 8px;
  border: 1px solid rgba(201, 164, 76, .45);
  background: rgba(6, 26, 17, .9);
  color: #b9c4b5;
  font-weight: 700;
  font-size: 12.5px;
  text-align: center;
  transition: background .12s, border-color .12s, color .12s;
}
.bluff-rank-btn.has {
  color: #f3ead3;
  border-color: rgba(232, 182, 76, .7);
  background: rgba(16, 56, 38, .92);
}
.bluff-rank-btn.on {
  background: #e8b64c;
  color: #1b1405;
  border-color: transparent;
}
`;
  document.head.append(s);
}
