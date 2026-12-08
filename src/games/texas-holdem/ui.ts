import { keysFor, Motion } from '../../cards/anim';
import { seatColor } from '../../cards/colors';
import { CardTable, type BarButton, type SliderSpec } from '../../cards/controls';
import type { Card } from '../../cards/deck';
import { cardWidth, fan, row, type Placed } from '../../cards/layout';
import { CARD_RATIO, drawCard, drawChips, drawSeatPlate, drawSlot, feltText, formatChips, GOLD, pill, UI_FONT } from '../../cards/render';
import type { GameUI, Seat, UICtx } from '../types';
import type { THAction, THSettings, THView } from './engine';

// ------------------------------------------------------------------ layout (pure maths, unit-testable)

export interface Rect {
  x: number;
  y: number;
  w: number;
  h: number;
}
export interface OppSlot {
  seat: Seat;
  /** Hole-card fan centre / width / rect, plate centre + rect, blind-badge centre, bet-chip stack centre + rect. */
  cardsCx: number;
  cardsCy: number;
  cards: Rect;
  plate: Rect;
  plateCx: number;
  plateCy: number;
  badge: Rect;
  chipsCx: number;
  chipsCy: number;
  chips: Rect;
}
export interface THLayout {
  M: number;
  info: Rect;
  opp: OppSlot[];
  oppCw: number;
  chipR: number;
  plateScale: number;
  pot: Rect;
  potCy: number;
  board: Rect;
  boardCy: number;
  boardCw: number;
  boardGap: number;
  banner: Rect;
  bannerTop: number;
  myCw: number;
  hand: Rect;
  handCy: number;
  myPlate: Rect;
  myPlateCy: number;
  myBadge: Rect;
  myChipsCx: number;
  myChipsCy: number;
  myChips: Rect;
  k: number;
  fits: boolean;
}
export type TextW = (text: string, size: number, weight: number) => number;

const clamp = (v: number, lo: number, hi: number) => Math.max(lo, Math.min(hi, v));
const MARGIN = 8;
const POT_H = 28;
const BANNER_H = 34;
const GAP = 6;

/** Mirrors drawSeatPlate's sizing. */
export function plateSize(name: string, sub: string, scale: number, tw: TextW): { w: number; h: number } {
  const fs = 12.5 * scale;
  const nameW = Math.min(tw(name, fs, 700), 110 * scale);
  const subW = sub ? tw(sub, fs * 0.9, 500) : 0;
  return { w: Math.max(nameW, subW) + 26 * scale + 22 * scale, h: (sub ? 40 : 30) * scale };
}

/**
 * Zoned vertical layout: top = opponents (cards, then plate), middle = pot / board / result banner, bottom = my plate then my hand.
 * Everything is shrunk (k < 1) until the middle zone is big enough for pot + board + banner.
 */
export function computeLayout(w: number, h: number, n: number, me: Seat, names: string[], subs: string[], tw: TextW): THLayout {
  let last!: THLayout;
  for (let k = 1; k >= 0.5; k -= 0.04) {
    last = attempt(w, h, n, me, names, subs, tw, k);
    if (last.fits) return last;
  }
  return last;
}

