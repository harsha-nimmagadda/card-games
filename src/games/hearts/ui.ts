/**
 * Hearts UI: 4-seat casino table with fanned hand, center trick area, trick sweep to winner,
 * simultaneous 3-card passing with received-card highlight, heart/QS counters, and canvas hand-over panel.
 */
import { keysFor, Motion } from '../../cards/anim';
import { seatColor } from '../../cards/colors';
import { CardTable, type BarButton } from '../../cards/controls';
import { cardLabel, sortHand, suitOf, type Card } from '../../cards/deck';
import { cardWidth, fan, hitCard, inRect, type Placed, type Pt } from '../../cards/layout';
import { CARD_RATIO, CREAM, drawCard, drawSeatPlate, drawSuit, feltText, GOLD, pill, roundRect, UI_FONT } from '../../cards/render';
import type { GameUI, Seat, UICtx } from '../types';
import { legalPlays, passDirection, passTarget, type HeartsAction, type HeartsSettings, type HeartsView, type PassDir } from './engine';

const SWEEP_DELAY_MS = 550;
const RECEIVED_HIGHLIGHT_MS = 4000;
const SKY = '#38bdf8';

function passFromSeat(seat: Seat, dir: PassDir): Seat {
  for (let s = 0; s < 4; s++) {
    if (passTarget(s, dir) === seat) return s;
  }
  return seat;
}

function passLabel(dir: PassDir): string {
  if (dir === 'left') return '← Pass Left';
  if (dir === 'right') return 'Pass Right →';
  if (dir === 'across') return '↑ Pass Across';
  return 'No Pass';
}

