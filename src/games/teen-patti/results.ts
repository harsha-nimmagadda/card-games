/** Results: final chips, the chip graph, the bravest blind win, sideshows, the biggest pot and the best hand shown. */
import { seatColor } from '../../cards/colors';
import { formatChips } from '../../cards/render';
import { h } from '../../ui/dom';
import type { ResultsCtx } from '../types';
import type { TPView } from './engine';

/** Lines differ by dash as well as colour. */
const DASH = ['', '8 4', '2 3', '10 3 2 3', '5 2', '14 4'];
const W = 340;
const H = 118;
const SUITS: Record<string, [string, string]> = { S: ['♠\uFE0E', '#2b1238'], H: ['♥\uFE0E', '#cf1f45'], D: ['♦\uFE0E', '#c25a00'], C: ['♣\uFE0E', '#0b6b65'] };

function graph(history: number[][], seats: number): string {
  const top = Math.max(1, ...history.flat());
  const x = (i: number) => 8 + (i / Math.max(1, history.length - 1)) * (W - 16);
  const y = (v: number) => H - 8 - (v / top) * (H - 30);
  let out = `<line x1="8" x2="${W - 8}" y1="${y(0)}" y2="${y(0)}" stroke="#fff4dc" stroke-opacity=".35"/><text x="8" y="${y(top) - 6}" fill="#d3b3cf">${formatChips(top)}</text>`;
  for (let s = 0; s < seats; s++) {
    const end = history.findIndex((row) => row[s] === 0);
    const pts = (end < 0 ? history : history.slice(0, end + 1)).map((row, i) => `${x(i).toFixed(1)},${y(row[s]!).toFixed(1)}`);
    out += `<polyline points="${pts.join(' ')}" fill="none" stroke="${seatColor(s)}" stroke-width="2.6" stroke-linejoin="round" stroke-dasharray="${DASH[s % DASH.length]}"/>`;
  }
  return `<svg class="dn-graph" viewBox="0 0 ${W} ${H}" role="img" aria-label="Chips after each hand">${out}</svg>`;
}

function miniCard(card: string): string {
  const [glyph, ink] = SUITS[card[1]!]!;
  const r = card[0] === 'T' ? '10' : card[0];
  return `<svg width="34" height="46" viewBox="0 0 34 46" role="img" aria-label="${r}${glyph}"><rect x=".5" y=".5" width="33" height="45" rx="5" fill="#fffaf0"/><g fill="${ink}" text-anchor="middle"><text class="rank" x="17" y="21" font-size="20">${r}</text><text x="17" y="40" font-size="18">${glyph}</text></g></svg>`;
}

export function renderResults(rc: ResultsCtx<TPView>): HTMLElement {
  const v = rc.view;
  const root = h('div', { class: 'dn-res' });
  const st = v.stats;
  if (!st) return root;
  const name = (s: number) => rc.players[s]?.name ?? v.names[s] ?? 'Player';
  const lasted = v.names.map((_, s) => {
    const i = st.history.findIndex((row) => row[s] === 0);
    return i < 0 ? Infinity : i;
  });
  const order = v.names.map((_, s) => s).sort((a, b) => v.chips[b]! - v.chips[a]! || (lasted[a] === lasted[b] ? a - b : lasted[b]! - lasted[a]!));
  root.append(
    h(
      'ol',
      { class: 'dn-stand' },
      ...order.map((s) => {
        const li = h('li', {}, h('span', { class: 'who', text: name(s) }), h('b', { text: v.chips[s]! > 0 ? formatChips(v.chips[s]!) : 'Out' }));
        li.insertAdjacentHTML('afterbegin', `<svg class="key" viewBox="0 0 26 10" aria-hidden="true"><line x1="1" x2="25" y1="5" y2="5" stroke="${seatColor(s)}" stroke-width="3" stroke-dasharray="${DASH[s % DASH.length]}"/></svg>`);
        return li;
      }),
    ),
  );
  if (st.history.length > 2) {
    const box = h('section', {}, h('h4', { text: 'Chips, hand by hand' }));
    box.insertAdjacentHTML('beforeend', graph(st.history, v.names.length));
    root.append(box);
  }
  const facts = h('div', { class: 'dn-facts' });
  const fact = (title: string, big: string, text: string, extra?: HTMLElement) => facts.append(h('section', {}, h('h4', { text: title }), h('p', { class: 'big', text: big }), h('p', { text }), extra ?? null));
  if (st.blindWin) fact('Bravest blind win', formatChips(st.blindWin.amount), `${name(st.blindWin.seat)}, hand ${st.blindWin.hand}, without looking`);
  if (st.biggestPot) fact('Biggest pot', formatChips(st.biggestPot.amount), `${name(st.biggestPot.seat)}, hand ${st.biggestPot.hand}${st.biggestPot.handName ? `: ${st.biggestPot.handName}` : ', everyone else packed'}`);
  const most = Math.max(...st.sideshowWins);
  if (most > 0) fact('Sideshows won', String(most), st.sideshowWins.flatMap((c, s) => (c === most ? [name(s)] : [])).join(' & '));
  if (st.bestHand) {
    const cards = h('div', { class: 'dn-cards' });
    cards.innerHTML = st.bestHand.cards.map(miniCard).join('');
    fact('Best hand shown', st.bestHand.name, `${name(st.bestHand.seat)}, hand ${st.bestHand.hand}`, cards);
  }
  root.append(facts);
  return root;
}
