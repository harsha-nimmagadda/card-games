/**
 * Crazy Eights UI: custom coloured action deck, colour ring, direction arrows,
 * opponent mini-fans, wild colour picker, Last card! / Catch! buttons, and card motion.
 */
import { keysFor, Motion } from '../../cards/anim';
import { seatColor } from '../../cards/colors';
import { CardTable, type BarButton } from '../../cards/controls';
import { cardWidth, fan, hitCard, inRect, seatSpots, type Placed } from '../../cards/layout';
import {
  CARD_RATIO,
  GOLD,
  drawCustomCard,
  drawSeatPlate,
  drawSlot,
  feltText,
  paintBlank,
  pill,
  roundRect,
} from '../../cards/render';
import type { GameUI, Seat, UICtx } from '../types';
import {
  COLORS,
  COLOR_META,
  cardColor,
  cardName,
  cardValue,
  isWild,
  sortHand,
  type CECard,
  type CardColor,
} from './cards';
import { canPlayOnView, type CEAction, type CESettings, type CEView } from './engine';

const CE_FONT = `'Segoe UI', system-ui, -apple-system, Roboto, sans-serif`;

let ceStyled = false;
function ensureCEStyle(): void {
  if (ceStyled || typeof document === 'undefined') return;
  ceStyled = true;
  const s = document.createElement('style');
  s.textContent = `
.card-bar-row .btn[data-ce-color="R"] { background: #d93a3a; color: #fff; border-color: rgba(255,255,255,.55); font-weight: 800; min-width: 72px; }
.card-bar-row .btn[data-ce-color="Y"] { background: #f2b632; color: #1a1405; border-color: rgba(255,255,255,.65); font-weight: 800; min-width: 72px; }
.card-bar-row .btn[data-ce-color="G"] { background: #3aa856; color: #fff; border-color: rgba(255,255,255,.55); font-weight: 800; min-width: 72px; }
.card-bar-row .btn[data-ce-color="B"] { background: #2f7fd9; color: #fff; border-color: rgba(255,255,255,.55); font-weight: 800; min-width: 72px; }
.card-bar-row .btn[data-ce-color]:hover:not(:disabled) { filter: brightness(1.08); border-color: #fff; }
@media (max-width: 420px) {
  .card-bar-row .btn { min-width: 68px; padding: 6px 10px; }
}
`;
  document.head.append(s);
}

// ---------------------------------------------------------------- custom card art

function drawOutlinedText(
  g: CanvasRenderingContext2D,
  text: string,
  x: number,
  y: number,
  size: number,
  strokeW: number,
  tilt = 0,
): void {
  g.save();
  g.translate(x, y);
  if (tilt) g.rotate(tilt);
  g.font = `900 ${size}px ${CE_FONT}`;
  g.textAlign = 'center';
  g.textBaseline = 'middle';
  g.lineJoin = 'round';
  g.lineWidth = strokeW;
  g.strokeStyle = 'rgba(12,16,22,.88)';
  g.strokeText(text, 0, 0);
  g.fillStyle = '#ffffff';
  g.fillText(text, 0, 0);
  g.restore();
}

function drawSkipSymbol(g: CanvasRenderingContext2D, cx: number, cy: number, r: number, strokeW: number): void {
  g.save();
  g.translate(cx, cy);
  const drawShape = () => {
    g.beginPath();
    g.arc(0, 0, r, 0, Math.PI * 2);
    g.moveTo(-r * 0.68, r * 0.68);
    g.lineTo(r * 0.68, -r * 0.68);
  };
  g.lineCap = 'round';
  drawShape();
  g.lineWidth = strokeW + r * 0.34;
  g.strokeStyle = 'rgba(12,16,22,.88)';
  g.stroke();
  drawShape();
  g.lineWidth = r * 0.32;
  g.strokeStyle = '#ffffff';
  g.stroke();
  g.restore();
}

