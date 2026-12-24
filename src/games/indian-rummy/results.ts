/** The end of a deal (over the table) and the end of the match (in the results dialog), written on railway tickets. */
import { cardLabel, type Card } from '../../cards/deck';
import { seatColor } from '../../cards/colors';
import { CARD_RATIO } from '../../cards/render';
import { h } from '../../ui/dom';
import type { ResultsCtx, Seat } from '../types';
import { drawFace } from './art';
import { modeConfig, wildName, type DealRecord, type DealSeatInfo, type IRView } from './engine';
import { classifyGroup, isWildJoker } from './melds';

export interface SeatStats {
  dealsWon: number;
  /** Fewest turns to a valid declaration, or null. */
  fastest: number | null;
  saved: number;
}

export function seatStats(history: readonly DealRecord[], n: number): SeatStats[] {
  return Array.from({ length: n }, (_, s) => {
    const won = history.filter((d) => d.winner === s);
    const declared = won.filter((d) => d.declared).map((d) => d.turns);
    return {
      dealsWon: won.length,
      fastest: declared.length ? Math.min(...declared) : null,
      saved: history.reduce((a, d) => a + (d.saved[s] ?? 0), 0),
    };
  });
}

const KIND = { pure: 'Pure run', sequence: 'Run', set: 'Set', invalid: 'Loose' } as const;

/** A row of small cards, wrapping by group. */
function cardStrip(groups: readonly { cards: readonly Card[]; loose: boolean }[], wildRank: string): HTMLElement {
  const cw = 30;
  const ch = Math.ceil(cw * CARD_RATIO);
  const step = 15;
  const dpr = Math.min(2, window.devicePixelRatio || 1);
  return h(
    'div',
    { class: 'ir-strip' },
    ...groups.map((gr) => {
      const w = cw + (gr.cards.length - 1) * step + 2;
      const cv = h('canvas');
      cv.width = Math.round(w * dpr);
      cv.height = Math.round((ch + 3) * dpr);
      cv.style.width = `${w}px`;
      cv.style.height = `${ch + 3}px`;
      const g = cv.getContext('2d');
      if (g) {
        g.setTransform(dpr, 0, 0, dpr, 0, 0);
        gr.cards.forEach((c, i) => drawFace(g, c, isWildJoker(c, wildRank), cw / 2 + i * step, ch / 2 + 1, cw, { shadow: false }));
      }
      const label = gr.loose ? 'Loose' : KIND[classifyGroup(gr.cards, wildRank)];
      cv.setAttribute('role', 'img');
      cv.setAttribute('aria-label', `${label}: ${gr.cards.map(cardLabel).join(' ')}`);
      return h('figure', { class: `ir-meld${gr.loose ? ' loose' : ''}` }, cv, h('figcaption', { text: label }));
    }),
  );
}

/** What happened to one player this deal, in plain words. */
export function seatVerdict(info: DealSeatInfo): string {
  switch (info.status) {
    case 'declared':
      return 'Declared a complete hand';
    case 'wonByDefault':
      return 'Last one left in the deal';
    case 'dropped':
      return 'Dropped';
    case 'invalid':
      return 'Declared, but the hand was not complete';
    case 'eliminated':
      return 'Out of the match';
    case 'lost':
      return info.points === 0 ? 'Every card was grouped' : info.points >= 80 ? 'Caught with 80 or more (80 is the most)' : info.groups.length === 0 ? 'Caught without a pure run: every card counts' : 'Caught with loose cards';
  }
}

export function dealHeadline(v: IRView): { title: string; why: string } {
  const last = v.history[v.history.length - 1];
  const who = v.names[last?.winner ?? 0] ?? '?';
  if (last?.declared) return { title: `${who} wins deal ${v.deal}`, why: `${who} declared after ${last.turns} turn${last.turns === 1 ? '' : 's'}. The others pay for the cards they had not grouped.` };
  return { title: `${who} wins deal ${v.deal}`, why: `Everyone else left the deal, so ${who} takes no points.` };
}

