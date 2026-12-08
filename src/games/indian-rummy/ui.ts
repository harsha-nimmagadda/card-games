import { keysFor, Motion } from '../../cards/anim';
import { seatColor } from '../../cards/colors';
import { CardTable, type BarButton } from '../../cards/controls';
import { cardLabel, sortHand, type Card } from '../../cards/deck';
import { hitCard, inRect, seatSpots, type Placed, type Pt } from '../../cards/layout';
import { CARD_RATIO, drawCard, drawPile, drawSeatPlate, drawSlot, feltText, GOLD, pill, roundRect, UI_FONT } from '../../cards/render';
import { confirmDialog } from '../../ui/dialog';
import type { GameUI, Seat, UICtx } from '../types';
import { modeConfig, type DealSeatInfo, type IRAction, type IRSettings, type IRView } from './engine';
import { bestGrouping, classifyGroup, isWildJoker, validateDeclaration, visualGrouping, type GroupKind } from './melds';

interface CardItem {
  uid: number;
  card: Card;
}

interface CardHit extends Placed {
  item: CardItem;
  groupIdx: number;
  itemIdx: number;
}

interface GroupBox {
  groupIdx: number;
  x0: number;
  x1: number;
  cy: number;
  cw: number;
  step: number;
  len: number;
  slotsX: number[];
}

interface DragState {
  pointerId: number;
  startX: number;
  startY: number;
  curX: number;
  curY: number;
  item: CardItem;
  fromGroup: number;
  fromIdx: number;
  active: boolean;
}

interface DropTarget {
  /** -1 = new group at start, groups.length = new group at end, else existing groupIdx. */
  groupIdx: number;
  insertIdx: number;
  barX: number;
  barY: number;
  barH: number;
  newGroup: boolean;
}

const GROUP_LABEL: Record<GroupKind, string> = {
  pure: 'Pure sequence',
  sequence: 'Sequence',
  set: 'Set',
  invalid: 'Invalid',
};

const GROUP_BG: Record<GroupKind, string> = {
  pure: 'rgba(16, 102, 58, 0.9)',
  sequence: 'rgba(18, 78, 128, 0.9)',
  set: 'rgba(128, 86, 14, 0.9)',
  invalid: 'rgba(92, 28, 36, 0.88)',
};

const GROUP_FG: Record<GroupKind, string> = {
  pure: '#bbf7d0',
  sequence: '#bae6fd',
  set: '#fde68a',
  invalid: '#fecdd3',
};

function drawJokerStar(g: CanvasRenderingContext2D, cx: number, cy: number, r: number): void {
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
  g.fillStyle = '#f5b82e';
  g.fill();
  g.lineWidth = Math.max(0.8, r * 0.22);
  g.strokeStyle = '#161616';
  g.stroke();
  g.restore();
}

function drawCardWithBadge(
  g: CanvasRenderingContext2D,
  card: Card | null,
  cx: number,
  cy: number,
  w: number,
  wildRank: string,
  opts: Parameters<typeof drawCard>[5] = {},
): void {
  drawCard(g, card, cx, cy, w, opts);
  if (card && isWildJoker(card, wildRank)) {
    const h = w * CARD_RATIO;
    const r = Math.max(4, w * 0.12);
    g.save();
    g.translate(cx, cy);
    if (opts.angle) g.rotate(opts.angle);
    if (opts.alpha !== undefined) g.globalAlpha = opts.alpha;
    drawJokerStar(g, w / 2 - r * 1.15, -h / 2 + r * 1.15, r);
    g.restore();
  }
}