function drawReverseSymbol(g: CanvasRenderingContext2D, cx: number, cy: number, r: number, strokeW: number): void {
  g.save();
  g.translate(cx, cy);
  const drawPair = (color: string, width: number) => {
    g.strokeStyle = color;
    g.fillStyle = color;
    g.lineWidth = width;
    g.lineCap = 'round';
    g.lineJoin = 'round';
    for (const dir of [1, -1]) {
      g.save();
      if (dir === -1) g.rotate(Math.PI);
      // Curved arrow in upper-right quadrant
      g.beginPath();
      g.arc(0, 0, r * 0.72, -Math.PI * 0.88, -Math.PI * 0.14);
      g.stroke();
      const ax = Math.cos(-Math.PI * 0.14) * r * 0.72;
      const ay = Math.sin(-Math.PI * 0.14) * r * 0.72;
      g.beginPath();
      g.moveTo(ax + r * 0.24, ay + r * 0.08);
      g.lineTo(ax - r * 0.24, ay + r * 0.02);
      g.lineTo(ax + r * 0.02, ay - r * 0.36);
      g.closePath();
      g.fill();
      g.restore();
    }
  };
  drawPair('rgba(12,16,22,.88)', strokeW * 1.45 + r * 0.22);
  drawPair('#ffffff', r * 0.22);
  g.restore();
}

function drawQuarterCircle(g: CanvasRenderingContext2D, cx: number, cy: number, r: number): void {
  const quads: [CardColor, number, number][] = [
    ['R', Math.PI, Math.PI * 1.5],
    ['B', Math.PI * 1.5, Math.PI * 2],
    ['G', 0, Math.PI * 0.5],
    ['Y', Math.PI * 0.5, Math.PI],
  ];
  g.save();
  for (const [col, a0, a1] of quads) {
    g.beginPath();
    g.moveTo(cx, cy);
    g.arc(cx, cy, r, a0, a1);
    g.closePath();
    g.fillStyle = COLOR_META[col].hex;
    g.fill();
  }
  g.beginPath();
  g.arc(cx, cy, r, 0, Math.PI * 2);
  g.lineWidth = Math.max(1.2, r * 0.13);
  g.strokeStyle = '#ffffff';
  g.stroke();
  g.beginPath();
  g.arc(cx, cy, r + g.lineWidth * 0.45, 0, Math.PI * 2);
  g.lineWidth = Math.max(0.8, r * 0.06);
  g.strokeStyle = 'rgba(12,16,22,.85)';
  g.stroke();
  g.restore();
}

function paintCECard(g: CanvasRenderingContext2D, card: CECard, w: number, h: number): void {
  paintBlank(g, w, h, '#fdfcf7');
  const m = w * 0.08;
  const pw = w - 2 * m;
  const ph = h - 2 * m;
  const col = cardColor(card);
  const val = cardValue(card);

  // Inner coloured panel
  roundRect(g, m, m, pw, ph, w * 0.06);
  g.fillStyle = col ? COLOR_META[col].hex : '#1f2533';
  g.fill();
  g.lineWidth = Math.max(1, w * 0.02);
  g.strokeStyle = col ? 'rgba(255,255,255,.3)' : 'rgba(232,182,76,.45)';
  g.stroke();

  // Subtle decorative centre ring (no commercial black oval)
  g.save();
  g.beginPath();
  g.arc(w / 2, h / 2, w * 0.31, 0, Math.PI * 2);
  g.fillStyle = col ? 'rgba(255,255,255,.14)' : 'rgba(255,255,255,.06)';
  g.fill();
  g.restore();

  // Corner indices (top-left & rotated bottom-right)
  const corner = (rot: boolean) => {
    g.save();
    if (rot) {
      g.translate(w, h);
      g.rotate(Math.PI);
    }
    const cx = m + w * 0.13;
    const cy = m + w * 0.14;
    if (val === 'S') {
      drawSkipSymbol(g, cx, cy, w * 0.072, Math.max(1, w * 0.022));
    } else if (val === 'R') {
      drawReverseSymbol(g, cx, cy, w * 0.088, Math.max(1, w * 0.018));
    } else if (val === 'W') {
      drawQuarterCircle(g, cx, cy, w * 0.072);
    } else {
      const txt = val === 'D' ? '+2' : val === 'W4' ? '+4' : val;
      const fs = w * (txt.length > 1 ? 0.155 : 0.19);
      drawOutlinedText(g, txt, cx, cy, fs, Math.max(1.4, w * 0.036));
    }
    g.restore();
  };
  corner(false);
  corner(true);

  // Centre symbol
  if (val === 'S') {
    drawSkipSymbol(g, w / 2, h / 2, w * 0.22, Math.max(2, w * 0.05));
  } else if (val === 'R') {
    drawReverseSymbol(g, w / 2, h / 2, w * 0.25, Math.max(2, w * 0.045));
  } else if (val === 'W') {
    drawQuarterCircle(g, w / 2, h / 2, w * 0.24);
  } else if (val === 'W4') {
    drawQuarterCircle(g, w / 2, h / 2, w * 0.25);
    drawOutlinedText(g, '+4', w / 2, h / 2 + w * 0.01, w * 0.34, Math.max(2.2, w * 0.075));
  } else if (val === 'D') {
    drawOutlinedText(g, '+2', w / 2, h / 2, w * 0.42, Math.max(2.4, w * 0.08));
  } else {
    drawOutlinedText(g, val, w / 2, h / 2, w * 0.52, Math.max(2.4, w * 0.085), -0.05);
    if (val === '6' || val === '9') {
      g.save();
      g.translate(w / 2, h / 2);
      g.rotate(-0.05);
      g.fillStyle = '#ffffff';
      g.strokeStyle = 'rgba(12,16,22,.88)';
      g.lineWidth = Math.max(1.2, w * 0.03);
      const uw = w * 0.22;
      const uy = w * 0.25;
      g.beginPath();
      g.rect(-uw / 2, uy, uw, Math.max(2, w * 0.04));
      g.stroke();
      g.fill();
      g.restore();
    }
  }
}

