/**
 * Least Count UI: CardTable felt canvas + ActionBar.
 * Supports 2–6 players from 360px portrait phones to wide desktops.
 */
import { keysFor, Motion } from '../../cards/anim';
import { seatColor } from '../../cards/colors';
import { CardTable, type BarButton } from '../../cards/controls';
import { cardLabel, isJoker, sortHand, type Card } from '../../cards/deck';
import { fan, hitCard, inRect, row, type Placed, type Pt } from '../../cards/layout';
import { CARD_RATIO, CREAM, drawCard, drawPile, drawSeatPlate, drawSlot, feltText, GOLD, pill, roundRect, UI_FONT } from '../../cards/render';
import type { GameUI, Seat, UICtx } from '../types';
import { canShow, isActiveJoker, type LCAction, type LCSettings, type LCView } from './engine';

const RED_ACCENT = '#ef4444';

function drawGoldStar(g: CanvasRenderingContext2D, cx: number, cy: number, r: number): void {
  g.save();
  g.beginPath();
  for (let i = 0; i < 10; i++) {
    const a = -Math.PI / 2 + (i * Math.PI) / 5;
    const rad = i % 2 === 0 ? r : r * 0.45;
    const x = cx + Math.cos(a) * rad;
    const y = cy + Math.sin(a) * rad;
    if (i === 0) g.moveTo(x, y);
    else g.lineTo(x, y);
  }
  g.closePath();
  g.fillStyle = '#fbbf24';
  g.fill();
  g.lineWidth = Math.max(0.9, r * 0.2);
  g.strokeStyle = '#78350f';
  g.stroke();
  g.restore();
}

function drawCardWithJokerBadge(
  g: CanvasRenderingContext2D,
  card: Card | null,
  q: Placed,
  cutJoker: Card | null,
  opts: { highlight?: string | null; dim?: boolean; alpha?: number } = {},
): void {
  drawCard(g, card, q.x, q.y, q.w, { angle: q.angle, ...opts });
  if (card && isActiveJoker(card, cutJoker)) {
    const h = q.w * CARD_RATIO;
    g.save();
    g.translate(q.x, q.y);
    if (q.angle) g.rotate(q.angle);
    if (opts.alpha !== undefined) g.globalAlpha = opts.alpha;
    drawGoldStar(g, q.w * 0.3, -h * 0.34, Math.max(4.5, q.w * 0.11));
    g.restore();
  }
}

export interface LCLayout {
  cw: number;
  ch: number;
  small: number;
  smallH: number;
  ps: number;
  plateH: number;
  pillSize: number;
  labelSize: number;
  oppUnitW: number;
  perRow: number;
  oppRowTops: number[];
  oppUnitH: number;
  pileY: number;
  pitch: number;
  labelTop: number;
  hintY: number;
  bannerY: number;
  myPlateY: number;
  handY: number;
  /** Lowest/highest pixel any hand card can reach (centre cards unlifted / edge cards with arc). */
  handTop: number;
  handBottom: number;
  liftMax: number;
  handSpan: number;
}

const HAND_ARC = 0.4;
const MARGIN = 8;
const estPlateW = (name: string, sub: string, ps: number): number => {
  const fs = 12.5 * ps;
  return Math.max(Math.min(name.length * fs * 0.62, 110 * ps), sub.length * fs * 0.9 * 0.58) + 26 * ps + 22 * ps;
};

