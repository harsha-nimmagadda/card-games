import { keysFor, Motion } from '../../cards/anim';
import { seatColor } from '../../cards/colors';
import { CardTable, type BarButton, type SliderSpec } from '../../cards/controls';
import type { Card } from '../../cards/deck';
import { cardWidth, fan, row, seatSpots, type Placed, type Pt } from '../../cards/layout';
import { CARD_RATIO, drawCard, drawChips, drawSeatPlate, drawSlot, feltText, formatChips, GOLD, pill } from '../../cards/render';
import type { GameUI, Seat, UICtx } from '../types';
import type { THAction, THSettings, THView } from './engine';

const lerp = (a: number, b: number, t: number) => a + (b - a) * t;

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
    const cw = cardWidth(w, h);
    const portrait = h > w * 1.05;
    const plateScale = Math.max(0.88, Math.min(1, w / 440));
    const chipR = Math.max(7, Math.min(12, Math.round(Math.min(w, h) * 0.02)));

    // Bottom hand geometry (viewer's large hole cards).
    const myCw = Math.round(Math.max(50, Math.min(92, Math.min(w / 5.6, h / 5.2))));
    const myCardH = myCw * CARD_RATIO;
    const handY = h - myCardH / 2 - 10;
    const myPlateY = handY - myCardH / 2 - 26;

    // Community cards geometry.
    const maxBoardW = n >= 4 && w < 520 ? w * 0.66 : w * 0.72;
    const boardGap = Math.max(3, Math.round(cw * 0.08));
    const boardCw = Math.round(Math.max(34, Math.min(80, Math.min(cw * 0.95, (maxBoardW - boardGap * 4) / 5))));
    const boardCardH = boardCw * CARD_RATIO;
    const boardY = n === 4 && portrait ? Math.round(h * 0.47) : Math.round(h * (portrait ? 0.41 : 0.45));
    const potY = Math.round(boardY - boardCardH / 2 - (portrait ? 28 : 34));
    const deckPos: Placed = { x: w / 2, y: potY - 12, angle: 0, w: boardCw * 0.8 };

    // Top info line (Hand & Blinds).
    feltText(g, `Hand ${v.handNum} · Blinds ${v.sb}/${v.bb}`, w / 2, 14, {
      size: Math.max(11, Math.min(13, w * 0.028)),
      color: 'rgba(243,234,211,0.75)',
      weight: 600,
    });

    // Pot display above community cards.
    const prevPotSum = v.pots.reduce((a, p) => a + p.amount, 0);
    const livePotSum = prevPotSum + v.bets.reduce((a, b) => a + b, 0);
    if (prevPotSum > 0) {
      drawChips(g, prevPotSum, w / 2, potY - 6, chipR, { label: false });
    }
    if (livePotSum > 0) {
      const potLabel =
        v.pots.length > 1
          ? `Pots: ${v.pots.map((p) => formatChips(p.amount)).join(' + ')}`
          : `Pot ${formatChips(livePotSum)}`;
      pill(g, potLabel, w / 2, potY + (prevPotSum > 0 ? chipR + 10 : 0), {
        size: Math.max(11, Math.min(13, w * 0.03)),
        fg: GOLD,
        border: 'rgba(232,182,76,0.4)',
      });
    }

    // Winning 5-card set for showdown highlight.
    const winSet = new Set<Card>(v.handResult?.showdown ? v.handResult.winningCards : []);
    const winSeatSet = new Set<Seat>(v.handResult?.winners ?? []);

    // Community cards (5 fixed slots so cards don't jump as turn/river appear).
    const boardPlaces = row(5, w / 2, boardY, boardCw, boardGap);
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
        const target = isWin ? { ...slot, y: slot.y - 4 } : slot;
        const q = motion.at(key, target, now);
        drawCard(g, card, q.x, q.y, q.w, {
          highlight: isWin ? GOLD : null,
          dim: winSet.size > 0 && !isWin,
        });
      }
    }

    // Opponent layout around the upper/side table arc.
    const oppCw = Math.round(Math.max(28, Math.min(54, cw * 0.56)));
    const spotOpts =
      n === 4 && portrait
        ? { rx: 0.36, ry: 0.22, cy: 0.31 }
        : { rx: portrait ? 0.36 : 0.39, ry: portrait ? 0.29 : 0.34, cy: portrait ? 0.36 : 0.42 };
    const spots = seatSpots(n, me, w, h, spotOpts);

    // Draw opponents.
    for (let s = 0; s < n; s++) {
      if (s === me) continue;
      const raw = spots[s]!;
      const padX = Math.min(62, w * 0.16);
      const sp: Pt = {
        x: Math.max(padX, Math.min(w - padX, raw.x)),
        y: Math.max(48, Math.min(myPlateY - 58, raw.y)),
      };

      const isTurn = v.phase === 'play' && v.turn === s;
      const timerRatio = isTurn && v.turnLimit > 0 ? Math.max(0, 1 - (now - turnLocalStart) / (v.turnLimit * 1000)) : undefined;

      // Hole cards for opponent.
      const hc = v.holeCards[s]!;
      const cardCount = typeof hc === 'number' ? hc : hc.length;
      const cardsVisible = Array.isArray(hc);
      const cardOffsetY = raw.side === 'top' ? -oppCw * 0.92 : -oppCw * 0.85;
      if (cardCount > 0 && !v.busted[s]) {
        const oppPlaces = fan(cardCount, sp.x, sp.y + cardOffsetY, oppCw, oppCw * 2.2, { arc: 0.22, maxStep: oppCw * 0.72 });
        oppPlaces.forEach((p, i) => {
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

      // Seat plate.
      const subParts = [formatChips(v.stacks[s]!)];
      if (v.lastAction[s]) subParts.push(v.lastAction[s]!);
      const plate = {
        name: v.names[s] ?? `P${s + 1}`,
        color: seatColor(s),
        sub: subParts.join(' · '),
        active: isTurn || (v.phase !== 'play' && winSeatSet.has(s)),
        out: v.folded[s] || v.busted[s],
        badge: s === v.dealer ? 'D' : undefined,
        timer: timerRatio,
        bot: ctx.players[s]?.kind === 'bot',
      };
      const sz = drawSeatPlate(g, plate, sp.x, sp.y, plateScale);

      // SB / BB mini pill beside plate.
      drawBlindBadge(g, s, v, sp.x - sz.w / 2 + 4, sp.y - sz.h / 2 + 2);

      // Showdown hand name near opponent if revealed.
      const handName = v.handResult?.showdown ? v.handResult.seatHands[s] : null;
      if (handName) {
        pill(g, handName, sp.x, sp.y + sz.h / 2 + 11, {
          size: 11,
          fg: winSeatSet.has(s) ? GOLD : '#e5e7eb',
          border: winSeatSet.has(s) ? GOLD : undefined,
        });
      }

      // Opponent street bet chips towards center.
      if (v.bets[s]! > 0) {
        const bx = lerp(sp.x, w / 2, raw.side === 'top' ? 0.25 : 0.32);
        const by = lerp(sp.y + (raw.side === 'top' ? 28 : 18), boardY, 0.36);
        drawChips(g, v.bets[s]!, bx, by, chipR);
      }
    }

    // Viewer's hole cards at the bottom.
    const myHc = v.holeCards[me];
    const myCards = Array.isArray(myHc) ? myHc : [];
    const myPlaces = fan(myCards.length, w / 2, handY, myCw, Math.min(w - 24, myCw * 2.5), { arc: 0.24, maxStep: myCw * 1.06 });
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

    // Viewer's seat plate above their cards.
    const myTurn = v.phase === 'play' && v.turn === me;
    const myTimer = myTurn && v.turnLimit > 0 ? Math.max(0, 1 - (now - turnLocalStart) / (v.turnLimit * 1000)) : undefined;
    const mySub = [formatChips(v.stacks[me]!)];
    if (v.lastAction[me]) mySub.push(v.lastAction[me]!);
    const myPlateSz = drawSeatPlate(
      g,
      {
        name: v.names[me] ?? 'You',
        color: seatColor(me),
        sub: mySub.join(' · '),
        active: myTurn || (v.phase !== 'play' && winSeatSet.has(me)),
        out: v.folded[me] || v.busted[me],
        badge: me === v.dealer ? 'D' : undefined,
        timer: myTimer,
        bot: ctx.players[me]?.kind === 'bot',
      },
      w / 2,
      myPlateY,
      plateScale,
    );
    drawBlindBadge(g, me, v, w / 2 - myPlateSz.w / 2 + 4, myPlateY - myPlateSz.h / 2 + 2);

    // Viewer's bet chips above viewer's plate.
    if (v.bets[me]! > 0) {
      drawChips(g, v.bets[me]!, w / 2, myPlateY - myPlateSz.h / 2 - 22, chipR);
    }

    // Viewer's showdown hand name (or live best hand hint on flop+).
    if (v.handResult?.showdown && v.handResult.seatHands[me]) {
      pill(g, v.handResult.seatHands[me]!, w / 2, handY - myCardH / 2 + 4, {
        size: 11.5,
        fg: winSeatSet.has(me) ? GOLD : '#f3ead3',
        border: winSeatSet.has(me) ? GOLD : undefined,
      });
    }

    // Showdown / Hand-over result banner below community cards.
    if (v.handResult && (v.phase === 'handOver' || v.phase === 'over')) {
      const main = v.handResult.pots[0];
      const bannerY = boardY + boardCardH / 2 + 24;
      if (main) {
        const who = main.winners.map((s) => v.names[s]).join(' & ');
        const headline = v.handResult.showdown
          ? `${who} won ${formatChips(main.amount)} · ${main.handName}`
          : `${who} won ${formatChips(main.amount)}`;
        pill(g, headline, w / 2, bannerY, {
          size: Math.max(12, Math.min(14, w * 0.032)),
          fg: GOLD,
          bg: 'rgba(5,20,13,0.92)',
          border: GOLD,
        });
        if (v.handResult.pots.length > 1) {
          const sideText = v.handResult.pots
            .slice(1)
            .map((p, idx) => `Side ${idx + 1}: ${p.winners.map((s) => v.names[s]).join(' & ')} (${formatChips(p.amount)})`)
            .join(' · ');
          feltText(g, sideText, w / 2, bannerY + 22, { size: 11.5, color: '#f3ead3' });
        }
      }
    }

    motion.endFrame();
    if (motion.busy(now)) table.pc.animate(motion.remaining(now));
  };

  function drawBlindBadge(g: CanvasRenderingContext2D, s: Seat, v: THView, x: number, y: number) {
    if (v.busted[s]) return;
    const label = s === v.sbSeat ? 'SB' : s === v.bbSeat ? 'BB' : null;
    if (!label) return;
    pill(g, label, x, y, {
      size: 11,
      bg: label === 'BB' ? '#ca8a04' : '#0284c7',
      fg: '#ffffff',
    });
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