export function createUI(ctx: UICtx<HeartsAction, HeartsSettings>): GameUI<HeartsView> {
  let view: HeartsView | null = null;
  let viewer: Seat | null = null;
  let canAct = false;
  let passSelected: Card[] = [];
  let showLastTrick = false;

  let lastMoves = -1;
  let lastHandNum = -1;
  let lastPhase = '';
  let lastTrickLen = 0;
  let lastViewer: Seat | null = null;

  let trickDoneAt = 0;
  let sweepReady = false;
  let sweepTimer: ReturnType<typeof setTimeout> | null = null;

  let receivedHighlightUntil = 0;
  let receivedTimer: ReturnType<typeof setTimeout> | null = null;
  let receivedForHand = -1;
  let receivedForViewer: Seat | null = null;

  const motion = new Motion(300);

  let handHits: (Placed & { card: Card; legal: boolean })[] = [];
  let lastTrickBox: { x: number; y: number; w: number; h: number } | null = null;

  const clearTimers = () => {
    if (sweepTimer) {
      clearTimeout(sweepTimer);
      sweepTimer = null;
    }
    if (receivedTimer) {
      clearTimeout(receivedTimer);
      receivedTimer = null;
    }
  };

  const seatPosFor = (
    k: number,
    w: number,
    cy: number,
    small: number,
    scale: number,
  ): { plate: Pt; fan: Pt } => {
    const edgePad = Math.max(58, w * 0.14);
    if (k === 1) {
      return {
        plate: { x: edgePad, y: cy + 14 * scale },
        fan: { x: edgePad, y: cy - small * 0.85 - 10 * scale },
      };
    }
    if (k === 2) {
      return {
        plate: { x: w / 2, y: 20 + small * 0.72 + 18 * scale },
        fan: { x: w / 2, y: 20 + small * 0.35 },
      };
    }
    // k === 3
    return {
      plate: { x: w - edgePad, y: cy + 14 * scale },
      fan: { x: w - edgePad, y: cy - small * 0.85 - 10 * scale },
    };
  };

  const drawHandOverPanel = (g: CanvasRenderingContext2D, v: HeartsView, w: number, h: number) => {
    const pw = Math.min(w - 20, 380);
    const ph = 228;
    const x = (w - pw) / 2;
    const y = Math.max(18, (h - ph) / 2 - 10);

    g.save();
    roundRect(g, x, y, pw, ph, 14);
    g.fillStyle = 'rgba(5, 24, 15, 0.94)';
    g.fill();
    g.lineWidth = 2;
    g.strokeStyle = GOLD;
    g.stroke();

    const title = v.moonShooter !== null ? 'Shoot the Moon!' : `Hand ${v.handNum + 1} Complete`;
    g.fillStyle = GOLD;
    g.font = `800 17px ${UI_FONT}`;
    g.textAlign = 'center';
    g.textBaseline = 'middle';
    g.fillText(title, w / 2, y + 24);

    if (v.moonShooter !== null) {
      g.fillStyle = CREAM;
      g.font = `600 12px ${UI_FONT}`;
      g.fillText(`${v.names[v.moonShooter]} took all 26 pts · Others +26`, w / 2, y + 46, pw - 24);
    } else {
      g.fillStyle = '#b9c4b5';
      g.font = `500 12px ${UI_FONT}`;
      g.fillText(`Target: ${v.settings.target} pts (lowest wins)`, w / 2, y + 46, pw - 24);
    }

    const colName = x + 30;
    const colHand = x + pw - 96;
    const colTotal = x + pw - 22;
    const hdrY = y + 70;

    g.fillStyle = '#9db3a3';
    g.font = `700 11px ${UI_FONT}`;
    g.textAlign = 'left';
    g.fillText('Player', colName, hdrY);
    g.textAlign = 'right';
    g.fillText('Hand', colHand, hdrY);
    g.fillText('Total', colTotal, hdrY);

    g.strokeStyle = 'rgba(232,182,76,0.28)';
    g.lineWidth = 1;
    g.beginPath();
    g.moveTo(x + 16, hdrY + 11);
    g.lineTo(x + pw - 16, hdrY + 11);
    g.stroke();

    const rowH = 30;
    const bestScore = Math.min(...v.scores);
    for (let s = 0; s < 4; s++) {
      const ry = hdrY + 26 + s * rowH;
      const delta = v.handDelta ? v.handDelta[s]! : 0;
      const isMoon = v.moonShooter === s;
      const isLeader = v.scores[s] === bestScore;

      g.beginPath();
      g.arc(x + 18, ry, 5, 0, Math.PI * 2);
      g.fillStyle = seatColor(s);
      g.fill();

      g.textAlign = 'left';
      g.fillStyle = CREAM;
      g.font = `${isLeader ? 700 : 600} 13px ${UI_FONT}`;
      const label = (v.names[s] ?? `P${s + 1}`) + (v.qsTakenBy === s ? ' ♠Q' : '');
      g.fillText(label, colName, ry, pw - 150);

      g.textAlign = 'right';
      g.fillStyle = isMoon ? '#34d399' : delta >= 13 ? '#fb7185' : delta === 0 ? '#a3e635' : CREAM;
      g.font = `700 13px ${UI_FONT}`;
      g.fillText(`+${delta}`, colHand, ry);

      g.fillStyle = v.scores[s]! >= v.settings.target ? '#fb7185' : GOLD;
      g.font = `700 13px ${UI_FONT}`;
      g.fillText(String(v.scores[s]), colTotal, ry);
    }

    g.fillStyle = '#9db3a3';
    g.font = `500 11.5px ${UI_FONT}`;
    g.textAlign = 'center';
    g.fillText('Tap Next hand or wait a moment…', w / 2, y + ph - 16);
    g.restore();
  };

  const drawLastTrickOverlay = (g: CanvasRenderingContext2D, v: HeartsView, w: number, h: number, cw: number) => {
    if (!v.lastTrick) {
      lastTrickBox = null;
      return;
    }
    const cardW = Math.min(62, Math.max(40, Math.round(cw * 0.84)));
    const gap = Math.max(8, Math.round(cardW * 0.18));
    const pw = Math.min(w - 20, cardW * 4 + gap * 3 + 36);
    const ph = cardW * CARD_RATIO + 82;
    const x = (w - pw) / 2;
    const y = Math.max(16, (h - ph) / 2 - 20);
    lastTrickBox = { x, y, w: pw, h: ph };

    g.save();
    roundRect(g, x, y, pw, ph, 14);
    g.fillStyle = 'rgba(5, 24, 15, 0.94)';
    g.fill();
    g.lineWidth = 2;
    g.strokeStyle = GOLD;
    g.stroke();

    g.fillStyle = GOLD;
    g.font = `700 13px ${UI_FONT}`;
    g.textAlign = 'center';
    g.textBaseline = 'middle';
    g.fillText(`Last Trick · Won by ${v.names[v.lastTrick.winner]}`, w / 2, y + 20, pw - 24);

    const totalW = cardW * 4 + gap * 3;
    const x0 = w / 2 - totalW / 2 + cardW / 2;
    const cardY = y + 36 + (cardW * CARD_RATIO) / 2;
    v.lastTrick.plays.forEach((p, idx) => {
      const cx = x0 + idx * (cardW + gap);
      const isWin = p.seat === v.lastTrick!.winner;
      drawCard(g, p.card, cx, cardY, cardW, { highlight: isWin ? GOLD : null });
      g.fillStyle = isWin ? GOLD : CREAM;
      g.font = `${isWin ? 700 : 500} 11px ${UI_FONT}`;
      g.textAlign = 'center';
      g.fillText(v.names[p.seat] ?? `P${p.seat + 1}`, cx, cardY + (cardW * CARD_RATIO) / 2 + 14, cardW + 6);
    });

    g.fillStyle = '#9db3a3';
    g.font = `500 11px ${UI_FONT}`;
    g.fillText('Tap to close', w / 2, y + ph - 12);
    g.restore();
  };

  const draw = (g: CanvasRenderingContext2D, w: number, h: number, now: number) => {
    const v = view;
    if (!v) return;

    const me = viewer ?? ctx.localSeats[0] ?? 0;
    const cw = cardWidth(w, h, 0.92);
    const small = Math.round(cw * 0.45);
    const tcw = Math.round(cw * 0.82);
    const scale = Math.max(0.88, Math.min(1, w / 420));

    const handY = h - (cw * CARD_RATIO) / 2 - cw * 0.34 - 8;
    const myPlateY = handY - cw * CARD_RATIO * 0.5 - 28 * scale;
    const topPlateBottom = 20 + small * 0.72 + 18 * scale + 22 * scale;
    const cy = Math.max(122, Math.min(h * 0.4, (topPlateBottom + myPlateY - 24 * scale) / 2));

    // Top-left & top-right HUD pills (always >= 11px, clear of top fan)
    const hudSize = Math.max(11, Math.round(11.5 * scale));
    if (v.phase === 'pass') {
      pill(g, passLabel(v.passDir), Math.max(52, w * 0.13), 18, { size: hudSize, border: 'rgba(232,182,76,0.45)' });
      pill(g, `Hand ${v.handNum + 1}`, w - Math.max(46, w * 0.11), 18, { size: hudSize });
    } else if (v.phase !== 'over') {
      pill(g, `Trick ${v.trickNum + 1}/13`, Math.max(52, w * 0.13), 18, { size: hudSize });
      pill(g, v.heartsBroken ? '♥ Broken' : '♥ Safe', w - Math.max(48, w * 0.12), 18, {
        size: hudSize,
        fg: v.heartsBroken ? '#fda4af' : '#b9c4b5',
        border: v.heartsBroken ? 'rgba(251,113,133,0.6)' : undefined,
      });
    }

    // Opponents (seats relative to `me` clockwise: 1=left, 2=top, 3=right)
    const seatGeo: Record<number, { plate: Pt; fan: Pt }> = {
      [me]: { plate: { x: w / 2, y: myPlateY }, fan: { x: w / 2, y: handY } },
    };
    const centerOrigin: Placed = { x: w / 2, y: cy, angle: 0, w: small };

    for (let k = 1; k <= 3; k++) {
      const s = (me + k) % 4;
      const geo = seatPosFor(k, w, cy, small, scale);
      seatGeo[s] = geo;

      const hand = v.hands[s]!;
      const count = typeof hand === 'number' ? hand : hand.length;
      const maxOppSpan = k === 2 ? Math.min(w * 0.34, 150) : Math.min(w * 0.24, 108);
      const places = fan(count, geo.fan.x, geo.fan.y, small, maxOppSpan);
      const keys =
        typeof hand === 'number'
          ? places.map((_, i) => `o:${v.handNum}:${s}:${i}`)
          : keysFor(hand, `o:${v.handNum}:${s}:`);
      places.forEach((p, i) => {
        motion.from(keys[i]!, centerOrigin, lastMoves < 0 ? i * 25 : 0);
        const q = motion.at(keys[i]!, p, now);
        drawCard(g, typeof hand === 'number' ? null : hand[i]!, q.x, q.y, q.w, { angle: q.angle });
      });

      const active =
        v.phase === 'pass'
          ? !v.passReady[s]
          : (v.phase === 'play' || v.phase === 'trickDone') && v.turn === s;
      const qsTag = v.qsTakenBy === s ? ' ♠Q' : '';
      const sub =
        v.phase === 'pass'
          ? `${v.scores[s]} pts · ${v.passReady[s] ? 'Ready' : 'Choosing…'}`
          : `${v.scores[s]} pts · ♥${v.heartsTaken[s]}${qsTag}`;

      drawSeatPlate(
        g,
        {
          name: v.names[s] ?? `P${s + 1}`,
          color: seatColor(s),
          sub,
          active,
          badge: v.qsTakenBy === s ? 'Q♠' : undefined,
          bot: ctx.players[s]?.kind === 'bot',
        },
        geo.plate.x,
        geo.plate.y,
        scale,
      );
    }

    // Center Trick area
    const offX = Math.max(tcw * 0.88, Math.min(64, w * 0.14));
    const offY = Math.max(tcw * 0.72, Math.min(54, h * 0.095));
    const trickSlot = (s: Seat): Placed => {
      const k = (s - me + 4) % 4;
      if (k === 0) return { x: w / 2, y: cy + offY, angle: 0, w: tcw };
      if (k === 1) return { x: w / 2 - offX, y: cy, angle: 0, w: tcw };
      if (k === 2) return { x: w / 2, y: cy - offY, angle: 0, w: tcw };
      return { x: w / 2 + offX, y: cy, angle: 0, w: tcw };
    };

    if (v.phase === 'pass') {
      const myPassed = viewer !== null ? v.myPassed : null;
      if (myPassed && myPassed.length > 0) {
        const places = fan(myPassed.length, w / 2, cy, tcw * 0.9, tcw * 3, { arc: 0.25 });
        places.forEach((p, i) => {
          const c = myPassed[i]!;
          const key = `passed:${v.handNum}:${c}`;
          motion.handoff(`me:${v.handNum}:${c}#0`, key, now);
          const q = motion.at(key, p, now);
          drawCard(g, c, q.x, q.y, q.w, { angle: q.angle, highlight: GOLD });
        });
        feltText(g, `Passed 3 ${v.passDir} · Waiting for others…`, w / 2, cy + (tcw * CARD_RATIO) / 2 + 18, {
          size: Math.max(11.5, Math.round(13 * scale)),
          color: CREAM,
          maxWidth: w * 0.7,
        });
      } else {
        feltText(g, `Choose 3 cards to pass ${v.passDir}`, w / 2, cy, {
          size: Math.max(12, Math.round(14 * scale)),
          color: GOLD,
          maxWidth: w * 0.65,
        });
      }
    } else if (v.trick.length > 0) {
      const isDone = v.phase === 'trickDone';
      const winner = v.turn;
      const sweeping = isDone && sweepReady;
      const winGeo = seatGeo[winner]!;

      v.trick.forEach((play, idx) => {
        const key = `trick:${v.handNum}:${v.trickNum}:${play.seat}:${play.card}`;
        if (play.seat === me) {
          motion.handoff(`me:${v.handNum}:${play.card}#0`, key, now);
        } else {
          const og = seatGeo[play.seat]!;
          motion.from(key, { x: og.fan.x, y: og.fan.y, angle: 0, w: small });
        }
        const target: Placed = sweeping
          ? { x: winGeo.plate.x, y: winGeo.plate.y, angle: 0, w: Math.round(tcw * 0.52) }
          : trickSlot(play.seat);
        const q = motion.at(key, target, now, sweeping ? 360 : 260);
        const isWinnerCard = isDone && play.seat === winner && !sweeping;
        drawCard(g, play.card, q.x, q.y, q.w, {
          angle: q.angle,
          highlight: isWinnerCard ? GOLD : null,
          alpha: sweeping ? Math.max(0.25, 1 - (now - trickDoneAt - SWEEP_DELAY_MS) / 480) : 1,
        });
        if (idx === 0 && !sweeping) {
          // Subtle lead indicator dot
          g.save();
          g.beginPath();
          g.arc(q.x - q.w * 0.32, q.y - (q.w * CARD_RATIO) * 0.42, 3.5, 0, Math.PI * 2);
          g.fillStyle = GOLD;
          g.fill();
          g.restore();
        }
      });

      if (isDone && !sweeping) {
        const pts = v.trick.reduce((a, p) => a + (suitOf(p.card) === 'H' ? 1 : p.card === 'QS' ? 13 : 0), 0);
        const msg = `${v.names[winner]} wins${pts > 0 ? ` (+${pts} pts)` : ''}`;
        pill(g, msg, w / 2, cy + offY + (tcw * CARD_RATIO) / 2 + 18, {
          size: Math.max(11, Math.round(12 * scale)),
          border: GOLD,
          fg: GOLD,
        });
      }
    }

    // My hand (fanned at bottom)
    const mine = v.hands[me];
    const hand = Array.isArray(mine) ? sortHand(mine) : [];
    const showPlayLegality = canAct && (v.phase === 'play' || (v.phase === 'trickDone' && v.turn === me));
    const legalList = showPlayLegality
      ? legalPlays(
          hand,
          v.phase === 'trickDone' ? [] : v.trick,
          v.phase === 'trickDone' ? v.trickNum + 1 : v.trickNum,
          v.heartsBroken,
          v.settings,
        )
      : hand;
    const legalSet = new Set(legalList);

    const showReceived =
      v.phase === 'play' &&
      v.trickNum === 0 &&
      viewer === me &&
      receivedForHand === v.handNum &&
      receivedForViewer === viewer &&
      v.myReceived !== null &&
      now < receivedHighlightUntil;
    const receivedSet = new Set(showReceived && v.myReceived ? v.myReceived : []);

    const places = fan(hand.length, w / 2, handY, cw, w - 18, { arc: 0.55 });
    const keys = keysFor(hand, `me:${v.handNum}:`);
    const passFrom = passFromSeat(me, v.passDir);
    const dealOrigin: Placed = { x: w / 2, y: cy, angle: 0, w: cw * 0.7 };
    const passOrigin: Placed = seatGeo[passFrom]
      ? { x: seatGeo[passFrom]!.fan.x, y: seatGeo[passFrom]!.fan.y, angle: 0, w: small }
      : dealOrigin;

    handHits = [];
    places.forEach((p, i) => {
      const c = hand[i]!;
      const isSelected = v.phase === 'pass' && passSelected.includes(c);
      const isReceived = receivedSet.has(c);
      const isLegal = !showPlayLegality || legalSet.has(c);
      const lift = isSelected ? cw * 0.26 : isReceived && !showPlayLegality ? cw * 0.1 : 0;

      const fromPass = v.phase === 'play' && v.trickNum === 0 && v.myReceived?.includes(c);
      motion.from(keys[i]!, fromPass ? passOrigin : dealOrigin, lastMoves < 0 ? i * 30 : 0);
      const q = motion.at(keys[i]!, { ...p, y: p.y - lift }, now);

      drawCard(g, c, q.x, q.y, q.w, {
        angle: q.angle,
        highlight: isSelected ? GOLD : isReceived ? SKY : null,
        dim: showPlayLegality && !isLegal,
      });
      handHits.push({ ...q, card: c, legal: isLegal });
    });

    // My plate
    const myActive =
      v.phase === 'pass'
        ? !v.passReady[me]
        : (v.phase === 'play' || v.phase === 'trickDone') && v.turn === me;
    const myQs = v.qsTakenBy === me ? ' ♠Q' : '';
    const mySub =
      v.phase === 'pass'
        ? `${v.scores[me]} pts · ${v.passReady[me] ? 'Ready' : 'Pass 3'}`
        : `${v.scores[me]} pts · ♥${v.heartsTaken[me]}${myQs}`;
    drawSeatPlate(
      g,
      {
        name: v.names[me] ?? 'You',
        color: seatColor(me),
        sub: mySub,
        active: myActive && v.phase !== 'over',
        badge: v.qsTakenBy === me ? 'Q♠' : undefined,
        bot: ctx.players[me]?.kind === 'bot',
      },
      w / 2,
      myPlateY,
      scale,
    );

    // Small decorative heart icon near received highlight banner if active
    if (showReceived && v.myReceived) {
      pill(g, `Received: ${v.myReceived.map(cardLabel).join(' ')}`, w / 2, myPlateY - 26 * scale, {
        size: Math.max(11, Math.round(11.5 * scale)),
        fg: SKY,
        border: SKY,
      });
    } else if (v.phase === 'play' && canAct) {
      const hint =
        v.trickNum === 0 && v.trick.length === 0 && legalSet.has('2C')
          ? 'Lead 2♣ to start the hand'
          : 'Tap a card to play';
      feltText(g, hint, w / 2, myPlateY - 25 * scale, {
        size: Math.max(11.5, Math.round(12.5 * scale)),
        color: GOLD,
      });
    }

    // Small hearts indicator legend in bottom-left when hearts are broken? Keep canvas clean; already in top-right pill.
    if (v.phase === 'play' && v.heartsBroken && v.trick.length === 0 && v.turn === me && canAct) {
      drawSuit(g, 'H', w / 2 - 74 * scale, myPlateY - 25 * scale, 11 * scale);
    }

    // Overlays
    if (v.phase === 'handOver') {
      drawHandOverPanel(g, v, w, h);
    } else if (showLastTrick && v.lastTrick) {
      drawLastTrickOverlay(g, v, w, h, cw);
    }

    motion.endFrame();
    if (motion.busy(now)) table.pc.animate(motion.remaining(now));
  };

  const table = new CardTable(ctx.mount, draw);

  const submitPass = () => {
    if (!canAct || !view || view.phase !== 'pass' || passSelected.length !== 3) return;
    ctx.act({ t: 'pass', cards: passSelected.slice() });
    passSelected = [];
    ctx.sound('click');
  };

  const clearPass = () => {
    if (passSelected.length === 0) return;
    passSelected = [];
    ctx.sound('click');
    updateBar();
    table.pc.redraw();
  };

  const updateBar = () => {
    const v = view;
    if (!v || v.phase === 'over') {
      table.bar.set([]);
      return;
    }
    const buttons: BarButton[] = [];

    if (v.phase === 'handOver') {
      if (canAct) {
        const finalHand = Math.max(...v.scores) >= v.settings.target;
        buttons.push({
          label: finalHand ? 'See final results' : 'Next hand',
          primary: true,
          onClick: () => ctx.act({ t: 'next' }),
        });
      }
      table.bar.set(buttons);
      return;
    }

    if (v.phase === 'pass') {
      if (canAct) {
        if (passSelected.length === 3) {
          buttons.push({
            label: `Pass 3 ${v.passDir}`,
            primary: true,
            onClick: submitPass,
          });
        } else {
          const left = 3 - passSelected.length;
          buttons.push({
            label: `Pick ${left} card${left === 1 ? '' : 's'} to pass ${v.passDir}`,
            disabled: true,
            onClick: () => undefined,
          });
        }
        if (passSelected.length > 0) {
          buttons.push({ label: 'Clear', onClick: clearPass });
        }
      } else {
        buttons.push({
          label: `Waiting for others to pass (${passDirection(v.handNum)})…`,
          disabled: true,
          onClick: () => undefined,
        });
      }
      table.bar.set(buttons);
      return;
    }

    // play / trickDone
    if (canAct) {
      const me = viewer ?? 0;
      const mine = v.hands[me];
      const hand = Array.isArray(mine) ? mine : [];
      if (v.phase === 'play' && v.trickNum === 0 && v.trick.length === 0 && hand.includes('2C')) {
        buttons.push({
          label: 'Lead 2♣',
          primary: true,
          onClick: () => {
            if (canAct) ctx.act({ t: 'play', card: '2C' });
          },
        });
      } else {
        buttons.push({
          label: 'Tap a card to play',
          disabled: true,
          onClick: () => undefined,
        });
      }
    }
    if (v.lastTrick) {
      buttons.push({
        label: showLastTrick ? 'Hide last trick' : 'Last trick',
        onClick: () => {
          showLastTrick = !showLastTrick;
          ctx.sound('click');
          updateBar();
          table.pc.redraw();
        },
      });
    }
    table.bar.set(buttons);
  };

  const onDown = (e: PointerEvent) => {
    const v = view;
    if (!v) return;
    const p = table.pc.point(e);

    if (showLastTrick && lastTrickBox) {
      if (inRect(p, lastTrickBox.x, lastTrickBox.y, lastTrickBox.w, lastTrickBox.h)) {
        showLastTrick = false;
        ctx.sound('click');
        updateBar();
        table.pc.redraw();
        return;
      }
    }

    if (!canAct) return;
    const idx = hitCard(handHits, p);
    if (idx < 0) return;
    const hit = handHits[idx]!;

    if (v.phase === 'pass') {
      const pos = passSelected.indexOf(hit.card);
      if (pos >= 0) {
        passSelected.splice(pos, 1);
        ctx.sound('click');
      } else if (passSelected.length < 3) {
        passSelected.push(hit.card);
        ctx.sound('click');
      } else {
        ctx.sound('error');
      }
      updateBar();
      table.pc.redraw();
      return;
    }

    if (v.phase === 'play' || (v.phase === 'trickDone' && v.turn === viewer)) {
      if (!hit.legal) {
        ctx.sound('error');
        return;
      }
      ctx.act({ t: 'play', card: hit.card });
    }
  };

  table.pc.canvas.addEventListener('pointerdown', onDown);

  return {
    update(v, who, act) {
      const me = who ?? ctx.localSeats[0] ?? 0;

      // Sound effects based on transitions
      if (lastMoves < 0) {
        ctx.sound('shuffle');
      } else if (v.handNum !== lastHandNum) {
        ctx.sound('deal');
      } else if (v.phase === 'play' && lastPhase === 'pass') {
        ctx.sound('deal');
      } else if (v.phase === 'handOver' && lastPhase !== 'handOver') {
        if (v.moonShooter !== null) {
          ctx.sound(v.moonShooter === who ? 'win' : 'lose');
        } else {
          ctx.sound('claim');
        }
      } else if (v.phase === 'trickDone' && lastPhase !== 'trickDone') {
        const pts = v.trick.reduce((a, p) => a + (suitOf(p.card) === 'H' ? 1 : p.card === 'QS' ? 13 : 0), 0);
        if (v.turn === who && pts > 0) ctx.sound('lose');
        else if (v.turn === who) ctx.sound('claim');
        else ctx.sound('flip');
      } else if (v.trick.length > lastTrickLen && v.moves !== lastMoves) {
        ctx.sound('flip');
      }

      // Reset pass selection when hand, phase, or viewer changes
      if (v.handNum !== lastHandNum || v.phase !== 'pass' || who !== lastViewer || !act) {
        passSelected = [];
      }
      if (v.phase === 'handOver' || v.phase === 'over' || v.handNum !== lastHandNum) {
        showLastTrick = false;
      }

      // Filter passSelected against current hand just in case
      const mine = who !== null ? v.hands[who] : null;
      if (Array.isArray(mine)) {
        passSelected = passSelected.filter((c) => mine.includes(c));
      } else {
        passSelected = [];
      }

      // Received cards brief highlight (on entering trick 0 after a pass)
      if (
        v.phase === 'play' &&
        v.trickNum === 0 &&
        who !== null &&
        v.myReceived &&
        v.myReceived.length === 3 &&
        v.trick.length === 0 &&
        (receivedForHand !== v.handNum || receivedForViewer !== who)
      ) {
        receivedForHand = v.handNum;
        receivedForViewer = who;
        receivedHighlightUntil = performance.now() + RECEIVED_HIGHLIGHT_MS;
        if (receivedTimer) clearTimeout(receivedTimer);
        receivedTimer = setTimeout(() => {
          table.pc.redraw();
        }, RECEIVED_HIGHLIGHT_MS + 30);
        table.pc.animate(350);
      }
      if (v.trick.length > 0 || v.trickNum > 0 || v.phase !== 'play') {
        if (v.trick.length > 0 && performance.now() < receivedHighlightUntil) {
          receivedHighlightUntil = 0;
        }
      }

      // TrickDone two-stage sweep timer
      if (v.phase === 'trickDone' && (lastPhase !== 'trickDone' || v.moves !== lastMoves)) {
        trickDoneAt = performance.now();
        sweepReady = false;
        if (sweepTimer) clearTimeout(sweepTimer);
        sweepTimer = setTimeout(() => {
          sweepReady = true;
          table.pc.animate(420);
          table.pc.redraw();
        }, SWEEP_DELAY_MS);
      } else if (v.phase !== 'trickDone') {
        sweepReady = false;
        if (sweepTimer) {
          clearTimeout(sweepTimer);
          sweepTimer = null;
        }
      }

      view = v;
      viewer = who;
      canAct = act;
      lastMoves = v.moves;
      lastHandNum = v.handNum;
      lastPhase = v.phase;
      lastTrickLen = v.trick.length;
      lastViewer = who;

      // Ensure seat spot reference stays warm
      void me;
      updateBar();
      table.pc.redraw();
    },
    destroy() {
      clearTimers();
      table.pc.canvas.removeEventListener('pointerdown', onDown);
      table.destroy();
    },
  };
}