/** Zoned vertical layout: opponents (top) · piles + labels + hint (middle) · my plate + hand (bottom). */
export function computeLayout(
  w: number,
  h: number,
  o: { opps: number; oppMaxCount: number; roundEnd: boolean; hasCut: boolean; oppPlateW?: number },
): LCLayout {
  const ps = Math.max(0.76, Math.min(1, w / 430));
  const plateH = 40 * ps;
  const oppPlateW = o.oppPlateW ?? estPlateW('Player 5', '12 cards · 100 pts', ps);
  const slots = o.hasCut ? 3 : 2;
  const handSpan = w - 2 * MARGIN - 4;
  const fit = (cw: number) => {
    const ch = cw * CARD_RATIO;
    const small = Math.round(cw * (o.roundEnd ? 0.56 : 0.5));
    const smallH = small * CARD_RATIO;
    const faceNeed = o.roundEnd ? small * (1 + 0.4 * (o.oppMaxCount - 1)) : small * 2.6;
    const unitW = Math.max(oppPlateW, faceNeed) + 10;
    const cap = Math.max(1, Math.floor((w - 2 * MARGIN) / unitW));
    const rows = o.opps === 0 ? 0 : Math.ceil(o.opps / cap);
    const pillH = Math.max(11, Math.round(cw * 0.17)) * 1.6;
    const unitH = smallH + 3 + (o.roundEnd ? pillH + 3 : 0) + plateH + 4;
    const oppH = rows * unitH;
    const labelSize = Math.min(13, Math.max(11, Math.round(cw * 0.17)));
    const midH = o.roundEnd ? 56 : ch + 4 + labelSize * 1.6 + 6 + 18;
    const liftMax = cw * 0.28;
    const handDrop = HAND_ARC * cw * 0.5 + cw * 0.06;
    const botH = plateH + 8 + liftMax + ch + handDrop + MARGIN;
    return { ch, small, smallH, unitW, cap, rows, unitH, oppH, midH, botH, labelSize, liftMax, handDrop, total: MARGIN + oppH + 8 + midH + 8 + botH };
  };
  let cw = Math.floor(Math.min(100, h * 0.2, (w - 2 * MARGIN) / (slots * 1.3 + 0.6), (handSpan) / (1 + 0.3 * 7)));
  while (cw > 30 && fit(cw).total > h) cw--;
  cw = Math.max(30, cw);
  const f = fit(cw);
  const slack = Math.max(0, h - f.total);
  // Hand anchored to the bottom; opponents anchored to the top; slack splits around the middle zone.
  const handBottom = h - MARGIN;
  const handY = handBottom - f.handDrop - f.ch / 2;
  const handTop = handY - f.ch / 2;
  const myPlateY = handTop - f.liftMax - 8 - plateH / 2 + 0; // plate sits above the lift zone
  const oppRowTops = Array.from({ length: f.rows }, (_, i) => MARGIN + i * f.unitH);
  const midTop = MARGIN + f.oppH + 8 + slack * 0.5;
  const pillSize = Math.max(14, Math.min(18, Math.round(cw * 0.24)));
  const pitch = Math.min(cw * 1.9, (w - 2 * MARGIN - cw) / Math.max(1, slots - 1));
  const pileY = midTop + f.ch / 2;
  const labelTop = midTop + f.ch + 4;
  const hintY = labelTop + f.labelSize * 1.6 + 6 + 9;
  return {
    cw,
    ch: f.ch,
    small: f.small,
    smallH: f.smallH,
    ps,
    plateH,
    pillSize,
    labelSize: f.labelSize,
    oppUnitW: f.unitW,
    perRow: f.rows > 0 ? Math.ceil(o.opps / f.rows) : 0,
    oppRowTops,
    oppUnitH: f.unitH,
    pileY,
    pitch,
    labelTop,
    hintY,
    bannerY: midTop + 28,
    myPlateY,
    handY,
    handTop,
    handBottom: handY + f.ch / 2 + f.handDrop,
    liftMax: f.liftMax,
    handSpan,
  };
}

