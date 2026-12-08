/**
 * Least Count UI: CardTable felt canvas + ActionBar.
 * Supports 2–6 players from 360px portrait phones to wide desktops.
 */
import { keysFor, Motion } from '../../cards/anim';
import { seatColor } from '../../cards/colors';
import { CardTable, type BarButton } from '../../cards/controls';
import { cardLabel, isJoker, sortHand, type Card } from '../../cards/deck';
import { cardWidth, fan, hitCard, inRect, row, seatSpots, type Placed, type Pt } from '../../cards/layout';
import { CARD_RATIO, CREAM, drawCard, drawPile, drawSeatPlate, drawSlot, feltText, GOLD, pill, roundRect } from '../../cards/render';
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

  const draw = (g: CanvasRenderingContext2D, w: number, h: number, now: number) => {
    const v = view;
    if (!v) return;
    const n = v.names.length;
    const me = viewer ?? ctx.localSeats[0] ?? 0;
    const isRoundEnd = v.phase === 'roundOver' || v.phase === 'over';

    // Responsive sizing from canvas dimensions (works cleanly from 360px wide portrait phones to desktop).
    const cw = Math.min(cardWidth(w, h), Math.max(40, Math.floor(h * 0.165)));
    const ch = cw * CARD_RATIO;
    const small = Math.round(cw * (isRoundEnd ? 0.56 : 0.5));
    const smallH = small * CARD_RATIO;

    const handY = h - ch / 2 - cw * 0.3 - 8;
    const handTop = handY - ch / 2;
    const countLabelY = handTop - cw * 0.28 - Math.max(30, cw * 0.42);

    // Opponents arranged around top/sides, kept clear of the top edge and center piles.
    const spots = seatSpots(n, me, w, h, n >= 5 ? { rx: 0.37, ry: 0.22, cy: 0.3 } : { rx: 0.37, ry: 0.29, cy: 0.35 });
    const minOppY = smallH * 0.5 + 32;
    for (let s = 0; s < n; s++) {
      if (s === me) continue;
      if (spots[s]!.y < minOppY) spots[s]!.y = minOppY;
    }

    const desiredCenterY = n >= 5 ? h * 0.54 : h * 0.46;
    const maxCenterY = countLabelY - ch * 0.5 - 38;
    const centerY = Math.max(minOppY + smallH * 0.5 + ch * 0.45, Math.min(desiredCenterY, maxCenterY));

    // Center piles: Cut Joker (if enabled), Closed Deck, Previous Discard.
    const slotGap = Math.max(8, Math.min(18, cw * 0.24));
    const hasCut = v.cutJoker !== null;
    const jokerX = hasCut ? w / 2 - (cw + slotGap) : 0;
    const deckX = hasCut ? w / 2 : w / 2 - (cw + slotGap) * 0.55;
    const prevX = hasCut ? w / 2 + (cw + slotGap) : w / 2 + (cw + slotGap) * 0.55;
    const deckPos: Placed = { x: deckX, y: centerY, angle: 0, w: cw };

    deckHit = null;
    prevDiscardHits = [];

    if (!isRoundEnd) {
      // Cut joker face-up with "Joker" label.
      if (v.cutJoker) {
        const jw = cw * 0.92;
        drawCardWithJokerBadge(g, v.cutJoker, { x: jokerX, y: centerY, angle: -0.05, w: jw }, v.cutJoker);
        pill(g, 'Joker', jokerX, centerY + (jw * CARD_RATIO) / 2 + 4, {
          size: Math.max(11, Math.round(cw * 0.17)),
          top: true,
          fg: GOLD,
          border: 'rgba(232,182,76,.65)',
        });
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
        pill(g, `Deck ${v.deck}`, deckX, centerY + ch / 2 + 4, {
          size: Math.max(11, Math.round(cw * 0.17)),
          top: true,
          fg: deckPickable ? GOLD : CREAM,
          border: deckPickable ? GOLD : undefined,
        });
      } else {
        drawSlot(g, deckX, centerY, cw, v.discardCount > 0 ? 'Reshuffle' : 'Empty');
        if (v.discardCount > 0) {
          pill(g, `Pile ${v.discardCount}`, deckX, centerY + ch / 2 + 4, {
            size: Math.max(11, Math.round(cw * 0.17)),
            top: true,
            fg: deckPickable ? GOLD : CREAM,
          });
        }
      }
      if (deckPickable) {
        deckHit = { x: deckX - cw / 2 - 6, y: centerY - ch / 2 - 6, w: cw + 12, h: ch + 30 };
      }

      // Previous player's discard (pickable).
      if (v.prevDiscard.length === 0) {
        drawSlot(g, prevX, centerY, cw, 'Discard');
      } else {
        const places =
          v.prevDiscard.length === 1
            ? [{ x: prevX, y: centerY, angle: 0, w: cw }]
            : row(v.prevDiscard.length, prevX, centerY, cw, -cw * 0.56);
        places.forEach((p, i) => {
          const c = v.prevDiscard[i]!;
          const k = `prev:${c}#${i}`;
          motion.from(k, deckPos);
          const q = motion.at(k, p, now);
          drawCardWithJokerBadge(g, c, q, v.cutJoker, { highlight: canPickStep ? GOLD : null });
          prevDiscardHits.push({ ...q, card: c });
        });
        const label = canPickStep ? 'Tap to take' : v.discardCount > 0 ? `Prev (${v.discardCount} old)` : 'Prev discard';
        pill(g, label, prevX, centerY + ch / 2 + 4, {
          size: Math.max(11, Math.round(cw * 0.17)),
          top: true,
          fg: canPickStep ? GOLD : CREAM,
          border: canPickStep ? GOLD : undefined,
        });
      }

      // Current player's just-discarded card(s) shown subtly above/below center during 'pick' step.
      if (v.subPhase === 'pick' && v.currentDiscard.length > 0) {
        const curY = centerY - ch * 0.5 - 22;
        const label = `${v.names[v.turn]} discarded ${v.currentDiscard.map(cardLabel).join(', ')}`;
        feltText(g, label, w / 2, curY, { size: Math.max(11, Math.round(cw * 0.18)), color: '#e5e7eb', maxWidth: w - 24 });
      } else if (v.discardCount > 0 && v.prevDiscard.length > 0) {
        feltText(g, `Buried discards: ${v.discardCount}`, w / 2, centerY - ch * 0.5 - 16, {
          size: Math.max(11, Math.round(cw * 0.16)),
          color: '#b9c4b5',
          weight: 500,
        });
      }
    } else if (v.roundResult) {
      // Round-over center banner.
      const rr = v.roundResult;
      const callerName = v.names[rr.caller] ?? '?';
      const headline = rr.wrongShow
        ? `Wrong Show by ${callerName}! (+${v.settings.penalty})`
        : `${callerName} wins Round ${v.round}!`;
      feltText(g, headline, w / 2, centerY - 10, {
        size: Math.max(14, Math.round(cw * 0.26)),
        color: rr.wrongShow ? '#fca5a5' : GOLD,
        maxWidth: w - 24,
      });
      const subLine =
        v.phase === 'roundOver'
          ? 'All hands revealed · Tap Next round (or auto in 6s)'
          : 'Final hands revealed';
      feltText(g, subLine, w / 2, centerY + 14, {
        size: Math.max(11, Math.round(cw * 0.18)),
        color: CREAM,
        weight: 500,
        maxWidth: w - 24,
      });
    }

    // Opponents: mini fans + name plates (flipped face-up with totals at round end).
    const plateScale = Math.max(0.76, Math.min(1, w / 430));
    for (let s = 0; s < n; s++) {
      if (s === me) continue;
      const sp = spots[s]!;
      const rawHand = v.hands[s]!;
      const cards = Array.isArray(rawHand) ? sortHand(rawHand, { aceHigh: false, bySuit: false }) : null;
      const count = cards ? cards.length : (rawHand as number);
      const isOut = v.eliminated[s]!;
      const maxOppSpan = Math.min(w * (n >= 5 ? 0.28 : 0.34), isRoundEnd ? 190 : 150);
      const places = fan(count, sp.x, sp.y - small * 0.42, small, maxOppSpan);
      const keys = cards ? keysFor(cards, `o${s}:`) : places.map((_, i) => `o${s}:${i}`);

      places.forEach((p, i) => {
        motion.from(keys[i]!, deckPos);
        const q = motion.at(keys[i]!, p, now);
        drawCardWithJokerBadge(g, cards ? cards[i]! : null, q, v.cutJoker, { alpha: isOut ? 0.45 : 1 });
      });

      const plateY = sp.y + small * 0.48;
      if (isRoundEnd && v.roundResult && !isOut) {
        const tot = v.roundResult.handTotals[s]!;
        const pts = v.roundResult.roundPoints[s]!;
        const isCaller = v.roundResult.caller === s;
        const tag =
          isCaller && v.roundResult.wrongShow
            ? `Count ${tot} · +${pts} (Wrong)`
            : `Count ${tot} · +${pts}`;
        pill(g, tag, sp.x, plateY - 12, {
          size: Math.max(11, Math.round(cw * 0.17)),
          fg: isCaller && v.roundResult.wrongShow ? '#fca5a5' : isCaller ? GOLD : CREAM,
          border: isCaller && v.roundResult.wrongShow ? RED_ACCENT : isCaller ? GOLD : undefined,
        });
      }

      const sub = isOut ? `Out · ${v.scores[s]} pts` : `${count} cards · ${v.scores[s]} pts`;
      drawSeatPlate(
        g,
        {
          name: v.names[s] ?? `P${s + 1}`,
          color: seatColor(s),
          sub,
          active: v.phase === 'play' && v.turn === s,
          out: isOut,
          badge: v.dealer === s ? 'D' : undefined,
          bot: ctx.players[s]?.kind === 'bot',
        },
        sp.x,
        isRoundEnd && v.roundResult && !isOut ? plateY + 18 : plateY,
        plateScale,
      );
    }

    // My hand fanned at the bottom.
    const mine = v.hands[me];
    sortedHand = Array.isArray(mine) ? sortHand(mine, { aceHigh: false, bySuit: false }) : [];
    const places = fan(sortedHand.length, w / 2, handY, cw, w - 20, { arc: 0.55 });
    const myKeys = keysFor(sortedHand, 'me:');
    const myTurn = canAct && v.phase === 'play' && v.turn === me;
    const canSelectCards = myTurn && v.subPhase === 'discard';
    const selectedSet = new Set(selectedIndices);

    handHits = [];
    places.forEach((p, i) => {
      const c = sortedHand[i]!;
      const lift = canSelectCards && selectedSet.has(i) ? cw * 0.28 : 0;
      motion.from(myKeys[i]!, deckPos, lastMoves < 0 ? i * 50 : 0);
      const q = motion.at(myKeys[i]!, { ...p, y: p.y - lift }, now);
      drawCardWithJokerBadge(g, c, q, v.cutJoker, {
        highlight: lift > 0 ? GOLD : null,
        alpha: v.eliminated[me] ? 0.5 : 1,
      });
      handHits.push(q);
    });

    // Big "Your count: X" label above my hand (plus round points at round end).
    if (v.eliminated[me]) {
      pill(g, `Eliminated · ${v.scores[me]} pts`, w / 2, countLabelY, {
        size: Math.max(13, Math.round(cw * 0.22)),
        fg: '#fca5a5',
        border: RED_ACCENT,
      });
    } else if (isRoundEnd && v.roundResult) {
      const tot = v.roundResult.handTotals[me]!;
      const pts = v.roundResult.roundPoints[me]!;
      const isCaller = v.roundResult.caller === me;
      const text =
        isCaller && v.roundResult.wrongShow
          ? `Your count: ${tot} · +${pts} (Wrong show)`
          : `Your count: ${tot} · +${pts} pts`;
      pill(g, text, w / 2, countLabelY, {
        size: Math.max(14, Math.round(cw * 0.24)),
        fg: isCaller && v.roundResult.wrongShow ? '#fca5a5' : GOLD,
        border: isCaller && v.roundResult.wrongShow ? RED_ACCENT : GOLD,
      });
    } else if (v.myTotal !== null) {
      const dealerTag = v.dealer === me ? ' · D' : '';
      const scoreTag = ` · Score ${v.scores[me]}${dealerTag}`;
      pill(g, `Your count: ${v.myTotal}`, w / 2, countLabelY, {
        size: Math.max(15, Math.round(cw * 0.26)),
        fg: GOLD,
        border: myTurn ? GOLD : 'rgba(232,182,76,.55)',
      });
      feltText(g, `${v.names[me] ?? 'You'}${scoreTag}`, w / 2, countLabelY + Math.max(19, cw * 0.3), {
        size: Math.max(11, Math.round(cw * 0.17)),
        color: CREAM,
        weight: 500,
      });
    }

    // Subtle turn hint when it's your turn.
    if (myTurn && v.subPhase === 'discard' && selectedIndices.length === 0) {
      feltText(g, 'Tap a card (or matching rank set) to discard', w / 2, countLabelY - Math.max(20, cw * 0.32), {
        size: Math.max(12, Math.round(cw * 0.19)),
        color: GOLD,
      });
    } else if (myTurn && v.subPhase === 'pick') {
      feltText(g, 'Tap Deck or Previous Discard to pick a card', w / 2, countLabelY - Math.max(20, cw * 0.32), {
        size: Math.max(12, Math.round(cw * 0.19)),
        color: GOLD,
      });
    }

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