function paintCEBack(g: CanvasRenderingContext2D, w: number, h: number): void {
  paintBlank(g, w, h, '#fdfcf7');
  const m = w * 0.08;
  roundRect(g, m, m, w - 2 * m, h - 2 * m, w * 0.06);
  g.fillStyle = '#151c28';
  g.fill();

  g.save();
  g.clip();
  // Subtle diagonal gold lattice
  g.strokeStyle = 'rgba(232,182,76,.14)';
  g.lineWidth = Math.max(0.7, w * 0.012);
  const step = w * 0.14;
  g.beginPath();
  for (let d = -h; d < w + h; d += step) {
    g.moveTo(d, 0);
    g.lineTo(d + h, h);
    g.moveTo(d, h);
    g.lineTo(d + h, 0);
  }
  g.stroke();
  g.restore();

  // Inner gold border
  roundRect(g, m + w * 0.04, m + w * 0.04, w - 2 * m - w * 0.08, h - 2 * m - w * 0.08, w * 0.04);
  g.lineWidth = Math.max(1, w * 0.018);
  g.strokeStyle = 'rgba(232,182,76,.65)';
  g.stroke();

  // Centre medallion + gold "C8" monogram
  g.beginPath();
  g.arc(w / 2, h / 2, w * 0.26, 0, Math.PI * 2);
  g.fillStyle = '#1d2738';
  g.fill();
  g.lineWidth = Math.max(1.2, w * 0.025);
  g.strokeStyle = GOLD;
  g.stroke();

  g.fillStyle = GOLD;
  g.font = `900 ${w * 0.27}px Georgia, 'Times New Roman', serif`;
  g.textAlign = 'center';
  g.textBaseline = 'middle';
  g.fillText('C8', w / 2, h / 2 + w * 0.01);
}

