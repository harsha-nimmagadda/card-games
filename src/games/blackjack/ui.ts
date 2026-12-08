/**
 * Blackjack UI: dealer at top centre, shoe at top right, semicircle of player spots at bottom
 * (viewer centred and larger), betting circle + chips, multi-hand splits with active glow, result pills.
 */
import { keysFor, Motion } from '../../cards/anim';
import { seatColor } from '../../cards/colors';
import { CardTable, type BarButton } from '../../cards/controls';
import type { Card } from '../../cards/deck';
import { cardWidth, row, type Placed } from '../../cards/layout';
import {
  CARD_RATIO,
  CREAM,
  GOLD,
  drawCard,
  drawChips,
  drawPile,
  drawSeatPlate,
  feltText,
  formatChips,
  pill,
  roundRect,
} from '../../cards/render';
import type { GameUI, Seat, UICtx } from '../types';
import {
  formatHandTotal,
  isNaturalBlackjack,
  type BJAction,
  type BJHandView,
  type BJPhase,
  type BJSettings,
  type BJView,
  type HandResult,
} from './engine';

const CHIP_VALUES = [10, 25, 100, 500] as const;

interface Spot {
  x: number;
  y: number;
  isMe: boolean;
}

/** Semicircle layout around the bottom half of the table with `me` centred and larger. */
function computeSpots(n: number, me: Seat, w: number, h: number): Spot[] {
  // Coordinates as (dx in [-1..1] of usable half-width, yFrac of canvas height).
  // Ordered clockwise from viewer (0 = me at bottom centre): lower-left -> upper-left -> upper-right -> lower-right.
  const WING_PRESETS: Record<number, [number, number][]> = {
    1: [],
    2: [[-0.68, 0.49]],
    3: [
      [-0.72, 0.49],
      [0.72, 0.49],
    ],
    4: [
      [-0.68, 0.60],
      [-0.74, 0.37],
      [0.72, 0.49],
    ],
    5: [
      [-0.68, 0.61],
      [-0.78, 0.39],
      [0.78, 0.39],
      [0.68, 0.61],
    ],
    6: [
      [-0.64, 0.64],
      [-0.82, 0.48],
      [-0.66, 0.32],
      [0.78, 0.40],
      [0.68, 0.61],
    ],
  };
  const wings = WING_PRESETS[n] ?? WING_PRESETS[6]!;
  const halfW = Math.min(w * 0.43, 420);
  const out: Spot[] = new Array(n);
  for (let s = 0; s < n; s++) {
    const k = (s - me + n) % n;
    if (k === 0) {
      out[s] = { x: w / 2, y: h - 22, isMe: true };
    } else {
      const [dx, yf] = wings[k - 1]!;
      out[s] = { x: w / 2 + dx * halfW, y: h * yf, isMe: false };
    }
  }
  return out;
}

function resultBadge(h: BJHandView): { text: string; fg: string; border: string } {
  const r: HandResult = h.result!;
  const sign = h.net > 0 ? `+${h.net}` : String(h.net);
  switch (r) {
    case 'blackjack':
      return { text: `Blackjack! +${h.net}`, fg: '#fde047', border: GOLD };
    case 'win':
      return { text: `Win +${h.net}`, fg: '#6ee7b7', border: '#34d399' };
    case 'push':
      return { text: 'Push', fg: CREAM, border: 'rgba(243,234,211,.55)' };
    case 'bust':
      return { text: 'Bust', fg: '#fda4af', border: '#fb7185' };
    case 'lose':
      return { text: `Lose ${sign}`, fg: '#fda4af', border: '#fb7185' };
    case 'surrender':
      return { text: `Surrender ${sign}`, fg: '#fcd34d', border: '#f59e0b' };
  }
}