export function createUI(ctx: UICtx<IRAction, IRSettings>): GameUI<IRView> {
  let view: IRView | null = null;
  let viewer: Seat | null = null;
  let canAct = false;
  let lastMoves = -1;
  let lastDeal = -1;
  let lastTurnSeq = -1;
  let turnStartPerf = performance.now();
  let uidSeq = 1;

  const groupsBySeat = new Map<Seat, CardItem[][]>();
  const selectedUids = new Set<number>();
  const motion = new Motion(260);

  let handHits: CardHit[] = [];
  let groupBoxes: GroupBox[] = [];
  let deckRect = { x: 0, y: 0, w: 0, h: 0 };
  let openRect = { x: 0, y: 0, w: 0, h: 0 };
  let deckPos: Placed = { x: 0, y: 0, angle: 0, w: 60 };
  let openPos: Placed = { x: 0, y: 0, angle: 0, w: 60 };
  let drag: DragState | null = null;
  let dropTarget: DropTarget | null = null;
  let confirmOpen = false;
  let timerInterval: ReturnType<typeof setInterval> | null = null;

  const activeSeat = (): Seat => viewer ?? ctx.localSeats[0] ?? 0;

  const getGroups = (seat: Seat): CardItem[][] => {
    let gs = groupsBySeat.get(seat);
    if (!gs) {
      gs = [];
      groupsBySeat.set(seat, gs);
    }
    return gs;
  };

  const setGroups = (seat: Seat, gs: CardItem[][]) => {
    groupsBySeat.set(seat, gs.filter((g) => g.length > 0));
  };

  const reconcileHand = (seat: Seat, hand: readonly Card[], resetAll: boolean) => {
    if (resetAll || !groupsBySeat.has(seat)) {
      const sorted = sortHand(hand);
      setGroups(
        seat,
        sorted.length > 0 ? [sorted.map((card) => ({ uid: uidSeq++, card }))] : [],
      );
      return;
    }

    const counts = new Map<Card, number>();
    for (const c of hand) counts.set(c, (counts.get(c) ?? 0) + 1);

    const cur = getGroups(seat);
    const next: CardItem[][] = [];
    for (const grp of cur) {
      const kept: CardItem[] = [];
      for (const it of grp) {
        const rem = counts.get(it.card) ?? 0;
        if (rem > 0) {
          counts.set(it.card, rem - 1);
          kept.push(it);
        }
      }
      if (kept.length > 0) next.push(kept);
    }

    // Remaining new cards: append to the last group.
    const extras: CardItem[] = [];
    for (const c of hand) {
      const rem = counts.get(c) ?? 0;
      if (rem > 0) {
        counts.set(c, rem - 1);
        extras.push({ uid: uidSeq++, card: c });
      }
    }
    if (extras.length > 0) {
      if (next.length === 0) next.push(extras);
      else next[next.length - 1]!.push(...extras);
    }
    setGroups(seat, next);
  };

  const computeDropTarget = (px: number, py: number): DropTarget | null => {
    if (groupBoxes.length === 0) return null;
    // Find row closest in y.
    let bestRowCy = groupBoxes[0]!.cy;
    let bestDy = Math.abs(py - bestRowCy);
    for (const gb of groupBoxes) {
      const d = Math.abs(py - gb.cy);
      if (d < bestDy) {
        bestDy = d;
        bestRowCy = gb.cy;
      }
    }
    const rowBoxes = groupBoxes.filter((gb) => Math.abs(gb.cy - bestRowCy) < 2);
    const first = rowBoxes[0]!;
    const last = rowBoxes[rowBoxes.length - 1]!;
    const barH = first.cw * CARD_RATIO;

    if (px < first.x0 - first.cw * 0.28) {
      return { groupIdx: first.groupIdx === 0 ? -1 : first.groupIdx, insertIdx: 0, barX: first.x0 - 8, barY: first.cy, barH, newGroup: first.groupIdx === 0 };
    }
    if (px > last.x1 + last.cw * 0.28) {
      const atEnd = last.groupIdx === groupBoxes.length - 1;
      return {
        groupIdx: atEnd ? groupBoxes.length : last.groupIdx + 1,
        insertIdx: 0,
        barX: last.x1 + 8,
        barY: last.cy,
        barH,
        newGroup: atEnd,
      };
    }

    // Nearest group box on this row.
    let targetBox = first;
    let minBoxDist = Infinity;
    for (const gb of rowBoxes) {
      const dist = px < gb.x0 ? gb.x0 - px : px > gb.x1 ? px - gb.x1 : 0;
      if (dist < minBoxDist) {
        minBoxDist = dist;
        targetBox = gb;
      }
    }

    // Find closest insertion slot inside targetBox.
    let bestSlot = 0;
    let bestDist = Infinity;
    for (let i = 0; i < targetBox.slotsX.length; i++) {
      const d = Math.abs(px - targetBox.slotsX[i]!);
      if (d < bestDist) {
        bestDist = d;
        bestSlot = i;
      }
    }
    return {
      groupIdx: targetBox.groupIdx,
      insertIdx: bestSlot,
      barX: targetBox.slotsX[bestSlot]!,
      barY: targetBox.cy,
      barH,
      newGroup: false,
    };
  };

  const drawOpponents = (g: CanvasRenderingContext2D, v: IRView, me: Seat, w: number, h: number, now: number) => {
    const n = v.names.length;
    const opps: Seat[] = [];
    for (let off = 1; off < n; off++) opps.push((me + off) % n);

    const cw = Math.round(Math.max(36, Math.min(72, Math.min(w / 7.5, h / 5.5))));
    const small = Math.max(22, Math.round(cw * 0.44));
    const scale = Math.max(0.78, Math.min(1, w / 440));
    const desktopSpots = seatSpots(n, me, w, h, { rx: 0.39, ry: 0.28, cy: 0.38 });

    opps.forEach((s, idx) => {
      let sp: Pt;
      if (w >= 560) {
        sp = desktopSpots[s]!;
      } else {
        // Upper arch on portrait phones so opponents never collide with center piles.
        const t = opps.length === 1 ? 0.5 : idx / (opps.length - 1);
        const angle = -Math.PI * 0.88 + t * Math.PI * 0.76;
        const rx = w * 0.36;
        const ry = Math.min(72, h * 0.14);
        const cy = Math.max(54 + ry, h * 0.24);
        sp = { x: w / 2 + Math.cos(angle) * rx, y: cy + Math.sin(angle) * ry };
      }

      const hand = v.hands[s]!;
      const count = typeof hand === 'number' ? hand : hand.length;
      const fanSpan = Math.min(w < 460 ? 78 : 130, w * 0.25);
      const fanY = sp.y - small * 0.42;
      if (count > 0 && !v.eliminated[s]) {
        const step = count === 1 ? 0 : Math.min(small * 0.42, (fanSpan - small) / (count - 1));
        for (let i = 0; i < count; i++) {
          const cx = sp.x + (i - (count - 1) / 2) * step;
          const k = `o${s}:${i}`;
          motion.from(k, deckPos);
          const q = motion.at(k, { x: cx, y: fanY, angle: 0, w: small }, now);
          drawCard(g, typeof hand === 'number' ? null : hand[i]!, q.x, q.y, q.w, {
            dim: v.dropped[s],
            shadow: i === 0 || i === count - 1,
          });
        }
      }

      const timerFrac =
        v.turnLimitSec > 0 && v.phase === 'play' && v.turn === s
          ? Math.max(0, 1 - (now - turnStartPerf) / (v.turnLimitSec * 1000))
          : undefined;

      const sub = v.eliminated[s]
        ? `${v.scores[s]} pts · Out`
        : v.dropped[s]
          ? `${v.scores[s]} pts · Drop`
          : `${count}c · ${v.scores[s]} pts`;

      drawSeatPlate(
        g,
        {
          name: v.names[s] ?? `P${s + 1}`,
          color: seatColor(s),
          sub,
          active: v.phase === 'play' && v.turn === s,
          out: v.dropped[s] || v.eliminated[s],
          timer: timerFrac,
          bot: ctx.players[s]?.kind === 'bot',
        },
        sp.x,
        sp.y + small * 0.48,
        scale,
      );
    });
  };

  /** Centre piles geometry. On tall portrait canvases the piles sit higher so the hand gets two roomy rows. */
  const isPortrait = (w: number, h: number) => h > w * 1.2;
  const pilesGeom = (w: number, h: number) => {
    const cw = Math.round(Math.max(42, Math.min(76, Math.min(w / 6.8, h / 5.4))));
    const ch = cw * CARD_RATIO;
    const cy = Math.round(h * (isPortrait(w, h) ? 0.375 : w < 560 ? 0.43 : 0.42));
    const pillSize = Math.max(11, Math.round(cw * 0.19));
    const infoY = cy + ch / 2 + pillSize * 1.6 + 18;
    const hintSize = Math.max(12, Math.round(cw * 0.21));
    return { cw, ch, cy, pillSize, infoY, bottom: infoY + hintSize * 0.5 + 6 };
  };

  const drawCenterPiles = (g: CanvasRenderingContext2D, v: IRView, w: number, h: number) => {
    const { cw, ch, cy, pillSize, infoY } = pilesGeom(w, h);
    const spacing = cw + Math.max(14, Math.round(cw * 0.28));

    const wildX = w / 2 - spacing;
    const deckX = w / 2;
    const openX = w / 2 + spacing;

    deckPos = { x: deckX, y: cy, angle: 0, w: cw };
    openPos = { x: openX, y: cy, angle: 0, w: cw };
    deckRect = { x: deckX - cw / 2 - 4, y: cy - ch / 2 - 4, w: cw + 8, h: ch + 8 };
    openRect = { x: openX - cw / 2 - 4, y: cy - ch / 2 - 4, w: cw + 8, h: ch + 8 };

    // Wild Joker (cut card).
    drawCardWithBadge(g, v.wildCard, wildX, cy, cw, v.wildRank, { angle: -0.06 });
    pill(g, 'Joker', wildX, cy + ch / 2 + 4, { size: pillSize, top: true, fg: GOLD, border: 'rgba(232,182,76,.55)' });

    // Closed Deck.
    const canDrawClosed = canAct && v.phase === 'play' && !v.drawn && (v.deck > 0 || v.openCount > 1);
    if (canDrawClosed) {
      g.save();
      roundRect(g, deckX - cw / 2 - 4, cy - ch / 2 - 4, cw + 8, ch + 8, cw * 0.1);
      g.strokeStyle = GOLD;
      g.lineWidth = 2;
      g.stroke();
      g.restore();
    }
    if (v.deck > 0) {
      drawPile(g, v.deck, deckX, cy, cw, { showCount: false });
      pill(g, `Deck (${v.deck})`, deckX, cy + ch / 2 + 4, { size: pillSize, top: true });
    } else {
      drawSlot(g, deckX, cy, cw, v.openCount > 1 ? 'Reshuffle' : 'Empty');
      pill(g, v.openCount > 1 ? 'Reshuffle' : 'Deck (0)', deckX, cy + ch / 2 + 4, { size: pillSize, top: true });
    }

    // Open Pile.
    const canDrawOpen = canAct && v.phase === 'play' && !v.drawn && v.open !== null;
    if (canDrawOpen) {
      g.save();
      roundRect(g, openX - cw / 2 - 4, cy - ch / 2 - 4, cw + 8, ch + 8, cw * 0.1);
      g.strokeStyle = GOLD;
      g.lineWidth = 2;
      g.stroke();
      g.restore();
    }
    if (v.open !== null) {
      drawCardWithBadge(g, v.open, openX, cy, cw, v.wildRank);
    } else {
      drawSlot(g, openX, cy, cw, 'Open');
    }
    pill(g, `Open (${v.openCount})`, openX, cy + ch / 2 + 4, { size: pillSize, top: true });

    // Prompt / info line under piles.
    const hintText =
      canAct && v.phase === 'play'
        ? !v.drawn
          ? 'Tap Deck or Open Pile to draw a card'
          : 'Select 1 card to Discard or Declare'
        : v.phase === 'play'
          ? `${v.names[v.turn]}'s turn`
          : '';
    if (hintText) {
      feltText(g, hintText, w / 2, infoY, {
        size: Math.max(12, Math.round(cw * 0.21)),
        color: canAct ? GOLD : '#d1fae5',
        maxWidth: w - 24,
      });
    }
  };

  const drawMyHand = (g: CanvasRenderingContext2D, v: IRView, me: Seat, w: number, h: number, now: number) => {
    const groups = getGroups(me);
    handHits = [];
    groupBoxes = [];

    const totalCards = groups.reduce((s, grp) => s + grp.length, 0);
    const labelH = 22;
    const bottomPad = 6;
    const availW = Math.max(200, w - 16);

    // Compute card width & spacing to fit cleanly in 1 row (or 2 rows if many split groups on narrow phones).
    // Tall portrait canvases prefer two rows with bigger cards, sized to the space below the centre piles.
    const portrait = isPortrait(w, h);
    const plateScale = Math.max(0.85, Math.min(1, w / 420));
    const plateH = 40 * plateScale;
    const wantTwo = portrait && groups.length >= 2 && totalCards >= 7;
    const vSpace = h - pilesGeom(w, h).bottom;
    const vCap = (rc: number) => Math.floor((vSpace - (bottomPad + labelH + (rc - 1) * 32 + 4 + plateH + 4)) / (CARD_RATIO * rc + 0.26));
    let cw = Math.round(Math.max(40, Math.min(82, Math.min(w / 8.5, h / 5.2))));
    if (portrait) cw = Math.max(40, Math.min(82, vCap(wantTwo ? 2 : 1)));
    let step = Math.round(cw * 0.44);
    let groupGap = Math.max(8, Math.round(cw * 0.24));

    const measureRow = (row: CardItem[][], cardW: number, cardStep: number, gap: number) => {
      if (row.length === 0) return 0;
      let sum = (row.length - 1) * gap;
      for (const grp of row) sum += cardW + Math.max(0, grp.length - 1) * cardStep;
      return sum;
    };

    const fitRow = (row: CardItem[][]): { cw: number; step: number; gap: number } | null => {
      for (let c = cw; c >= 34; c -= 2) {
        const gGap = Math.max(6, Math.round(c * 0.22));
        for (let frac = 0.45; frac >= 0.27; frac -= 0.03) {
          const st = Math.max(12, Math.round(c * frac));
          if (measureRow(row, c, st, gGap) <= availW) return { cw: c, step: st, gap: gGap };
        }
      }
      return null;
    };

    let rows: { row: CardItem[][]; groupIndices: number[]; cw: number; step: number; gap: number }[] = [];
    const oneFit = totalCards > 0 ? fitRow(groups) : { cw, step, gap: groupGap };
    if (!wantTwo && (oneFit || groups.length <= 1)) {
      const f = oneFit ?? { cw: 34, step: 11, gap: 6 };
      rows = [{ row: groups, groupIndices: groups.map((_, i) => i), ...f }];
    } else {
      // Split into 2 rows: balanced by card count; in portrait pick the split that allows the biggest cards.
      let bestSplit = Math.ceil(groups.length / 2);
      let bestDiff = Infinity;
      let bestFit = -1;
      let running = 0;
      for (let i = 0; i < groups.length - 1; i++) {
        running += groups[i]!.length;
        const diff = Math.abs(running - totalCards / 2);
        const fit = wantTwo ? Math.min(fitRow(groups.slice(0, i + 1))?.cw ?? 0, fitRow(groups.slice(i + 1))?.cw ?? 0) : 0;
        if (fit > bestFit || (fit === bestFit && diff < bestDiff)) {
          bestFit = fit;
          bestDiff = diff;
          bestSplit = i + 1;
        }
      }
      const r1 = groups.slice(0, bestSplit);
      const r2 = groups.slice(bestSplit);
      const f1 = fitRow(r1) ?? { cw: 34, step: 11, gap: 6 };
      const f2 = fitRow(r2) ?? { cw: 34, step: 11, gap: 6 };
      const sharedCw = Math.min(f1.cw, f2.cw);
      rows = [
        { row: r1, groupIndices: r1.map((_, i) => i), cw: sharedCw, step: Math.min(f1.step, Math.round(sharedCw * 0.44)), gap: f1.gap },
        { row: r2, groupIndices: r2.map((_, i) => bestSplit + i), cw: sharedCw, step: Math.min(f2.step, Math.round(sharedCw * 0.44)), gap: f2.gap },
      ];
    }

    const flatItems = groups.flat();
    const flatKeys = keysFor(
      flatItems.map((it) => it.card),
      `me${me}:`,
    );
    const keyByUid = new Map<number, string>();
    flatItems.forEach((it, idx) => keyByUid.set(it.uid, flatKeys[idx]!));

    const bottomCw = rows[rows.length - 1]?.cw ?? cw;
    const ch = bottomCw * CARD_RATIO;
    const rowSpacing = ch + labelH + 10;
    const baseCy = h - labelH - bottomPad - ch / 2;

    // My seat plate above my hand.
    const topHandCy = baseCy - (rows.length - 1) * rowSpacing;
    const plateY = wantTwo ? topHandCy - ch / 2 - Math.round(bottomCw * 0.26) - 4 - plateH / 2 : topHandCy - ch / 2 - 28;
    const timerFrac =
      v.turnLimitSec > 0 && v.phase === 'play' && v.turn === me
        ? Math.max(0, 1 - (now - turnStartPerf) / (v.turnLimitSec * 1000))
        : undefined;
    const mySub = v.eliminated[me]
      ? `${v.scores[me]} pts · Out`
      : v.dropped[me]
        ? `${v.scores[me]} pts · Dropped`
        : `${v.scores[me]} pts`;
    drawSeatPlate(
      g,
      {
        name: v.names[me] ?? 'You',
        color: seatColor(me),
        sub: mySub,
        active: v.phase === 'play' && v.turn === me,
        out: v.dropped[me] || v.eliminated[me],
        timer: timerFrac,
        bot: ctx.players[me]?.kind === 'bot',
      },
      w / 2,
      plateY,
      plateScale,
    );

    const origin = v.last?.seat === me && v.last.kind === 'drawOpen' ? openPos : deckPos;
    const draggingUid = drag?.active ? drag.item.uid : -1;

    rows.forEach((rInfo, rIdx) => {
      const cy = baseCy - (rows.length - 1 - rIdx) * rowSpacing;
      const totalW = measureRow(rInfo.row, rInfo.cw, rInfo.step, rInfo.gap);
      let cursorX = (w - totalW) / 2;

      rInfo.row.forEach((grp, localIdx) => {
        const gIdx = rInfo.groupIndices[localIdx]!;
        const grpW = rInfo.cw + Math.max(0, grp.length - 1) * rInfo.step;
        const x0 = cursorX;
        const x1 = cursorX + grpW;
        const slotsX: number[] = [];

        grp.forEach((it, itemIdx) => {
          const cx = cursorX + rInfo.cw / 2 + itemIdx * rInfo.step;
          slotsX.push(itemIdx === 0 ? cx - rInfo.cw * 0.25 : cx - rInfo.step * 0.45);
          if (itemIdx === grp.length - 1) slotsX.push(cx + rInfo.cw * 0.3);

          const isSel = selectedUids.has(it.uid);
          const lift = isSel ? Math.round(rInfo.cw * 0.26) : 0;
          const k = keyByUid.get(it.uid)!;
          motion.from(k, origin, lastMoves < 0 ? itemIdx * 25 : 0);
          const q = motion.at(k, { x: cx, y: cy - lift, angle: 0, w: rInfo.cw }, now);

          if (it.uid !== draggingUid) {
            drawCardWithBadge(g, it.card, q.x, q.y, q.w, v.wildRank, {
              highlight: isSel ? GOLD : null,
              dim: v.dropped[me] || v.eliminated[me],
            });
          } else {
            drawSlot(g, q.x, q.y, q.w);
          }

          handHits.push({ ...q, item: it, groupIdx: gIdx, itemIdx });
        });

        groupBoxes.push({ groupIdx: gIdx, x0, x1, cy, cw: rInfo.cw, step: rInfo.step, len: grp.length, slotsX });

        // Group classification pill underneath.
        const kind = classifyGroup(
          grp.map((it) => it.card),
          v.wildRank,
        );
        const label = w < 440 && kind === 'pure' ? 'Pure seq' : GROUP_LABEL[kind];
        const labelY = cy + (rInfo.cw * CARD_RATIO) / 2 + 4;
        pill(g, label, (x0 + x1) / 2, labelY, {
          size: 11,
          top: true,
          bg: GROUP_BG[kind],
          fg: GROUP_FG[kind],
          bold: true,
        });

        cursorX += grpW + rInfo.gap;
      });
    });

    // Drop insertion marker & floating dragged card.
    if (drag?.active) {
      if (dropTarget) {
        g.save();
        g.fillStyle = GOLD;
        roundRect(g, dropTarget.barX - 2, dropTarget.barY - dropTarget.barH / 2 - 4, 4, dropTarget.barH + 8, 2);
        g.fill();
        if (dropTarget.newGroup) {
          pill(g, 'New group', dropTarget.barX, dropTarget.barY - dropTarget.barH / 2 - 18, { size: 11, bg: 'rgba(5,20,13,.9)', fg: GOLD });
        }
        g.restore();
      }
      drawCardWithBadge(g, drag.item.card, drag.curX, drag.curY - 10, bottomCw * 1.08, v.wildRank, {
        highlight: GOLD,
      });
    }
  };

  const drawDealOver = (g: CanvasRenderingContext2D, v: IRView, w: number, h: number) => {
    const n = v.names.length;
    const infos = v.dealGroups ?? [];
    const headerY = 26;
    const modeLabel = modeConfig(v.mode).label;
    feltText(
      g,
      v.phase === 'over' ? `Match Over · ${modeLabel}` : `Deal ${v.deal} Complete · ${modeLabel}`,
      w / 2,
      headerY,
      { size: Math.max(14, Math.min(18, w * 0.04)), color: GOLD, maxWidth: w - 24 },
    );

    const topY = 50;
    const availH = Math.max(120, h - topY - 12);
    const rowH = Math.min(96, availH / n);
    const padX = Math.max(10, Math.min(24, w * 0.03));
    const cardW = Math.max(24, Math.min(44, Math.floor((rowH - 26) / CARD_RATIO)));

    for (let s = 0; s < n; s++) {
      const y = topY + s * rowH;
      const info: DealSeatInfo | null = infos[s] ?? null;
      const isWinner = v.winnerSeats?.includes(s) ?? false;

      g.save();
      roundRect(g, padX, y + 2, w - padX * 2, rowH - 6, 10);
      g.fillStyle = isWinner ? 'rgba(16, 86, 50, 0.72)' : 'rgba(5, 22, 14, 0.68)';
      g.fill();
      g.lineWidth = isWinner ? 2 : 1;
      g.strokeStyle = isWinner ? GOLD : 'rgba(201, 164, 76, 0.3)';
      g.stroke();
      g.restore();

      const statusText = !info
        ? `${v.scores[s]} pts`
        : info.status === 'declared'
          ? `Declared · +0 (Total ${v.scores[s]})`
          : info.status === 'wonByDefault'
            ? `Won deal · +0 (Total ${v.scores[s]})`
            : info.status === 'dropped'
              ? `Dropped · +${info.points} (Total ${v.scores[s]})`
              : info.status === 'invalid'
                ? `Invalid show · +${info.points} (Total ${v.scores[s]})`
                : info.status === 'eliminated'
                  ? `Eliminated (${v.scores[s]} pts)`
                  : `+${info.points} pts (Total ${v.scores[s]})`;

      const titleY = y + 14;
      g.save();
      g.font = `700 ${Math.max(11, Math.min(13, w * 0.032))}px ${UI_FONT}`;
      g.fillStyle = seatColor(s);
      g.textAlign = 'left';
      g.textBaseline = 'middle';
      g.fillText(v.names[s] ?? `P${s + 1}`, padX + 10, titleY, w * 0.35);

      g.font = `600 ${Math.max(11, Math.min(12.5, w * 0.03))}px ${UI_FONT}`;
      g.fillStyle = isWinner ? '#bbf7d0' : '#f3ead3';
      g.textAlign = 'right';
      g.fillText(statusText, w - padX - 10, titleY, w * 0.56);
      g.restore();

      if (!info || info.status === 'eliminated') continue;
      const groups = info.groups.slice();
      if (info.deadwood.length > 0) groups.push(info.deadwood);
      const totalC = groups.reduce((acc, gr) => acc + gr.length, 0);
      if (totalC === 0) continue;

      const innerW = w - padX * 2 - 20;
      const gap = Math.max(5, Math.round(cardW * 0.25));
      let step = Math.round(cardW * 0.45);
      const widthAt = (st: number) => (groups.length - 1) * gap + groups.reduce((acc, gr) => acc + cardW + Math.max(0, gr.length - 1) * st, 0);
      while (step > 9 && widthAt(step) > innerW) step--;
      const mw = widthAt(step) > innerW ? Math.max(20, Math.floor((innerW - (groups.length - 1) * gap) / Math.max(1, totalC * 0.55))) : cardW;

      let cx = padX + 10 + mw / 2;
      const cy = y + 22 + (rowH - 28) / 2;
      groups.forEach((grp, gIdx) => {
        const isDead = info.deadwood.length > 0 && gIdx === groups.length - 1;
        grp.forEach((c) => {
          drawCardWithBadge(g, c, cx, cy, mw, v.wildRank, { dim: isDead, shadow: false });
          cx += step;
        });
        cx += mw - step + gap;
      });
    }
  };

  const draw = (g: CanvasRenderingContext2D, w: number, h: number, now: number) => {
    const v = view;
    if (!v) return;
    if (v.phase === 'dealOver' || v.phase === 'over') {
      drawDealOver(g, v, w, h);
      return;
    }

    const me = activeSeat();
    drawOpponents(g, v, me, w, h, now);
    drawCenterPiles(g, v, w, h);
    if (Array.isArray(v.hands[me])) {
      drawMyHand(g, v, me, w, h, now);
    }

    motion.endFrame();
    if (motion.busy(now)) table.pc.animate(motion.remaining(now));
  };

  const table = new CardTable(ctx.mount, draw);

  const doGroupSelected = () => {
    const v = view;
    if (!v || v.phase !== 'play') return;
    const me = activeSeat();
    if (!Array.isArray(v.hands[me]) || selectedUids.size === 0) return;
    const gs = getGroups(me);
    const chosen: CardItem[] = [];
    const rest: CardItem[][] = [];
    for (const grp of gs) {
      const kept: CardItem[] = [];
      for (const it of grp) {
        if (selectedUids.has(it.uid)) chosen.push(it);
        else kept.push(it);
      }
      if (kept.length > 0) rest.push(kept);
    }
    if (chosen.length === 0) return;
    rest.push(chosen);
    setGroups(me, rest);
    selectedUids.clear();
    ctx.sound('click');
    updateBar();
    table.pc.redraw();
  };

  const doSort = () => {
    const v = view;
    if (!v || v.phase !== 'play') return;
    const me = activeSeat();
    const hand = v.hands[me];
    if (!Array.isArray(hand)) return;

    const best = bestGrouping(hand, v.wildRank);
    const res = best.groups.length > 0 && best.deadwood.length < hand.length ? best : visualGrouping(hand, v.wildRank);
    const next: CardItem[][] = res.groups.map((grp) => grp.map((card) => ({ uid: uidSeq++, card })));
    if (res.deadwood.length > 0) {
      next.push(res.deadwood.map((card) => ({ uid: uidSeq++, card })));
    }
    setGroups(me, next);
    selectedUids.clear();
    ctx.sound('shuffle');
    updateBar();
    table.pc.redraw();
  };

  const getSelectedItems = (): CardItem[] => {
    const me = activeSeat();
    const items: CardItem[] = [];
    for (const grp of getGroups(me)) {
      for (const it of grp) if (selectedUids.has(it.uid)) items.push(it);
    }
    return items;
  };

  const doDiscard = () => {
    const v = view;
    if (!v || !canAct || v.phase !== 'play' || !v.drawn) return;
    const sel = getSelectedItems();
    if (sel.length !== 1) return;
    ctx.act({ t: 'discard', card: sel[0]!.card });
    selectedUids.clear();
  };

  const doDeclare = async () => {
    const v = view;
    if (!v || !canAct || v.phase !== 'play' || !v.drawn || confirmOpen) return;
    const sel = getSelectedItems();
    if (sel.length !== 1) return;
    const discardItem = sel[0]!;
    const me = activeSeat();
    const declGroups = getGroups(me)
      .map((grp) => grp.filter((it) => it.uid !== discardItem.uid).map((it) => it.card))
      .filter((grp) => grp.length > 0);
    const valid = validateDeclaration(declGroups, v.wildRank);

    confirmOpen = true;
    const ok = await confirmDialog({
      title: 'Declare Hand?',
      text: valid
        ? `Finishing discard: ${cardLabel(discardItem.card)}. Your 13 cards form a valid declaration (0 pts)!`
        : `Finishing discard: ${cardLabel(discardItem.card)}. Warning: your current groups are NOT valid (need 2 sequences, 1 pure, all 13 cards in melds). Invalid show costs 80 pts!`,
      ok: 'Declare',
      cancel: 'Cancel',
      danger: !valid,
    });
    confirmOpen = false;

    if (!ok) return;
    if (!canAct || !view || view.phase !== 'play' || !view.drawn) return;
    selectedUids.clear();
    ctx.act({ t: 'declare', discard: discardItem.card, groups: declGroups });
  };

  const doDrop = () => {
    if (!canAct || !view || view.phase !== 'play') return;
    selectedUids.clear();
    ctx.act({ t: 'drop' });
  };

  const updateBar = () => {
    const v = view;
    if (!v || v.phase === 'over') {
      table.bar.set([]);
      return;
    }
    if (v.phase === 'dealOver') {
      table.bar.set(
        canAct
          ? [{ label: 'Next Deal', primary: true, onClick: () => ctx.act({ t: 'next' }) }]
          : [{ label: 'Next deal soon…', disabled: true, onClick: () => undefined }],
      );
      return;
    }

    const me = activeSeat();
    const hasHand = Array.isArray(v.hands[me]);
    if (!hasHand) {
      table.bar.set([]);
      return;
    }

    const selCount = getSelectedItems().length;
    const cfg = modeConfig(v.mode);
    const dropCost = !v.hasDrawn[me] && !v.drawn ? cfg.firstDrop : cfg.middleDrop;

    const buttons: BarButton[] = [
      { label: 'Group', disabled: selCount === 0, onClick: doGroupSelected },
      { label: 'Sort', onClick: doSort },
      {
        label: 'Discard',
        primary: canAct && v.drawn && selCount === 1,
        disabled: !(canAct && v.drawn && selCount === 1),
        onClick: doDiscard,
      },
      {
        label: 'Declare',
        primary: canAct && v.drawn && selCount === 1,
        disabled: !(canAct && v.drawn && selCount === 1),
        onClick: () => void doDeclare(),
      },
      {
        label: `Drop (${dropCost})`,
        danger: true,
        disabled: !canAct || v.dropped[me] || v.eliminated[me],
        onClick: doDrop,
      },
    ];
    table.bar.set(buttons);
  };

  const moveDraggedCard = (d: DragState, target: DropTarget) => {
    const me = activeSeat();
    const gs = getGroups(me).map((grp) => grp.slice());
    const fromGrp = gs[d.fromGroup];
    if (!fromGrp || d.fromIdx < 0 || d.fromIdx >= fromGrp.length) return;
    const [moved] = fromGrp.splice(d.fromIdx, 1);
    if (!moved) return;

    if (target.newGroup) {
      if (target.groupIdx < 0) gs.unshift([moved]);
      else gs.push([moved]);
    } else {
      const destGrp = gs[target.groupIdx];
      if (!destGrp) {
        gs.push([moved]);
      } else {
        let idx = target.insertIdx;
        if (target.groupIdx === d.fromGroup && idx > d.fromIdx) idx--;
        idx = Math.max(0, Math.min(destGrp.length, idx));
        destGrp.splice(idx, 0, moved);
      }
    }
    setGroups(me, gs);
  };

  const onDown = (e: PointerEvent) => {
    const v = view;
    if (!v || v.phase !== 'play') return;
    const p = table.pc.point(e);
    const me = activeSeat();

    // Check hand cards first (for both selection & dragging, even while waiting).
    if (Array.isArray(v.hands[me])) {
      const idx = hitCard(handHits, p);
      if (idx >= 0) {
        const hit = handHits[idx]!;
        drag = {
          pointerId: e.pointerId,
          startX: p.x,
          startY: p.y,
          curX: p.x,
          curY: p.y,
          item: hit.item,
          fromGroup: hit.groupIdx,
          fromIdx: hit.itemIdx,
          active: false,
        };
        try {
          table.pc.canvas.setPointerCapture(e.pointerId);
        } catch {
          // Ignore in synthetic environments without pointer capture.
        }
        return;
      }
    }

    if (!canAct || v.drawn) return;
    if (inRect(p, deckRect.x, deckRect.y, deckRect.w, deckRect.h) && (v.deck > 0 || v.openCount > 1)) {
      ctx.act({ t: 'drawDeck' });
      return;
    }
    if (inRect(p, openRect.x, openRect.y, openRect.w, openRect.h) && v.open !== null) {
      ctx.act({ t: 'drawOpen' });
    }
  };

  const onMove = (e: PointerEvent) => {
    if (!drag || e.pointerId !== drag.pointerId) return;
    const p = table.pc.point(e);
    drag.curX = p.x;
    drag.curY = p.y;
    if (!drag.active && Math.hypot(p.x - drag.startX, p.y - drag.startY) > 8) {
      drag.active = true;
    }
    if (drag.active) {
      dropTarget = computeDropTarget(p.x, p.y);
      table.pc.redraw();
    }
  };

  const onUp = (e: PointerEvent) => {
    if (!drag || e.pointerId !== drag.pointerId) return;
    const d = drag;
    const target = dropTarget;
    drag = null;
    dropTarget = null;
    try {
      if (table.pc.canvas.hasPointerCapture(e.pointerId)) {
        table.pc.canvas.releasePointerCapture(e.pointerId);
      }
    } catch {
      // Ignore.
    }

    if (d.active && target) {
      moveDraggedCard(d, target);
      ctx.sound('click');
      updateBar();
      table.pc.redraw();
    } else if (!d.active) {
      if (selectedUids.has(d.item.uid)) selectedUids.delete(d.item.uid);
      else selectedUids.add(d.item.uid);
      ctx.sound('click');
      updateBar();
      table.pc.redraw();
    }
  };

  table.pc.canvas.addEventListener('pointerdown', onDown);
  table.pc.canvas.addEventListener('pointermove', onMove);
  table.pc.canvas.addEventListener('pointerup', onUp);
  table.pc.canvas.addEventListener('pointercancel', onUp);

  return {
    update(v, who, act) {
      const isNewDeal = lastDeal !== v.deal;
      if (lastMoves >= 0 && v.moves !== lastMoves && v.last) {
        switch (v.last.kind) {
          case 'dealStart':
            ctx.sound('shuffle');
            break;
          case 'drawDeck':
          case 'drawOpen':
            ctx.sound('deal');
            break;
          case 'discard':
            ctx.sound('flip');
            break;
          case 'declare':
            ctx.sound('claim');
            break;
          case 'invalidDeclare':
          case 'drop':
          case 'timeoutDrop':
            ctx.sound('error');
            break;
          case 'timeout':
            ctx.sound('tick');
            break;
        }
      } else if (lastMoves < 0) {
        ctx.sound('shuffle');
      }

      if (v.turnSeq !== lastTurnSeq) {
        lastTurnSeq = v.turnSeq;
        turnStartPerf = performance.now();
      }

      if (isNewDeal) {
        groupsBySeat.clear();
        selectedUids.clear();
      }

      view = v;
      viewer = who;
      canAct = act;

      const me = activeSeat();
      const myHand = v.hands[me];
      if (Array.isArray(myHand)) {
        reconcileHand(me, myHand, isNewDeal);
        const validUids = new Set(getGroups(me).flatMap((grp) => grp.map((it) => it.uid)));
        for (const id of [...selectedUids]) {
          if (!validUids.has(id)) selectedUids.delete(id);
        }
      } else {
        selectedUids.clear();
      }

      if (v.turnLimitSec > 0 && v.phase === 'play') {
        if (!timerInterval) timerInterval = setInterval(() => table.pc.redraw(), 250);
      } else if (timerInterval) {
        clearInterval(timerInterval);
        timerInterval = null;
      }

      updateBar();
      table.pc.redraw();
      lastMoves = v.moves;
      lastDeal = v.deal;
    },
    destroy() {
      if (timerInterval) clearInterval(timerInterval);
      table.pc.canvas.removeEventListener('pointerdown', onDown);
      table.pc.canvas.removeEventListener('pointermove', onMove);
      table.pc.canvas.removeEventListener('pointerup', onUp);
      table.pc.canvas.removeEventListener('pointercancel', onUp);
      table.destroy();
    },
  };
}