function drawColorRing(
  g: CanvasRenderingContext2D,
  cx: number,
  cy: number,
  cw: number,
  color: CardColor | null,
): void {
  const r = cw * 0.82;
  g.save();
  if (color === null) {
    const segs: [CardColor, number, number][] = [
      ['R', Math.PI, Math.PI * 1.5],
      ['B', Math.PI * 1.5, Math.PI * 2],
      ['G', 0, Math.PI * 0.5],
      ['Y', Math.PI * 0.5, Math.PI],
    ];
    for (const [c, a0, a1] of segs) {
      g.beginPath();
      g.arc(cx, cy, r, a0, a1);
      g.lineWidth = Math.max(5, cw * 0.095);
      g.strokeStyle = COLOR_META[c].hex;
      g.stroke();
    }
  } else {
    g.beginPath();
    g.arc(cx, cy, r, 0, Math.PI * 2);
    g.lineWidth = Math.max(8, cw * 0.14);
    g.strokeStyle = 'rgba(0,0,0,.35)';
    g.stroke();
    g.beginPath();
    g.arc(cx, cy, r, 0, Math.PI * 2);
    g.lineWidth = Math.max(5, cw * 0.095);
    g.strokeStyle = COLOR_META[color].hex;
    g.stroke();
  }
  g.restore();
}

function drawDirectionArcs(
  g: CanvasRenderingContext2D,
  cx: number,
  cy: number,
  rx: number,
  ry: number,
  dir: 1 | -1,
): void {
  g.save();
  g.strokeStyle = 'rgba(232,182,76,.34)';
  g.fillStyle = 'rgba(232,182,76,.46)';
  g.lineWidth = 2;
  g.lineCap = 'round';
  const arcs: [number, number][] = [
    [-Math.PI * 0.72, -Math.PI * 0.28],
    [Math.PI * 0.28, Math.PI * 0.72],
  ];
  for (const [a0, a1] of arcs) {
    g.beginPath();
    g.ellipse(cx, cy, rx, ry, 0, a0, a1);
    g.stroke();
    const tipA = dir === 1 ? a1 : a0;
    const tx = cx + Math.cos(tipA) * rx;
    const ty = cy + Math.sin(tipA) * ry;
    // Tangent along ellipse
    const vx = -Math.sin(tipA) * rx * dir;
    const vy = Math.cos(tipA) * ry * dir;
    const ang = Math.atan2(vy, vx);
    const sz = 7;
    g.beginPath();
    g.moveTo(tx + Math.cos(ang) * sz, ty + Math.sin(ang) * sz);
    g.lineTo(tx + Math.cos(ang + 2.4) * sz, ty + Math.sin(ang + 2.4) * sz);
    g.lineTo(tx + Math.cos(ang - 2.4) * sz, ty + Math.sin(ang - 2.4) * sz);
    g.closePath();
    g.fill();
  }
  g.restore();
}

// ---------------------------------------------------------------- UI factory