function attempt(w: number, h: number, n: number, me: Seat, names: string[], subs: string[], tw: TextW, k: number): THLayout {
  const M = MARGIN;
  const landscape = w > h;
  const cw = cardWidth(w, h);
  const chipR = Math.max(7, Math.min(12, Math.round(Math.min(w, h) * 0.02)));
  const m = n - 1;

  // ---- sizes shared by both zones
  const oppBase = m <= 2 ? Math.min(64, cw * 0.9) : Math.min(54, cw * 0.6);
  const oppCw = Math.round(Math.max(26, oppBase * k));
  const oppCardH = oppCw * CARD_RATIO;
  const cardsRowH = oppCardH + 4;
  const oR = Math.max(6, Math.round(chipR * 0.75));
  const oChipsW = Math.max(4.2 * oR + 2, 38);
  const sideW = Math.max(oChipsW, 30) + 6;
  const cardsW = oppCw + oppCw * 0.62;
  const opps: Seat[] = [];
  for (let i = 1; i < n; i++) opps.push((me + i) % n);
  // Plate scale: shrink plates a little when that saves a whole row of opponents.
  const psBase = clamp(w / 440, 0.88, 1);
  const rowsAt = (sc: number) => {
    let uw = 0;
    for (const s of opps) uw = Math.max(uw, plateSize(names[s] ?? `P${s + 1}`, subs[s] ?? '', sc, tw).w, cardsW + 2 * sideW);
    uw += 6;
    const pr = Math.max(1, Math.floor((w - 2 * M) / uw));
    return Math.max(1, Math.ceil(m / pr));
  };
  let ps = psBase;
  let bestRows = rowsAt(ps);
  for (const f of [0.92, 0.85, 0.78]) {
    const r = rowsAt(psBase * f);
    if (r < bestRows) {
      bestRows = r;
      ps = psBase * f;
    }
  }
  const plateH = 40 * ps;
  const rows = bestRows;
  const perRow = Math.ceil(m / rows);
  const unitH = cardsRowH + 6 + plateH;

  // ---- bottom zone: my hand, plate above it
  const myCw = Math.round(Math.max(40, clamp(Math.min(w / 4.4, h / (landscape ? 6.2 : 4.6)), 50, 100) * k));
  const myCardH = myCw * CARD_RATIO;
  const arcDrop = 0.14 * myCw * 0.5 + 2;
  const handCy = h - M - arcDrop - myCardH / 2;
  const handTop = handCy - myCardH / 2 - 6; // winners lift 6
  const handW = Math.min(w - 2 * M, myCw + myCw * 1.06);
  const hand: Rect = { x: w / 2 - handW / 2, y: handTop, w: handW, h: h - M - handTop };
  const myPlateSz = plateSize(names[me] ?? 'You', subs[me] ?? '', ps, tw);
  const myPlateCy = handTop - 3 - myPlateSz.h / 2;
  const myPlate: Rect = { x: w / 2 - myPlateSz.w / 2, y: myPlateCy - myPlateSz.h / 2, w: myPlateSz.w, h: myPlateSz.h };
  const midBottom = myPlate.y - 6 - 4; // room for the dealer badge sticking out of the plate
  const myBadge: Rect = { x: myPlate.x - 30, y: myPlateCy - 9, w: 26, h: 18 };
  const chipsR = Math.max(6, Math.round(chipR * 0.85));
  const chipsW = Math.max(4.2 * chipsR + 2, 40);
  const myChipsCx = myPlate.x + myPlate.w + 14 + chipsW / 2;
  const myChipsCy = myPlateCy - chipsR * 0.7;
  const myChips: Rect = { x: myChipsCx - chipsW / 2, y: myPlateCy - plateH / 2, w: chipsW, h: plateH };

  // ---- top zone: opponents in rows (cards row, plate under it)
  const per = perRow;
  const top0 = 24;
  const opp: OppSlot[] = [];
  opps.forEach((s, idx) => {
    const row = Math.floor(idx / per);
    const inRow = Math.min(per, m - row * per);
    const col = idx - row * per;
    const cell = (w - 2 * M) / inRow;
    const cx = M + cell * (col + 0.5);
    const rowTop = top0 + row * (unitH + 4);
    const cardsCy = rowTop + cardsRowH / 2;
    const plateSz = plateSize(names[s] ?? `P${s + 1}`, subs[s] ?? '', ps, tw);
    const plateCy = rowTop + cardsRowH + 6 + plateH / 2;
    const chipsCx = cx + cardsW / 2 + 6 + oChipsW / 2;
    opp.push({
      seat: s,
      cardsCx: cx,
      cardsCy,
      cards: { x: cx - cardsW / 2, y: rowTop, w: cardsW, h: cardsRowH },
      plate: { x: cx - plateSz.w / 2, y: plateCy - plateSz.h / 2, w: plateSz.w, h: plateSz.h },
      plateCx: cx,
      plateCy,
      badge: { x: cx - cardsW / 2 - 6 - 26, y: cardsCy - 9, w: 26, h: 18 },
      chipsCx,
      chipsCy: cardsCy - 5,
      chips: { x: chipsCx - oChipsW / 2, y: rowTop, w: oChipsW, h: cardsRowH },
    });
  });
  const topBottom = top0 + rows * unitH + (rows - 1) * 4;

  // ---- middle zone: pot, board, banner
  const boardGap = Math.max(3, Math.round(cw * 0.08));
  const bw = (w - 2 * M - 4 * boardGap) / 5;
  const boardCw = Math.round(Math.max(32, Math.min(80, bw, cw * 1.2) * k));
  const boardH = boardCw * CARD_RATIO;
  const need = POT_H + GAP + boardH + GAP + BANNER_H;
  const midTop = topBottom + 6;
  const midH = midBottom - midTop;
  const start = midTop + Math.max(0, (midH - need) / 2);
  const potCy = start + POT_H / 2;
  const boardCy = start + POT_H + GAP + boardH / 2;
  const boardW = 5 * boardCw + 4 * boardGap;
  const bannerTop = start + POT_H + GAP + boardH + GAP;
  return {
    M,
    info: { x: w / 2 - 90, y: 6, w: 180, h: 16 },
    opp,
    oppCw,
    chipR,
    plateScale: ps,
    pot: { x: w / 2 - 70, y: start, w: 140, h: POT_H },
    potCy,
    board: { x: w / 2 - boardW / 2, y: boardCy - boardH / 2, w: boardW, h: boardH },
    boardCy,
    boardCw,
    boardGap,
    banner: { x: M, y: bannerTop, w: w - 2 * M, h: BANNER_H },
    bannerTop,
    myCw,
    hand,
    handCy,
    myPlate,
    myPlateCy,
    myBadge,
    myChipsCx,
    myChipsCy,
    myChips,
    k,
    fits: midH >= need && boardCw >= 32,
  };
}