export function createUI(ctx: UICtx<LCAction, LCSettings>): GameUI<LCView> {
  let view: LCView | null = null;
  let viewer: Seat | null = null;
  let canAct = false;
  let selectedIndices: number[] = [];
  let sortedHand: Card[] = [];
  let lastMoves = -1;
  let lastRound = 1;

  const motion = new Motion(280);
  let handHits: Placed[] = [];
  let deckHit: { x: number; y: number; w: number; h: number } | null = null;
  let prevDiscardHits: (Placed & { card: Card })[] = [];

  const getSelectedCards = (): Card[] => selectedIndices.map((i) => sortedHand[i]).filter((c): c is Card => !!c);

  const textW = (g: CanvasRenderingContext2D, text: string, size: number, weight = 700): number => {
    g.save();
    g.font = `${weight} ${size}px ${UI_FONT}`;
    const tw = g.measureText(text).width;
    g.restore();
    return tw;
  };

  const draw = (g: CanvasRenderingContext2D, w: number, h: number, now: number) => {
    const v = view;
    if (!v) return;
    const n = v.names.length;
    const me = viewer ?? ctx.localSeats[0] ?? 0;
    const isRoundEnd = v.phase === 'roundOver' || v.phase === 'over';
    const opps: number[] = [];
    for (let k = 1; k < n; k++) opps.push((me + k) % n);
    let oppMaxCount = 1;
    for (const s of opps) {
      const rh = v.hands[s]!;
      oppMaxCount = Math.max(oppMaxCount, Array.isArray(rh) ? rh.length : (rh as number));
    }

    const L = computeLayout(w, h, { opps: opps.length, oppMaxCount, roundEnd: isRoundEnd, hasCut: v.cutJoker !== null });
    const { cw, ch, small, smallH, ps } = L;
    const centerY = L.pileY;
    const hasCut = v.cutJoker !== null;
    const slots = hasCut ? 3 : 2;
    const slotX = (i: number) => w / 2 + (i - (slots - 1) / 2) * L.pitch;
    const jokerX = hasCut ? slotX(0) : 0;
    const deckX = slotX(hasCut ? 1 : 0);
    const prevX = slotX(slots - 1);
    const deckPos: Placed = { x: deckX, y: centerY, angle: 0, w: cw };
    const labelSize = L.labelSize;
    const myTurn = canAct && v.phase === 'play' && v.turn === me;

    deckHit = null;
    prevDiscardHits = [];

    if (!isRoundEnd) {
      // Cut joker face-up with "Joker" label underneath (own slot, no overlap with the deck).
      if (v.cutJoker) {
        drawCardWithJokerBadge(g, v.cutJoker, { x: jokerX, y: centerY, angle: 0, w: cw }, v.cutJoker);
        pill(g, 'Joker', jokerX, L.labelTop, { size: labelSize, top: true, fg: GOLD, border: 'rgba(232,182,76,.65)' });
      }

      // Closed deck (plus reshuffle indicator if empty with discard history).
      const canPickStep = canAct && v.phase === 'play' && v.subPhase === 'pick' && v.turn === me;
      const deckPickable = canPickStep && (v.deck > 0 || v.discardCount > 0);
      if (deckPickable) {
        g.save();
        roundRect(g, deckX - cw / 2 - 4, centerY - ch / 2 - 4, cw + 8, ch + 8, cw * 0.1);
        g.strokeStyle = GOLD;
        g.lineWidth = 2;
        g.setLineDash([5, 3]);
        g.stroke();
        g.restore();
      }
      if (v.deck > 0) {
        drawPile(g, v.deck, deckX, centerY, cw, { showCount: false });
        pill(g, `Deck ${v.deck}`, deckX, L.labelTop, { size: labelSize, top: true, fg: deckPickable ? GOLD : CREAM, border: deckPickable ? GOLD : undefined });
      } else {
        drawSlot(g, deckX, centerY, cw, v.discardCount > 0 ? 'Reshuffle' : 'Empty');
        if (v.discardCount > 0) pill(g, `Pile ${v.discardCount}`, deckX, L.labelTop, { size: labelSize, top: true, fg: deckPickable ? GOLD : CREAM });
      }
      if (deckPickable) deckHit = { x: deckX - cw / 2 - 6, y: centerY - ch / 2 - 6, w: cw + 12, h: ch + 12 };

      // Previous player's discard (pickable); a multi-card set is squeezed so it never touches the deck or the edge.
      if (v.prevDiscard.length === 0) {
        drawSlot(g, prevX, centerY, cw, 'Discard');
      } else {
        const m = v.prevDiscard.length;
        let places: Placed[] = [{ x: prevX, y: centerY, angle: 0, w: cw }];
        if (m > 1) {
          const maxWp = Math.min(2 * (L.pitch - cw / 2 - 4), 2 * (w - MARGIN - prevX));
          const st = Math.max(6, Math.min(cw * 0.44, (maxWp - cw) / (m - 1)));
          places = row(m, prevX, centerY, cw, st - cw);
        }
        places.forEach((p, i) => {
          const c = v.prevDiscard[i]!;
          const k = `prev:${c}#${i}`;
          motion.from(k, deckPos);
          const q = motion.at(k, p, now);
          drawCardWithJokerBadge(g, c, q, v.cutJoker, { highlight: canPickStep ? GOLD : null });
          prevDiscardHits.push({ ...q, card: c });
        });
        const label = canPickStep ? 'Tap to take' : v.discardCount > 0 ? `Prev (${v.discardCount} old)` : 'Prev discard';
        pill(g, label, prevX, L.labelTop, { size: labelSize, top: true, fg: canPickStep ? GOLD : CREAM, border: canPickStep ? GOLD : undefined });
      }

      // One status/hint line on its own row below the pile labels.
      let hint = '';
      let hintColor = '#e5e7eb';
      if (myTurn && v.subPhase === 'discard') {
        hint = selectedIndices.length === 0 ? 'Tap a card (or matching rank set) to discard' : 'Discard the selection, or tap more of the same rank';
        hintColor = GOLD;
      } else if (myTurn && v.subPhase === 'pick') {
        hint = 'Tap Deck or Previous Discard to pick a card';
        hintColor = GOLD;
      } else if (v.phase === 'play' && v.subPhase === 'pick' && v.currentDiscard.length > 0) {
        hint = `${v.names[v.turn]} discarded ${v.currentDiscard.map(cardLabel).join(', ')}`;
      } else if (v.phase === 'play') {
        hint = `${v.names[v.turn] ?? '?'}'s turn`;
        hintColor = '#b9c4b5';
      }
      if (hint) feltText(g, hint, w / 2, L.hintY, { size: Math.max(12, Math.min(15, Math.round(cw * 0.19))), color: hintColor, maxWidth: w - 2 * MARGIN });
    } else if (v.roundResult) {
      // Round-over center banner.
      const rr = v.roundResult;
      const callerName = v.names[rr.caller] ?? '?';
      const headline = rr.wrongShow ? `Wrong Show by ${callerName}! (+${v.settings.penalty})` : `${callerName} wins Round ${v.round}!`;
      feltText(g, headline, w / 2, L.bannerY - 10, {
        size: Math.max(14, Math.min(20, Math.round(cw * 0.26))),
        color: rr.wrongShow ? '#fca5a5' : GOLD,
        maxWidth: w - 2 * MARGIN,
      });
      feltText(g, v.phase === 'roundOver' ? 'All hands revealed · Tap Next round (or auto in 6s)' : 'Final hands revealed', w / 2, L.bannerY + 14, {
        size: Math.max(11, Math.min(14, Math.round(cw * 0.18))),
        color: CREAM,
        weight: 500,
        maxWidth: w - 2 * MARGIN,
      });
    }

    // Opponents: rows of [mini fan, optional tag, name plate], evenly spread across the top zone.
    opps.forEach((s, idx) => {
      const rowIdx = Math.floor(idx / L.perRow);
      const inRow = Math.min(L.perRow, opps.length - rowIdx * L.perRow);
      const col = idx - rowIdx * L.perRow;
      const slotW = (w - 2 * MARGIN) / inRow;
      const ox = MARGIN + slotW * (col + 0.5);
      const top = L.oppRowTops[rowIdx]!;
      const rawHand = v.hands[s]!;
      const cards = Array.isArray(rawHand) ? sortHand(rawHand, { aceHigh: false, bySuit: false }) : null;
      const count = cards ? cards.length : (rawHand as number);
      const isOut = v.eliminated[s]!;
      const span = Math.min(slotW - 6, isRoundEnd ? small * (1 + 0.55 * Math.max(0, count - 1)) : L.oppUnitW);
      const places = fan(count, ox, top + smallH / 2, small, Math.max(small, span));
      const keys = cards ? keysFor(cards, `o${s}:`) : places.map((_, i) => `o${s}:${i}`);
      places.forEach((p, i) => {
        motion.from(keys[i]!, deckPos);
        const q = motion.at(keys[i]!, p, now);
        drawCardWithJokerBadge(g, cards ? cards[i]! : null, q, v.cutJoker, { alpha: isOut ? 0.45 : 1 });
      });
      let y = top + smallH + 3;
      if (isRoundEnd && v.roundResult && !isOut) {
        const tot = v.roundResult.handTotals[s]!;
        const pts = v.roundResult.roundPoints[s]!;
        const isCaller = v.roundResult.caller === s;
        const wrong = isCaller && v.roundResult.wrongShow;
        const sz = Math.max(11, Math.round(cw * 0.17));
        pill(g, wrong ? `Count ${tot} · +${pts} (Wrong)` : `Count ${tot} · +${pts}`, ox, y, {
          size: sz,
          top: true,
          fg: wrong ? '#fca5a5' : isCaller ? GOLD : CREAM,
          border: wrong ? RED_ACCENT : isCaller ? GOLD : undefined,
        });
        y += sz * 1.6 + 3;
      }
      drawSeatPlate(
        g,
        {
          name: v.names[s] ?? `P${s + 1}`,
          color: seatColor(s),
          sub: isOut ? `Out · ${v.scores[s]} pts` : `${count} cards · ${v.scores[s]} pts`,
          active: v.phase === 'play' && v.turn === s,
          out: isOut,
          badge: v.dealer === s ? 'D' : undefined,
          bot: ctx.players[s]?.kind === 'bot',
        },
        ox,
        y + L.plateH / 2,
        ps,
      );
    });

    // My hand fanned at the bottom (fully inside the canvas, even with the arc and a lifted card).
    const mine = v.hands[me];
    sortedHand = Array.isArray(mine) ? sortHand(mine, { aceHigh: false, bySuit: false }) : [];
    const places = fan(sortedHand.length, w / 2, L.handY, cw, L.handSpan - cw * 0.1, { arc: HAND_ARC });
    const myKeys = keysFor(sortedHand, 'me:');
    const canSelectCards = myTurn && v.subPhase === 'discard';
    const selectedSet = new Set(selectedIndices);

    handHits = [];
    places.forEach((p, i) => {
      const c = sortedHand[i]!;
      const lift = canSelectCards && selectedSet.has(i) ? L.liftMax : 0;
      motion.from(myKeys[i]!, deckPos, lastMoves < 0 ? i * 50 : 0);
      const q = motion.at(myKeys[i]!, { ...p, y: p.y - lift }, now);
      drawCardWithJokerBadge(g, c, q, v.cutJoker, { highlight: lift > 0 ? GOLD : null, alpha: v.eliminated[me] ? 0.5 : 1 });
      handHits.push(q);
    });

    // My plate row (above the hand): [Your count pill] [name plate].
    const plate = {
      name: v.names[me] ?? 'You',
      color: seatColor(me),
      sub: v.eliminated[me] ? `Out · ${v.scores[me]} pts` : `Score ${v.scores[me]}`,
      active: v.phase === 'play' && v.turn === me,
      out: v.eliminated[me],
      badge: v.dealer === me ? 'D' : undefined,
      bot: ctx.players[me]?.kind === 'bot',
    };
    const pfs = 12.5 * ps;
    const plateW = Math.max(Math.min(textW(g, plate.name, pfs), 110 * ps), textW(g, plate.sub, pfs * 0.9, 500)) + 26 * ps + 22 * ps;
    let variants: string[] = [];
    let pillFg = GOLD;
    let pillBorder: string = myTurn ? GOLD : 'rgba(232,182,76,.55)';
    if (v.eliminated[me]) {
      variants = ['Eliminated'];
      pillFg = '#fca5a5';
      pillBorder = RED_ACCENT;
    } else if (isRoundEnd && v.roundResult) {
      const tot = v.roundResult.handTotals[me]!;
      const pts = v.roundResult.roundPoints[me]!;
      const wrong = v.roundResult.caller === me && v.roundResult.wrongShow;
      variants = wrong ? [`Your count: ${tot} · +${pts} (Wrong show)`, `Count ${tot} · +${pts} (Wrong)`, `${tot} · +${pts}`] : [`Your count: ${tot} · +${pts} pts`, `Count ${tot} · +${pts}`, `${tot} · +${pts}`];
      pillFg = wrong ? '#fca5a5' : GOLD;
      pillBorder = wrong ? RED_ACCENT : GOLD;
    } else if (v.myTotal !== null) {
      variants = [`Your count: ${v.myTotal}`, `Count ${v.myTotal}`, `${v.myTotal}`];
    }
    const pillSize = L.pillSize;
    const gap = 8;
    const pillWidth = (t: string) => textW(g, t, pillSize) + pillSize * 1.1;
    const text = variants.find((t) => pillWidth(t) + gap + plateW <= w - 2 * MARGIN) ?? variants[variants.length - 1];
    const pw = text ? pillWidth(text) : 0;
    const total = pw + (text ? gap : 0) + plateW;
    const left = w / 2 - total / 2;
    if (text) pill(g, text, left + pw / 2, L.myPlateY, { size: pillSize, fg: pillFg, border: pillBorder });
    drawSeatPlate(g, plate, left + (text ? pw + gap : 0) + plateW / 2, L.myPlateY, ps);

    motion.endFrame();
    if (motion.busy(now)) table.pc.animate(motion.remaining(now));
  };

  const table = new CardTable(ctx.mount, draw);

  const updateBar = () => {
    const v = view;
    if (!v || !canAct || v.phase === 'over') return table.bar.set([]);
    if (v.phase === 'roundOver') {
      return table.bar.set([
        {
          label: 'Next round',
          primary: true,
          onClick: () => ctx.act({ t: 'next' }),
        },
      ]);
    }

    const me = viewer ?? ctx.localSeats[0] ?? 0;
    if (v.turn !== me) return table.bar.set([]);

    if (v.subPhase === 'discard') {
      const sel = getSelectedCards();
      const showLegal = canShow(v, me);
      const myTot = v.myTotal ?? 0;
      const firstRankLabel = sel[0] ? (isJoker(sel[0]) ? 'Joker' : cardLabel(sel[0]).slice(0, -1)) : '';
      const discardLabel =
        sel.length === 0
          ? 'Discard'
          : sel.length === 1
            ? `Discard ${cardLabel(sel[0]!)}`
            : `Discard ${sel.length}× ${firstRankLabel}`;
      const showLabel =
        (v.turnsPlayed[me] ?? 0) < 1
          ? 'Show (turn 2+)'
          : showLegal
            ? `Show (${myTot})`
            : `Show (≤${v.settings.showLimit})`;

      table.bar.set([
        {
          label: discardLabel,
          disabled: sel.length === 0,
          onClick: () => {
            if (sel.length === 0) return;
            ctx.act({ t: 'discard', cards: sel });
            selectedIndices = [];
          },
        },
        {
          label: showLabel,
          primary: showLegal,
          disabled: !showLegal,
          onClick: () => {
            if (showLegal) ctx.act({ t: 'show' });
          },
        },
      ]);
      return;
    }

    // Pick step: Pick from deck + Take <card> button(s) for previous discard.
    const buttons: BarButton[] = [
      {
        label: v.deck > 0 ? 'Pick from deck' : 'Reshuffle & pick',
        primary: true,
        disabled: v.deck === 0 && v.discardCount === 0,
        onClick: () => ctx.act({ t: 'pickDeck' }),
      },
    ];

    const seenPrev = new Set<Card>();
    for (const c of v.prevDiscard) {
      if (seenPrev.has(c)) continue;
      seenPrev.add(c);
      buttons.push({
        label: `Take ${cardLabel(c)}`,
        onClick: () => ctx.act({ t: 'pickDiscard', card: c }),
      });
    }
    table.bar.set(buttons);
  };

  const onDown = (e: PointerEvent) => {
    if (!canAct || !view) return;
    const v = view;
    const me = viewer ?? ctx.localSeats[0] ?? 0;
    if (v.phase !== 'play' || v.turn !== me) return;

    const p: Pt = table.pc.point(e);

    if (v.subPhase === 'pick') {
      const hitPrev = hitCard(prevDiscardHits, p, 4);
      if (hitPrev >= 0) {
        const card = prevDiscardHits[hitPrev]!.card;
        ctx.act({ t: 'pickDiscard', card });
        return;
      }
      if (deckHit && inRect(p, deckHit.x, deckHit.y, deckHit.w, deckHit.h)) {
        ctx.act({ t: 'pickDeck' });
        return;
      }
      return;
    }

    // Discard step: tap cards in hand to select one or several of the same rank.
    const idx = hitCard(handHits, p, 2);
    if (idx >= 0) {
      const clicked = sortedHand[idx]!;
      const rank = clicked[0] === 'X' ? 'X' : clicked[0]!;
      const already = selectedIndices.indexOf(idx);
      if (already >= 0) {
        selectedIndices = selectedIndices.filter((x) => x !== idx);
      } else if (selectedIndices.length === 0) {
        selectedIndices = [idx];
      } else {
        const first = sortedHand[selectedIndices[0]!]!;
        const firstRank = first[0] === 'X' ? 'X' : first[0]!;
        if (firstRank === rank) {
          selectedIndices = [...selectedIndices, idx];
        } else {
          selectedIndices = [idx];
        }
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
      } else if (v.moves !== lastMoves) {
        if ((v.phase === 'roundOver' || v.phase === 'over') && v.roundResult) {
          ctx.sound(v.roundResult.wrongShow ? 'lose' : 'claim');
        } else if (v.round !== lastRound) {
          ctx.sound('deal');
        } else if (v.subPhase === 'pick') {
          ctx.sound('flip');
        } else if (v.last?.type === 'turn') {
          ctx.sound(v.last.pickedFrom === 'discard' ? 'claim' : 'deal');
        }
      }

      if (v.moves !== lastMoves || !act || v.phase !== 'play' || v.subPhase !== 'discard') {
        selectedIndices = [];
      }
      view = v;
      viewer = who;
      canAct = act;
      lastMoves = v.moves;
      lastRound = v.round;
      updateBar();
      table.pc.redraw();
    },
    destroy() {
      table.pc.canvas.removeEventListener('pointerdown', onDown);
      table.destroy();
    },
  };
}