export function createUI(ctx: UICtx<BJAction, BJSettings>): GameUI<BJView> {
  let view: BJView | null = null;
  let viewer: Seat | null = null;
  let canAct = false;
  let pendingBet = 0;
  let lastRound = -1;
  let lastPhase: BJPhase | null = null;
  let lastMoves = -1;
  let lastShoeSeq = -1;
  let lastRevealed = false;
  let lastViewer: Seat | null = null;
  const motion = new Motion(280);

  const drawBetCircle = (g: CanvasRenderingContext2D, x: number, y: number, r: number, amount: number, showPrompt: boolean, chipR: number) => {
    g.save();
    g.beginPath();
    g.arc(x, y, r, 0, Math.PI * 2);
    g.fillStyle = 'rgba(4,24,15,.42)';
    g.fill();
    g.lineWidth = 1.5;
    g.setLineDash([4, 3]);
    g.strokeStyle = amount > 0 ? GOLD : 'rgba(232,182,76,.45)';
    g.stroke();
    g.restore();
    if (amount > 0) {
      drawChips(g, amount, x, y - chipR * 0.2, chipR);
    } else if (showPrompt) {
      feltText(g, 'Bet', x, y, { size: 11, color: 'rgba(243,234,211,.65)' });
    }
  };

  const draw = (g: CanvasRenderingContext2D, w: number, h: number, now: number) => {
    const v = view;
    if (!v) return;
    const n = v.seats.length;
    const me = viewer ?? ctx.localSeats[0] ?? 0;
    const cw = cardWidth(w, h);
    const smallPhone = w < 460;
    const dealerCw = Math.round(cw * (smallPhone ? 0.84 : 0.94));
    const meCw = Math.round(cw * (smallPhone ? 0.94 : 1.04));
    const otherCw = Math.round(cw * (n >= 5 ? 0.54 : 0.62));
    const shoeCw = Math.max(30, Math.round(cw * 0.64));
    const plateScale = Math.max(0.88, Math.min(1, w / 440));

    // Top-right shoe
    const shoePos: Placed = {
      x: w - shoeCw * 0.68 - 10,
      y: shoeCw * CARD_RATIO * 0.5 + 12,
      angle: 0,
      w: shoeCw,
    };
    drawPile(g, v.shoe, shoePos.x, shoePos.y, shoeCw, { back: 'red', showCount: true });

    // Top-centre dealer
    const dealerY = dealerCw * CARD_RATIO * 0.5 + 16;
    if (v.dealer.length > 0) {
      const maxDealerSpan = w - shoeCw * 1.9 - 24;
      const gap = Math.min(6, (maxDealerSpan - dealerCw * v.dealer.length) / Math.max(1, v.dealer.length - 1));
      const places = row(v.dealer.length, w / 2, dealerY, dealerCw, Math.max(-dealerCw * 0.55, gap));
      places.forEach((p, i) => {
        const c = v.dealer[i] ?? null;
        const key = `d:${v.round}:${i}`;
        motion.from(key, shoePos, i * 70);
        const q = motion.at(key, p, now);
        drawCard(g, c, q.x, q.y, q.w, { angle: q.angle });
      });
      const dealerLabel =
        v.dealerRevealed && isNaturalBlackjack(v.dealer.filter((c): c is Card => c !== null), false)
          ? 'Dealer Blackjack!'
          : `Dealer ${formatHandTotal(v.dealer)}`;
      pill(g, dealerLabel, w / 2, dealerY + (dealerCw * CARD_RATIO) / 2 + 14, {
        size: Math.max(11, Math.round(dealerCw * 0.22)),
        border: v.dealerRevealed ? GOLD : undefined,
      });
    } else {
      feltText(g, 'Dealer', w / 2, dealerY, { size: 13, color: 'rgba(243,234,211,.65)' });
    }

    // Center table notices (Shuffling / Insurance)
    if (v.shuffling && v.phase === 'bet') {
      pill(g, 'Shuffling shoe…', w / 2, h * 0.31, { size: 12, fg: GOLD, border: GOLD });
    } else if (v.phase === 'insurance') {
      pill(g, 'Dealer shows Ace — Insurance pays 2:1', w / 2, h * 0.30, { size: 12, fg: GOLD, border: GOLD });
    }

    // Player spots
    const spots = computeSpots(n, me, w, h);
    for (let s = 0; s < n; s++) {
      const sp = spots[s]!;
      const seat = v.seats[s]!;
      const isMe = sp.isMe;
      const seatCw = isMe ? meCw : otherCw;
      const seatCh = seatCw * CARD_RATIO;
      const plateH = 38 * plateScale;

      const plateY = isMe ? sp.y : sp.y + seatCh * 0.38 + 14;
      const cardsBaseY = isMe ? plateY - plateH / 2 - seatCh / 2 - 22 : sp.y - seatCh * 0.16;

      if (v.phase === 'bet' || seat.hands.length === 0) {
        const showAmt = isMe && canAct && seat.bet === 0 ? pendingBet : seat.bet;
        const betY = isMe ? cardsBaseY : sp.y - 16;
        if (!seat.out) {
          drawBetCircle(g, sp.x, betY, isMe ? 22 : 14, showAmt, v.phase === 'bet', isMe ? 11 : 8);
        }
      } else {
        const hands = seat.hands;
        const numH = hands.length;
        const maxSpan = isMe ? Math.min(w - 20, Math.max(300, w * 0.62)) : Math.min(w * 0.36, 220);
        const slotW = numH === 1 ? seatCw * 1.4 : maxSpan / numH;
        const handCw = numH >= 3 ? Math.round(seatCw * 0.78) : numH === 2 ? Math.round(seatCw * 0.88) : seatCw;
        const handCh = handCw * CARD_RATIO;

        for (let hi = 0; hi < numH; hi++) {
          const hand = hands[hi]!;
          const hx = sp.x + (hi - (numH - 1) / 2) * slotW;
          const isActive = v.phase === 'play' && s === v.turnSeat && hi === v.turnHand;
          const overlap = Math.max(-handCw * 0.65, Math.min(-handCw * 0.35, (slotW - handCw) / Math.max(1, hand.cards.length - 1) - handCw));
          const places = row(hand.cards.length, hx, cardsBaseY, handCw, overlap);

          if (isActive && places.length > 0) {
            const left = places[0]!.x - handCw / 2 - 5;
            const right = places[places.length - 1]!.x + handCw / 2 + 5;
            g.save();
            roundRect(g, left, cardsBaseY - handCh / 2 - 5, right - left, handCh + 10, handCw * 0.12);
            g.strokeStyle = GOLD;
            g.lineWidth = 2.5;
            g.stroke();
            g.restore();
          }

          const keys = keysFor(hand.cards, `p:${v.round}:${s}:${hi}:`);
          places.forEach((p, ci) => {
            const c = hand.cards[ci]!;
            motion.from(keys[ci]!, shoePos, (s * 2 + ci) * 45);
            const q = motion.at(keys[ci]!, p, now);
            drawCard(g, c, q.x, q.y, q.w, { angle: q.angle, highlight: isActive ? GOLD : null, dim: hand.surrendered });
          });

          // Bet pill above hand
          const betLabel = hand.doubled ? `${formatChips(hand.bet)} 2×` : formatChips(hand.bet);
          if (isMe || numH > 1) {
            pill(g, betLabel, hx, cardsBaseY - handCh / 2 - 12, { size: 11, fg: GOLD });
          } else {
            drawChips(g, hand.bet, hx, cardsBaseY - handCh / 2 - 16, 7, { label: true });
          }

          // Total or Result pill below hand
          if (hand.result) {
            const b = resultBadge(hand);
            pill(g, b.text, hx, cardsBaseY + handCh / 2 + 12, { size: 11, fg: b.fg, border: b.border });
          } else {
            const naturalBJ = isNaturalBlackjack(hand.cards, hand.fromSplit);
            const totText = naturalBJ ? 'Blackjack!' : formatHandTotal(hand.cards);
            pill(g, totText, hx, cardsBaseY + handCh / 2 + 12, {
              size: 11,
              fg: naturalBJ ? '#fde047' : CREAM,
              border: isActive || naturalBJ ? GOLD : undefined,
            });
          }
        }
      }

      if (seat.insuranceBet > 0 && v.phase !== 'bet') {
        const insTxt =
          seat.insuranceNet > 0
            ? `Ins +${seat.insuranceNet}`
            : seat.insuranceNet < 0
              ? `Ins ${seat.insuranceNet}`
              : `Ins ${seat.insuranceBet}`;
        pill(g, insTxt, sp.x, plateY - plateH / 2 - (seat.hands.length ? 3 : 28), { size: 11, fg: '#cbd5e1' });
      }

      drawSeatPlate(
        g,
        {
          name: seat.name,
          color: seatColor(s),
          sub: seat.out ? 'Out' : `${formatChips(seat.chips)} chips`,
          active: !v.seats[s]!.out && v.toAct.includes(s) && v.phase !== 'roundOver' && v.phase !== 'over',
          out: seat.out,
          bot: ctx.players[s]?.kind === 'bot',
        },
        sp.x,
        plateY,
        plateScale,
      );
    }

    motion.endFrame();
    if (motion.busy(now)) table.pc.animate(motion.remaining(now));
  };

  const table = new CardTable(ctx.mount, draw);

  const submitBet = (amount: number) => {
    if (!canAct || !view || view.phase !== 'bet') return;
    ctx.sound('chips');
    ctx.act({ t: 'bet', amount });
    pendingBet = 0;
  };

  const updateBar = () => {
    const v = view;
    if (!v || !canAct || v.phase === 'over') return table.bar.set([]);
    const me = viewer ?? ctx.localSeats[0] ?? 0;
    const seat = v.seats[me];
    if (!seat) return table.bar.set([]);

    if (v.phase === 'bet') {
      if (seat.out || seat.bet > 0) return table.bar.set([]);
      const maxAllowed = Math.min(v.maxBet, seat.chips);
      pendingBet = Math.min(pendingBet, maxAllowed);
      const btns: BarButton[] = CHIP_VALUES.map((val) => ({
        label: `+${val}`,
        disabled: pendingBet + val > maxAllowed,
        onClick: () => {
          pendingBet = Math.min(maxAllowed, pendingBet + val);
          ctx.sound('chip');
          updateBar();
          table.pc.redraw();
        },
      }));
      const canRepeat = seat.lastBet >= v.minBet && seat.lastBet <= maxAllowed;
      if (canRepeat) {
        btns.push({
          label: v.round > 1 ? `Repeat ${seat.lastBet}` : `Min ${seat.lastBet}`,
          disabled: pendingBet === seat.lastBet,
          onClick: () => {
            pendingBet = seat.lastBet;
            ctx.sound('chip');
            updateBar();
            table.pc.redraw();
          },
        });
      }
      btns.push({
        label: 'Clear',
        disabled: pendingBet === 0,
        onClick: () => {
          pendingBet = 0;
          ctx.sound('click');
          updateBar();
          table.pc.redraw();
        },
      });
      btns.push({
        label: pendingBet >= v.minBet ? `Deal (${pendingBet})` : `Min ${v.minBet}`,
        primary: true,
        disabled: pendingBet < v.minBet || pendingBet > maxAllowed,
        hint: 'Enter',
        onClick: () => submitBet(pendingBet),
      });
      return table.bar.set(btns);
    }

    if (v.phase === 'insurance') {
      if (seat.insurance !== null) return table.bar.set([]);
      const cost = Math.floor(seat.bet / 2);
      return table.bar.set([
        {
          label: `Insurance (${cost})`,
          disabled: cost <= 0 || seat.chips < cost,
          onClick: () => {
            ctx.sound('chip');
            ctx.act({ t: 'insurance', take: true });
          },
        },
        {
          label: 'No Insurance',
          primary: true,
          onClick: () => {
            ctx.sound('click');
            ctx.act({ t: 'insurance', take: false });
          },
        },
      ]);
    }

    if (v.phase === 'play') {
      if (v.turnSeat !== me) return table.bar.set([]);
      const can = (a: BJAction['t']) => (v.allowed as string[]).includes(a);
      return table.bar.set([
        { label: 'Hit', primary: true, disabled: !can('hit'), hint: 'H', onClick: () => ctx.act({ t: 'hit' }) },
        {
          label: 'Stand',
          disabled: !can('stand'),
          hint: 'S',
          onClick: () => {
            ctx.sound('knock');
            ctx.act({ t: 'stand' });
          },
        },
        {
          label: 'Double',
          disabled: !can('double'),
          hint: 'D',
          onClick: () => {
            ctx.sound('chip');
            ctx.act({ t: 'double' });
          },
        },
        {
          label: 'Split',
          disabled: !can('split'),
          hint: 'P',
          onClick: () => {
            ctx.sound('chip');
            ctx.act({ t: 'split' });
          },
        },
        {
          label: 'Surrender',
          danger: true,
          disabled: !can('surrender'),
          hint: 'R',
          onClick: () => {
            ctx.sound('knock');
            ctx.act({ t: 'surrender' });
          },
        },
      ]);
    }

    if (v.phase === 'roundOver') {
      const isLast = v.maxRounds !== 'broke' && v.round >= v.maxRounds;
      return table.bar.set([
        {
          label: isLast ? 'See results' : 'Next round',
          primary: true,
          hint: 'Enter',
          onClick: () => {
            ctx.sound('click');
            ctx.act({ t: 'next' });
          },
        },
      ]);
    }

    table.bar.set([]);
  };

  const onKey = (e: KeyboardEvent) => {
    if (!canAct || !view || e.ctrlKey || e.metaKey || e.altKey) return;
    const tag = document.activeElement?.tagName;
    if (tag === 'INPUT' || tag === 'TEXTAREA') return;
    const k = e.key.toLowerCase();
    const me = viewer ?? ctx.localSeats[0] ?? 0;

    if (view.phase === 'bet' && k === 'enter') {
      const seat = view.seats[me];
      if (seat && pendingBet >= view.minBet && pendingBet <= Math.min(view.maxBet, seat.chips)) {
        e.preventDefault();
        submitBet(pendingBet);
      }
      return;
    }
    if (view.phase === 'roundOver' && (k === 'enter' || k === ' ')) {
      e.preventDefault();
      ctx.sound('click');
      ctx.act({ t: 'next' });
      return;
    }
    if (view.phase === 'play' && view.turnSeat === me) {
      const map: Record<string, 'hit' | 'stand' | 'double' | 'split' | 'surrender'> = {
        h: 'hit',
        s: 'stand',
        d: 'double',
        p: 'split',
        r: 'surrender',
      };
      const act = map[k];
      if (act && view.allowed.includes(act)) {
        e.preventDefault();
        if (act === 'stand' || act === 'surrender') ctx.sound('knock');
        else if (act === 'double' || act === 'split') ctx.sound('chip');
        ctx.act({ t: act });
      }
    }
  };
  window.addEventListener('keydown', onKey);

  return {
    update(v, who, act) {
      if (lastShoeSeq < 0 || v.shoeSeq > lastShoeSeq) {
        ctx.sound('shuffle');
      } else if (lastPhase === 'bet' && (v.phase === 'play' || v.phase === 'insurance' || v.phase === 'roundOver')) {
        ctx.sound('deal');
      } else if (v.dealerRevealed && !lastRevealed) {
        ctx.sound('flip');
      } else if (lastMoves >= 0 && v.moves > lastMoves && (v.phase === 'play' || v.phase === 'dealer')) {
        ctx.sound('deal');
      } else if (v.phase === 'roundOver' && lastPhase !== 'roundOver') {
        const sIdx = who ?? ctx.localSeats[0] ?? 0;
        const s = v.seats[sIdx];
        if (s && s.hands.length > 0) {
          const totalNet = s.hands.reduce((acc, h) => acc + h.net, 0) + s.insuranceNet;
          ctx.sound(totalNet > 0 ? 'win' : totalNet < 0 ? 'lose' : 'turn');
        }
      }

      if (v.round !== lastRound || v.phase !== lastPhase || who !== lastViewer) {
        pendingBet = 0;
      }

      view = v;
      viewer = who;
      canAct = act;
      lastRound = v.round;
      lastPhase = v.phase;
      lastMoves = v.moves;
      lastShoeSeq = v.shoeSeq;
      lastRevealed = v.dealerRevealed;
      lastViewer = who;

      updateBar();
      table.pc.redraw();
    },
    destroy() {
      window.removeEventListener('keydown', onKey);
      table.destroy();
    },
  };
}