const fitSize = (text: string, size: number, maxW: number) => Math.max(9, Math.min(size, (maxW - size * 1.1) / (text.length * 0.6)));

export function createUI(ctx: UICtx<THAction, THSettings>): GameUI<THView> {
  let view: THView | null = null;
  let viewer: Seat | null = null;
  let canAct = false;
  let prevView: THView | null = null;
  let lastHandNum = -1;
  let lastTurnSeq = -1;
  let turnLocalStart = 0;
  let raiseVal = 0;
  let timerId: ReturnType<typeof setInterval> | null = null;

  const motion = new Motion(300);

  const syncTimer = () => {
    const need = !!(view && view.phase === 'play' && view.turnLimit > 0);
    if (need && !timerId) {
      timerId = setInterval(() => table.pc.redraw(), 200);
    } else if (!need && timerId) {
      clearInterval(timerId);
      timerId = null;
    }
  };

  const draw = (g: CanvasRenderingContext2D, w: number, h: number, now: number) => {
    const v = view;
    if (!v) return;

    const n = v.names.length;
    const me = viewer ?? ctx.localSeats[0] ?? 0;
    const winSet = new Set<Card>(v.handResult?.showdown ? v.handResult.winningCards : []);
    const winSeatSet = new Set<Seat>(v.handResult?.winners ?? []);

    // Plate subtitle: stack, then the showdown hand name or the last action.
    const subs = v.names.map((_, s) => {
      const parts = [formatChips(v.stacks[s]!)];
      const extra = (v.handResult?.showdown ? v.handResult.seatHands[s] : null) ?? v.lastAction[s];
      if (extra) parts.push(extra);
      return parts.join(' · ');
    });
    const tw: TextW = (text, size, weight) => {
      g.font = `${weight} ${size}px ${UI_FONT}`;
      return g.measureText(text).width;
    };
    const L = computeLayout(w, h, n, me, v.names, subs, tw);
    const { chipR, plateScale } = L;
    const deckPos: Placed = { x: w / 2, y: L.potCy, angle: 0, w: L.boardCw * 0.8 };
    const plateOf = (s: Seat, isTurn: boolean) => ({
      name: v.names[s] ?? `P${s + 1}`,
      color: seatColor(s),
      sub: subs[s]!,
      active: isTurn || (v.phase !== 'play' && winSeatSet.has(s)),
      out: v.folded[s] || v.busted[s],
      badge: s === v.dealer ? 'D' : undefined,
      timer: isTurn && v.turnLimit > 0 ? Math.max(0, 1 - (now - turnLocalStart) / (v.turnLimit * 1000)) : undefined,
      bot: ctx.players[s]?.kind === 'bot',
    });

    // Top info line (Hand & Blinds).
    feltText(g, `Hand ${v.handNum} · Blinds ${v.sb}/${v.bb}`, w / 2, 14, {
      size: Math.max(11, Math.min(13, w * 0.028)),
      color: 'rgba(243,234,211,0.75)',
      weight: 600,
    });

    // Opponents: cards (+ blind badge left, bet chips right), plate underneath.
    for (const o of L.opp) {
      const s = o.seat;
      const isTurn = v.phase === 'play' && v.turn === s;
      const hc = v.holeCards[s]!;
      const cardCount = typeof hc === 'number' ? hc : hc.length;
      const cardsVisible = Array.isArray(hc);
      if (cardCount > 0 && !v.busted[s]) {
        const places = fan(cardCount, o.cardsCx, o.cardsCy, L.oppCw, o.cards.w, { arc: 0.12, maxStep: L.oppCw * 0.62 });
        places.forEach((p, i) => {
          const key = `opp:${s}:${i}`;
          motion.from(key, deckPos, i * 60);
          const card = cardsVisible ? hc[i]! : null;
          const isWin = card !== null && winSet.has(card);
          const q = motion.at(key, isWin ? { ...p, y: p.y - 3 } : p, now);
          drawCard(g, card, q.x, q.y, q.w, {
            angle: q.angle,
            dim: v.folded[s] || (winSet.size > 0 && card !== null && !isWin),
            alpha: v.folded[s] ? 0.45 : 1,
            highlight: isWin ? GOLD : null,
          });
        });
      }
      drawSeatPlate(g, plateOf(s, isTurn), o.plateCx, o.plateCy, plateScale);
      drawBlindBadge(g, s, v, o.badge.x + o.badge.w / 2, o.badge.y + o.badge.h / 2);
      if (v.bets[s]! > 0) drawChips(g, v.bets[s]!, o.chipsCx, o.chipsCy, Math.max(6, Math.round(chipR * 0.75)));
    }

    // Pot (collected chips left of the label).
    const prevPotSum = v.pots.reduce((a, p) => a + p.amount, 0);
    const livePotSum = prevPotSum + v.bets.reduce((a, b) => a + b, 0);
    if (livePotSum > 0) {
      const potLabel = v.pots.length > 1 ? `Pots: ${v.pots.map((p) => formatChips(p.amount)).join(' + ')}` : `Pot ${formatChips(livePotSum)}`;
      const size = fitSize(potLabel, Math.max(11, Math.min(13, w * 0.03)), w - 2 * L.M - 50);
      const sz = pill(g, potLabel, w / 2, L.potCy, { size, fg: GOLD, border: 'rgba(232,182,76,0.4)' });
      if (prevPotSum > 0) drawChips(g, prevPotSum, w / 2 - sz.w / 2 - chipR - 6, L.potCy + 2, Math.round(chipR * 0.8), { label: false });
    }

    // Community cards (5 fixed slots so cards don't jump as turn/river appear).
    const boardPlaces = row(5, w / 2, L.boardCy, L.boardCw, L.boardGap);
    const commKeys = keysFor(v.community, 'board:');
    for (let i = 0; i < 5; i++) {
      const slot = boardPlaces[i]!;
      const card = v.community[i];
      if (!card) {
        drawSlot(g, slot.x, slot.y, slot.w);
      } else {
        const key = commKeys[i]!;
        motion.from(key, deckPos, i < 3 ? i * 70 : 0);
        const isWin = winSet.has(card);
        const q = motion.at(key, isWin ? { ...slot, y: slot.y - 4 } : slot, now);
        drawCard(g, card, q.x, q.y, q.w, { highlight: isWin ? GOLD : null, dim: winSet.size > 0 && !isWin });
      }
    }

    // Result banner under the board.
    if (v.handResult && (v.phase === 'handOver' || v.phase === 'over')) {
      const main = v.handResult.pots[0];
      if (main) {
        const who = main.winners.map((s) => v.names[s]).join(' & ');
        const headline = v.handResult.showdown ? `${who} won ${formatChips(main.amount)} · ${main.handName}` : `${who} won ${formatChips(main.amount)}`;
        pill(g, headline, w / 2, L.bannerTop + 12, {
          size: fitSize(headline, Math.max(12, Math.min(14, w * 0.032)), w - 2 * L.M),
          fg: GOLD,
          bg: 'rgba(5,20,13,0.92)',
          border: GOLD,
        });
        if (v.handResult.pots.length > 1) {
          const sideText = v.handResult.pots
            .slice(1)
            .map((p, idx) => `Side ${idx + 1}: ${p.winners.map((s) => v.names[s]).join(' & ')} (${formatChips(p.amount)})`)
            .join(' · ');
          feltText(g, sideText, w / 2, L.bannerTop + 29, { size: Math.max(9, fitSize(sideText, 11, w - 2 * L.M) - 1), color: '#f3ead3' });
        }
      }
    }

    // My hole cards at the bottom, then my plate above them.
    const myHc = v.holeCards[me];
    const myCards = Array.isArray(myHc) ? myHc : [];
    const myPlaces = fan(myCards.length, w / 2, L.handCy, L.myCw, L.hand.w, { arc: 0.14, maxStep: L.myCw * 1.06 });
    const myKeys = keysFor(myCards, 'me:');
    myPlaces.forEach((p, i) => {
      const c = myCards[i]!;
      const isWin = winSet.has(c);
      motion.from(myKeys[i]!, deckPos, i * 90);
      const q = motion.at(myKeys[i]!, isWin ? { ...p, y: p.y - 6 } : p, now);
      drawCard(g, c, q.x, q.y, q.w, {
        angle: q.angle,
        dim: v.folded[me] || (winSet.size > 0 && !isWin),
        alpha: v.folded[me] ? 0.5 : 1,
        highlight: isWin ? GOLD : null,
      });
    });
    drawSeatPlate(g, plateOf(me, v.phase === 'play' && v.turn === me), w / 2, L.myPlateCy, plateScale);
    drawBlindBadge(g, me, v, L.myBadge.x + L.myBadge.w / 2, L.myBadge.y + L.myBadge.h / 2);
    if (v.bets[me]! > 0) drawChips(g, v.bets[me]!, L.myChipsCx, L.myChipsCy, Math.max(6, Math.round(chipR * 0.85)));

    motion.endFrame();
    if (motion.busy(now)) table.pc.animate(motion.remaining(now));
  };

  function drawBlindBadge(g: CanvasRenderingContext2D, s: Seat, v: THView, x: number, y: number) {
    if (v.busted[s]) return;
    const label = s === v.sbSeat ? 'SB' : s === v.bbSeat ? 'BB' : null;
    if (!label) return;
    pill(g, label, x, y, { size: 11, bg: label === 'BB' ? '#ca8a04' : '#0284c7', fg: '#ffffff' });
  }

  const table = new CardTable(ctx.mount, draw);

  const setSliderValue = (val: number) => {
    const clamped = view ? Math.max(view.minRaiseTo, Math.min(view.maxRaiseTo, Math.round(val))) : val;
    raiseVal = clamped;
    const inp = table.bar.el.querySelector<HTMLInputElement>('input[type="range"]');
    if (inp) {
      inp.value = String(clamped);
      inp.dispatchEvent(new Event('input'));
    }
  };

  const updateBar = () => {
    const v = view;
    if (!v || !canAct || v.phase === 'over') return table.bar.set([]);

    if (v.phase === 'handOver') {
      return table.bar.set([
        {
          label: 'Next Hand',
          primary: true,
          onClick: () => ctx.act({ t: 'next' }),
        },
      ]);
    }

    const me = viewer ?? 0;
    const totalPot = v.pots.reduce((a, p) => a + p.amount, 0) + v.bets.reduce((a, b) => a + b, 0);
    const highBet = Math.max(...v.bets);
    const callIsAllIn = v.toCall > 0 && v.toCall >= v.stacks[me]!;

    const buttons: BarButton[] = [
      {
        label: 'Fold',
        danger: true,
        hint: 'F',
        onClick: () => ctx.act({ t: 'fold' }),
      },
      v.toCall === 0
        ? {
            label: 'Check',
            primary: !v.canRaise,
            hint: 'C',
            onClick: () => ctx.act({ t: 'check' }),
          }
        : {
            label: callIsAllIn ? `All-in ${formatChips(v.toCall)}` : `Call ${formatChips(v.toCall)}`,
            primary: true,
            hint: 'C',
            onClick: () => ctx.act({ t: 'call' }),
          },
    ];

    let slider: SliderSpec | null = null;
    if (v.canRaise) {
      if (v.minRaiseTo >= v.maxRaiseTo) {
        buttons.push({
          label: `All-in ${formatChips(v.maxRaiseTo)}`,
          primary: true,
          hint: 'R',
          onClick: () => ctx.act({ t: 'raise', to: v.maxRaiseTo }),
        });
      } else {
        raiseVal = Math.max(v.minRaiseTo, Math.min(v.maxRaiseTo, raiseVal || v.minRaiseTo));
        const isBet = highBet === 0;
        const halfPotTo = highBet + Math.round(0.5 * (totalPot + v.toCall));
        const potTo = highBet + totalPot + v.toCall;

        buttons.push(
          {
            label: isBet ? 'Bet' : 'Raise',
            primary: v.toCall === 0,
            hint: 'R',
            onClick: () => ctx.act({ t: 'raise', to: raiseVal }),
          },
          {
            label: '½ Pot',
            onClick: () => setSliderValue(halfPotTo),
          },
          {
            label: 'Pot',
            onClick: () => setSliderValue(potTo),
          },
          {
            label: 'All-in',
            onClick: () => setSliderValue(v.maxRaiseTo),
          },
        );

        slider = {
          min: v.minRaiseTo,
          max: v.maxRaiseTo,
          step: 1,
          value: raiseVal,
          format: (val) => `${isBet ? 'Bet' : 'Raise to'} ${formatChips(val)}${val >= v.maxRaiseTo ? ' (All-in)' : ''}`,
          onChange: (val) => {
            raiseVal = val;
          },
        };
      }
    }

    table.bar.set(buttons, slider);
  };

  const onKey = (e: KeyboardEvent) => {
    if (!canAct || !view) return;
    const tag = (e.target as HTMLElement | null)?.tagName;
    if (tag === 'INPUT' || tag === 'TEXTAREA') return;
    const k = e.key.toLowerCase();
    if (view.phase === 'handOver') {
      if (k === ' ' || k === 'enter' || k === 'n') {
        e.preventDefault();
        ctx.act({ t: 'next' });
      }
      return;
    }
    if (view.phase !== 'play') return;
    if (k === 'f') {
      e.preventDefault();
      ctx.act({ t: 'fold' });
    } else if (k === 'c') {
      e.preventDefault();
      ctx.act(view.toCall === 0 ? { t: 'check' } : { t: 'call' });
    } else if (k === 'r' && view.canRaise) {
      e.preventDefault();
      ctx.act({ t: 'raise', to: raiseVal || view.minRaiseTo });
    }
  };
  window.addEventListener('keydown', onKey);

  return {
    update(v, who, act) {
      // Trigger sounds for state transitions.
      if (!prevView) {
        ctx.sound('shuffle');
      } else if (v.handNum !== prevView.handNum) {
        ctx.sound('deal');
      } else if (v.community.length > prevView.community.length) {
        ctx.sound('flip');
      } else if (v.phase === 'handOver' && prevView.phase === 'play') {
        const me = who ?? ctx.localSeats[0] ?? 0;
        const won = v.handResult?.winners.includes(me);
        if (won) ctx.sound('win');
        else if (v.handResult?.showdown && !v.folded[me]) ctx.sound('lose');
        else ctx.sound('chips');
      } else if (v.moves !== prevView.moves && v.phase === 'play') {
        const prevTot = prevView.totalBets.reduce((a, b) => a + b, 0);
        const curTot = v.totalBets.reduce((a, b) => a + b, 0);
        if (curTot > prevTot) {
          const prevHigh = Math.max(...prevView.bets);
          const curHigh = Math.max(...v.bets);
          ctx.sound(curHigh > prevHigh ? 'chips' : 'chip');
        } else if (v.folded.some((f, i) => f && !prevView!.folded[i])) {
          ctx.sound('deal');
        } else {
          ctx.sound('knock');
        }
      }

      if (v.handNum !== lastHandNum || v.turnSeq !== lastTurnSeq) {
        lastHandNum = v.handNum;
        lastTurnSeq = v.turnSeq;
        turnLocalStart = performance.now();
        raiseVal = v.minRaiseTo;
      }

      prevView = v;
      view = v;
      viewer = who;
      canAct = act;
      syncTimer();
      updateBar();
      table.pc.redraw();
    },
    destroy() {
      if (timerId) {
        clearInterval(timerId);
        timerId = null;
      }
      window.removeEventListener('keydown', onKey);
      table.destroy();
    },
  };
}