/** `me`: the person holding the device; their row comes right after the winner's. */
export function renderDeal(v: IRView, me: Seat): HTMLElement {
  const { title, why } = dealHeadline(v);
  const cfg = modeConfig(v.mode);
  const infos = v.dealGroups ?? [];
  const order = v.names.map((_, i) => i).sort((a, b) => rank(v, a) - rank(v, b) || Number(b === me) - Number(a === me) || v.scores[a]! - v.scores[b]!);
  return h(
    'section',
    { class: 'ir-deal', attrs: { 'aria-label': `Deal ${v.deal} result` } },
    h('header', {}, h('h3', { text: title }), h('p', { text: why }), h('p', { class: 'ir-deal-mode', text: `${cfg.label} · ${wildName(v.wildRank)} were jokers${v.phase === 'dealOver' ? ' · next deal starts by itself' : ''}` })),
    ...order.map((s) => {
      const info = infos[s];
      if (!info) return null;
      const out = info.status === 'eliminated';
      const won = info.status === 'declared' || info.status === 'wonByDefault';
      const justOut = !out && v.eliminated[s];
      const groups = [...info.groups.map((cards) => ({ cards, loose: false })), ...(info.deadwood.length ? [{ cards: info.deadwood, loose: true }] : [])];
      const row = h(
        'article',
        { class: `ir-seat${won ? ' won' : ''}${out ? ' out' : ''}` },
        h(
          'div',
          { class: 'ir-seat-head' },
          h('b', { class: 'ir-seat-name', text: v.names[s]! }),
          h('span', { class: 'ir-seat-pts', text: out ? 'Out' : `+${info.points}` }),
          h('span', { class: 'ir-seat-total', text: `Total ${v.scores[s]}` }),
        ),
        h('p', { class: 'ir-seat-why', text: seatVerdict(info) + (justOut ? `. Reached ${cfg.poolLimit}: out of the match` : '') }),
        out ? null : cardStrip(groups, v.wildRank),
      );
      row.style.setProperty('--ink', seatColor(s));
      return row;
    }),
  );
}

function rank(v: IRView, s: Seat): number {
  const st = v.dealGroups?.[s]?.status;
  return st === 'declared' || st === 'wonByDefault' ? 0 : st === 'eliminated' ? 2 : 1;
}

/** The score ticket: a row per player, a punched box per deal, and three figures worth talking about. */
export function renderResults(rc: ResultsCtx<IRView>): HTMLElement {
  const v = rc.view;
  const n = v.names.length;
  const stats = seatStats(v.history, n);
  const order = v.names.map((_, i) => i).sort((a, b) => Number(rc.outcome.winners.includes(b)) - Number(rc.outcome.winners.includes(a)) || v.scores[a]! - v.scores[b]!);
  const cell = (d: DealRecord, s: Seat) => {
    const p = d.points[s]!;
    const won = d.winner === s;
    return h('td', { class: won ? 'punched' : '', text: p < 0 ? '–' : won ? '0' : String(p), attrs: won ? { 'aria-label': 'won, 0' } : {} });
  };
  const table = h(
    'table',
    {},
    h('thead', {}, h('tr', {}, h('th', { text: 'Passenger' }), ...v.history.map((_, i) => h('th', { text: String(i + 1), attrs: { 'aria-label': `Deal ${i + 1}` } })), h('th', { class: 'total', text: 'Total' }))),
    h(
      'tbody',
      {},
      ...order.map((s) => {
        const name = h('th', { attrs: { scope: 'row' } }, h('i', { class: 'ir-dot' }), v.names[s]!);
        name.style.setProperty('--ink', seatColor(s));
        return h('tr', { class: rc.outcome.winners.includes(s) ? 'won' : '' }, name, ...v.history.map((d) => cell(d, s)), h('td', { class: 'total', text: String(v.scores[s]) }));
      }),
    ),
  );
  const best = (pick: (s: SeatStats) => number | null, better: (a: number, b: number) => boolean): { who: string; value: number } | null => {
    let top: number | null = null;
    for (const s of stats) {
      const x = pick(s);
      if (x !== null && (top === null || better(x, top))) top = x;
    }
    if (top === null || top === 0) return null;
    const who = v.names.filter((_, i) => pick(stats[i]!) === top);
    return { who: who.length > 2 ? `${who.length} players` : who.join(', '), value: top };
  };
  const fact = (label: string, r: { who: string; value: number } | null, unit: (x: number) => string) =>
    h('div', { class: 'ir-fact' }, h('span', { text: label }), h('b', { text: r ? unit(r.value) : '–' }), h('small', { text: r ? r.who : 'nobody' }));
  const s = (x: number) => (x === 1 ? '' : 's');
  return h(
    'div',
    { class: 'ir-results' },
    h('div', { class: 'ir-res-head' }, h('b', { text: 'Journey ticket' }), h('span', { text: modeConfig(v.mode).label })),
    h('div', { class: 'ir-res-scroll', attrs: { tabindex: '0' } }, table),
    h('p', { class: 'ir-res-key', text: 'Lowest total wins. A punched box is a deal won.' }),
    h(
      'div',
      { class: 'ir-facts' },
      fact('Most deals won', best((x) => x.dealsWon, (a, b) => a > b), (x) => `${x} deal${s(x)}`),
      fact('Fastest declare', best((x) => x.fastest, (a, b) => a < b), (x) => `${x} turn${s(x)}`),
      fact('Saved by dropping', best((x) => x.saved, (a, b) => a > b), (x) => `${x} pt${s(x)}`),
    ),
  );
}