export function createUI(ctx: UICtx<CEAction, CESettings>): GameUI<CEView> {
  ensureCEStyle();
  let view: CEView | null = null;
  let viewer: Seat | null = null;
  let canAct = false;
  let armedLastCard = false;
  let pendingWild: { card: CECard; call: boolean; origin: Placed } | null = null;
  let lastMoves = -1;
  let lastRound = -1;
  let prevDiscardTop: CECard | null = null;
  let prevDiscardCount = 0;
  let lastPlayOrigin: Placed | null = null;

  const motion = new Motion(300);
  let handHits: (Placed & { card: CECard })[] = [];
  let deckPos: Placed = { x: 0, y: 0, angle: 0, w: 60 };
  let discardPos: Placed = { x: 0, y: 0, angle: 0, w: 60 };
  let spots: ReturnType<typeof seatSpots> = [];

  const draw = (g: CanvasRenderingContext2D, w: number, h: number, now: number) => {
    const v = view;
    if (!v) return;
    const n = v.names.length;
    const me = viewer ?? ctx.localSeats[0] ?? 0;
    const cw = Math.round(cardWidth(w, h) * (w < 420 && n >= 5 ? 0.9 : 1));
    const small = Math.round(cw * 0.46);
    const plateScale = Math.min(1, w / 430);

    const centerY = h * 0.42;
    const gap = Math.max(cw * 0.72, Math.min(cw * 0.9, w * 0.16));
    deckPos = { x: w / 2 - gap, y: centerY, angle: 0, w: cw };
    discardPos = { x: w / 2 + gap, y: centerY, angle: 0, w: cw };

    // Direction arrows around the centre piles
    drawDirectionArcs(
      g,
      w / 2,
      centerY,
      Math.min(w * 0.34, gap + cw * 1.15),
      Math.min(h * 0.2, cw * 1.1),
      v.dir,
    );

    // Draw pile
    if (v.drawCount > 0) {
      const canDrawNow = canAct && v.phase === 'play' && v.turn === me && !v.canPlayDrawn && !pendingWild;
      const layers = Math.min(4, Math.ceil(v.drawCount / 14));
      for (let i = 0; i < layers; i++) {
        const isTop = i === layers - 1;
        drawCustomCard(g, 'ce-back', paintCEBack, deckPos.x - i * 0.9, deckPos.y - i * 1.3, cw, {
          shadow: i === 0,
          highlight: isTop && canDrawNow ? 'rgba(232,182,76,.65)' : null,
        });
      }
      pill(g, String(v.drawCount), deckPos.x, deckPos.y + (cw * CARD_RATIO) / 2 + 4, {
        size: Math.max(11, Math.round(cw * 0.19)),
        top: true,
      });
    } else {
      drawSlot(g, deckPos.x, deckPos.y, cw, 'Empty');
    }

    // Current colour ring around discard + discard card(s)
    drawColorRing(g, discardPos.x, discardPos.y, cw, v.currentColor);
    if (prevDiscardTop && v.discardCount > prevDiscardCount) {
      // Keep the previous top card visible while the newly played card glides in
      drawCustomCard(g, prevDiscardTop, (gg, ww, hh) => paintCECard(gg, prevDiscardTop!, ww, hh), discardPos.x, discardPos.y, cw, {
        shadow: false,
      });
    }
    const discKey = `disc:${v.discardCount}:${v.discardTop}`;
    if (v.last?.t === 'play') {
      const src =
        v.last.seat === me && lastPlayOrigin
          ? lastPlayOrigin
          : spots[v.last.seat]
            ? { x: spots[v.last.seat]!.x, y: spots[v.last.seat]!.y, angle: 0, w: small }
            : deckPos;
      motion.from(discKey, src);
    } else if (v.last?.t === 'flip') {
      motion.from(discKey, deckPos);
    }
    const dq = motion.at(discKey, discardPos, now);
    drawCustomCard(g, v.discardTop, (gg, ww, hh) => paintCECard(gg, v.discardTop, ww, hh), dq.x, dq.y, dq.w, {
      angle: dq.angle,
    });

    const colName = v.currentColor ? COLOR_META[v.currentColor].name : 'Any colour';
    const colHex = v.currentColor ? COLOR_META[v.currentColor].hex : GOLD;
    pill(g, colName, discardPos.x, discardPos.y + (cw * CARD_RATIO) / 2 + 4, {
      size: Math.max(11, Math.round(cw * 0.19)),
      top: true,
      border: colHex,
    });

    // Pending draw penalty warning
    if (v.pendingDraw > 0 && v.phase === 'play') {
      pill(g, `+${v.pendingDraw} draw pending`, w / 2, centerY - (cw * CARD_RATIO) / 2 - 22, {
        size: Math.max(12, Math.round(cw * 0.2)),
        bg: 'rgba(180,28,28,.92)',
        fg: '#fff',
        border: GOLD,
      });
    }

    // Opponent spots
    spots = seatSpots(n, me, w, h, { rx: 0.37, ry: 0.28, cy: 0.4 });
    for (let s = 0; s < n; s++) {
      if (s === me) continue;
      const rawSp = spots[s]!;
      const sx = Math.max(54, Math.min(w - 54, rawSp.x));
      const sy = Math.max(42, Math.min(h * 0.56, rawSp.y));
      const hand = v.hands[s]!;
      const count = typeof hand === 'number' ? hand : hand.length;
      const fanY = sy - small * 0.52;
      const places = fan(count, sx, fanY, small, Math.min(w * 0.26, 130));
      const keys = typeof hand === 'number' ? places.map((_, i) => `o${s}:${i}`) : keysFor(hand, `o${s}:`);
      places.forEach((p, i) => {
        motion.from(keys[i]!, deckPos, lastMoves < 0 ? i * 40 : 0);
        const q = motion.at(keys[i]!, p, now);
        if (typeof hand === 'number') {
          drawCustomCard(g, 'ce-back', paintCEBack, q.x, q.y, q.w, { angle: q.angle });
        } else {
          const card = hand[i]!;
          drawCustomCard(g, card, (gg, ww, hh) => paintCECard(gg, card, ww, hh), q.x, q.y, q.w, { angle: q.angle });
        }
      });

      const sub =
        v.settings.scoring === '500'
          ? `${count} ${count === 1 ? 'card' : 'cards'} · ${v.scores[s]} pts`
          : `${count} ${count === 1 ? 'card' : 'cards'}`;
      const plateY = sy + small * 0.45;
      drawSeatPlate(
        g,
        {
          name: v.names[s] ?? `P${s + 1}`,
          color: seatColor(s),
          sub,
          active: v.phase === 'play' && v.turn === s,
          badge: v.catchable === s ? '!' : undefined,
          bot: ctx.players[s]?.kind === 'bot',
        },
        sx,
        plateY,
        plateScale,
      );
      if (v.phase === 'play' && v.catchable === s) {
        pill(g, 'NO CALL!', sx, plateY + 24 * plateScale, {
          size: 11,
          top: true,
          bg: '#dc2626',
          fg: '#fff',
          border: GOLD,
        });
      }
    }

    // My hand (or viewer's hand)
    const mine = v.hands[me];
    const hand = Array.isArray(mine) ? sortHand(mine) : [];
    const handY = h - (cw * CARD_RATIO) / 2 - cw * 0.28 - 8;
    const places = fan(hand.length, w / 2, handY, cw, w - 20, { arc: 0.55 });
    const keys = keysFor(hand, 'me:');
    const myTurn = canAct && v.phase === 'play' && v.turn === me;
    let markedPending = false;
    handHits = [];

    places.forEach((p, i) => {
      const c = hand[i]!;
      const isPending = pendingWild && !markedPending && c === pendingWild.card;
      if (isPending) markedPending = true;
      const playable = myTurn && !pendingWild && canPlayOnView(v, me, c);
      const lift = isPending ? cw * 0.36 : playable ? cw * 0.2 : 0;
      const dim = myTurn && !isPending && !playable;
      motion.from(keys[i]!, deckPos, lastMoves < 0 ? i * 50 : 0);
      const q = motion.at(keys[i]!, { ...p, y: p.y - lift }, now);
      drawCustomCard(g, c, (gg, ww, hh) => paintCECard(gg, c, ww, hh), q.x, q.y, q.w, {
        angle: q.angle,
        highlight: isPending ? '#ffffff' : playable ? GOLD : null,
        dim,
      });
      handHits.push({ ...q, card: c });
    });

    const mySub =
      v.settings.scoring === '500'
        ? `${hand.length} ${hand.length === 1 ? 'card' : 'cards'} · ${v.scores[me]} pts`
        : `${hand.length} ${hand.length === 1 ? 'card' : 'cards'}`;
    const myPlateY = handY - cw * CARD_RATIO * 0.5 - 24;
    drawSeatPlate(
      g,
      {
        name: v.names[me] ?? 'You',
        color: seatColor(me),
        sub: mySub,
        active: v.phase === 'play' && v.turn === me,
        badge: v.catchable === me ? '!' : undefined,
        bot: ctx.players[me]?.kind === 'bot',
      },
      w / 2,
      myPlateY,
      plateScale,
    );

    // Helper prompt above hand
    if (v.phase !== 'play' && v.roundWinner !== null) {
      const msg = `${v.names[v.roundWinner]} wins round ${v.round} (+${v.roundPoints} pts)`;
      pill(g, msg, w / 2, centerY + (cw * CARD_RATIO) / 2 + 34, {
        size: Math.max(12, Math.round(cw * 0.22)),
        top: true,
        bg: 'rgba(8,30,20,.92)',
        fg: GOLD,
        border: GOLD,
      });
    } else if (myTurn) {
      const prompt = pendingWild
        ? `Choose a colour for ${cardName(pendingWild.card)}`
        : v.canPlayDrawn && v.drawnCard
          ? `Play ${cardName(v.drawnCard)} or keep & pass`
          : v.pendingDraw > 0
            ? `Stack a ${v.pendingKind === 'wild4' ? '+4' : '+2'} or draw ${v.pendingDraw}`
            : armedLastCard
              ? 'Last card! armed — tap your card to play'
              : hand.length === 2
                ? 'Tap "Last card!" before playing!'
                : 'Tap a glowing card to play, or draw';
      feltText(g, prompt, w / 2, myPlateY - 26, {
        size: Math.max(12, Math.min(14, w * 0.036)),
        color: armedLastCard ? '#fde047' : GOLD,
        maxWidth: w - 24,
      });
    }

    motion.endFrame();
    if (motion.busy(now)) table.pc.animate(motion.remaining(now));
  };

  const table = new CardTable(ctx.mount, draw);

  const playCard = (card: CECard, origin?: Placed, color?: CardColor) => {
    if (!canAct || !view || view.phase !== 'play') return;
    const me = viewer ?? ctx.localSeats[0] ?? 0;
    const mine = view.hands[me];
    const handLen = Array.isArray(mine) ? mine.length : 0;
    const call = armedLastCard && handLen === 2;
    if (isWild(card) && !color) {
      pendingWild = { card, call, origin: origin ?? discardPos };
      ctx.sound('click');
      updateBar();
      table.pc.redraw();
      return;
    }
    lastPlayOrigin = origin ?? pendingWild?.origin ?? null;
    const finalCall = pendingWild ? pendingWild.call : call;
    pendingWild = null;
    armedLastCard = false;
    ctx.act({
      t: 'play',
      card,
      ...(color ? { color } : {}),
      ...(finalCall ? { call: true } : {}),
    });
  };

  const syncColorButtons = () => {
    const btns = table.bar.el.querySelectorAll('button');
    btns.forEach((btn) => {
      const col = COLORS.find((c) => COLOR_META[c].name === btn.textContent);
      if (col) btn.setAttribute('data-ce-color', col);
      else btn.removeAttribute('data-ce-color');
    });
  };

  const updateBar = () => {
    const v = view;
    if (!v || !canAct) {
      table.bar.set([]);
      syncColorButtons();
      return;
    }
    const me = viewer ?? ctx.localSeats[0] ?? 0;

    if (v.phase === 'roundOver') {
      table.bar.set([{ label: 'Next round', primary: true, onClick: () => ctx.act({ t: 'next' }) }]);
      syncColorButtons();
      return;
    }

    if (v.phase !== 'play') {
      table.bar.set([]);
      syncColorButtons();
      return;
    }

    const buttons: BarButton[] = [];

    if (pendingWild && v.turn === me) {
      for (const col of COLORS) {
        const chosenCard = pendingWild.card;
        buttons.push({
          label: COLOR_META[col].name,
          onClick: () => playCard(chosenCard, pendingWild?.origin, col),
        });
      }
      buttons.push({
        label: 'Cancel',
        onClick: () => {
          pendingWild = null;
          ctx.sound('click');
          updateBar();
          table.pc.redraw();
        },
      });
      table.bar.set(buttons);
      syncColorButtons();
      return;
    }

    if (v.catchable !== null && v.catchable !== me) {
      const target = v.catchable;
      buttons.push({
        label: `Catch ${v.names[target]}!`,
        danger: true,
        primary: v.turn !== me,
        onClick: () => ctx.act({ t: 'catch', target }),
      });
    }

    if (v.turn === me) {
      const mine = v.hands[me];
      const handLen = Array.isArray(mine) ? mine.length : 0;

      if (v.canPlayDrawn && v.drawnCard) {
        const drawn = v.drawnCard;
        if (handLen === 2) {
          buttons.push({
            label: armedLastCard ? 'Last card! ✓' : 'Last card!',
            primary: armedLastCard,
            onClick: () => {
              armedLastCard = !armedLastCard;
              ctx.sound('click');
              updateBar();
              table.pc.redraw();
            },
          });
        }
        buttons.push({
          label: `Play ${cardName(drawn)}`,
          primary: true,
          onClick: () => playCard(drawn),
        });
        buttons.push({
          label: 'Keep & pass',
          onClick: () => {
            armedLastCard = false;
            ctx.act({ t: 'pass' });
          },
        });
      } else if (v.pendingDraw > 0) {
        buttons.push({
          label: `Draw ${v.pendingDraw}`,
          danger: true,
          onClick: () => {
            armedLastCard = false;
            ctx.act({ t: 'draw' });
          },
        });
      } else {
        if (handLen === 2) {
          buttons.push({
            label: armedLastCard ? 'Last card! ✓' : 'Last card!',
            primary: armedLastCard,
            onClick: () => {
              armedLastCard = !armedLastCard;
              ctx.sound('click');
              updateBar();
              table.pc.redraw();
            },
          });
        }
        buttons.push({
          label: 'Draw',
          onClick: () => {
            armedLastCard = false;
            ctx.act({ t: 'draw' });
          },
        });
      }
    }

    table.bar.set(buttons);
    syncColorButtons();
  };

  const onDown = (e: PointerEvent) => {
    if (!canAct || !view || view.phase !== 'play') return;
    const me = viewer ?? ctx.localSeats[0] ?? 0;
    if (view.turn !== me) return;
    const p = table.pc.point(e);

    // Tap draw pile
    if (
      !pendingWild &&
      !view.canPlayDrawn &&
      view.drawCount > 0 &&
      inRect(p, deckPos.x - deckPos.w / 2, deckPos.y - (deckPos.w * CARD_RATIO) / 2, deckPos.w, deckPos.w * CARD_RATIO)
    ) {
      armedLastCard = false;
      ctx.act({ t: 'draw' });
      return;
    }

    // Tap card in hand
    const idx = hitCard(handHits, p);
    if (idx < 0) return;
    const hit = handHits[idx]!;
    if (pendingWild) {
      if (hit.card === pendingWild.card) {
        pendingWild = null;
        ctx.sound('click');
        updateBar();
        table.pc.redraw();
      }
      return;
    }
    if (!canPlayOnView(view, me, hit.card)) return;
    playCard(hit.card, hit);
  };

  table.pc.canvas.addEventListener('pointerdown', onDown);

  return {
    update(v, who, act) {
      const me = who ?? ctx.localSeats[0] ?? 0;
      if (lastMoves < 0 || v.round !== lastRound) {
        ctx.sound('shuffle');
        prevDiscardTop = null;
        prevDiscardCount = 0;
      } else if (v.moves !== lastMoves && v.last) {
        const e = v.last;
        if (e.t === 'play') {
          ctx.sound(e.calledLast || e.penalty || isWild(e.card) ? 'claim' : 'flip');
        } else if (e.t === 'draw') {
          ctx.sound('deal');
        } else if (e.t === 'catch') {
          ctx.sound('knock');
        } else if (e.t === 'pass') {
          ctx.sound('click');
        }
        if (v.phase !== 'play' && view?.phase === 'play') {
          ctx.sound(v.roundWinner === me ? 'win' : 'lose');
        }
      }

      if (view && v.round === view.round && v.discardCount > view.discardCount) {
        prevDiscardTop = view.discardTop;
        prevDiscardCount = view.discardCount;
      } else if (v.round !== view?.round || (view && v.discardCount < view.discardCount)) {
        prevDiscardTop = null;
        prevDiscardCount = 0;
      }

      view = v;
      viewer = who;
      canAct = act;
      if (!act || v.phase !== 'play' || v.turn !== me) {
        pendingWild = null;
        armedLastCard = false;
      } else {
        const mine = v.hands[me];
        if (!Array.isArray(mine) || mine.length !== 2) armedLastCard = false;
        if (pendingWild && (!Array.isArray(mine) || !mine.includes(pendingWild.card))) pendingWild = null;
      }

      updateBar();
      table.pc.redraw();
      lastMoves = v.moves;
      lastRound = v.round;
    },
    destroy() {
      table.pc.canvas.removeEventListener('pointerdown', onDown);
      table.destroy();
    },
  };
}
