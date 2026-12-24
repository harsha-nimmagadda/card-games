/** Results: stacks hand by hand, final standings, the biggest pot and the best hand shown. */
import { seatColor } from '../../cards/colors';
import { formatChips } from '../../cards/render';
import { h } from '../../ui/dom';
import type { ResultsCtx } from '../types';
import type { THView } from './engine';

/** Lines differ by dash as well as colour. */
const DASH = ['', '7 4', '2 3', '10 3 2 3', '4 2', '12 4'];
const W = 340;
const H = 132;
const SUITS: Record<string, [string, string]> = { S: ['♠\uFE0E', '#1b2438'], H: ['♥\uFE0E', '#c9302c'], D: ['♦\uFE0E', '#d2670e'], C: ['♣\uFE0E', '#1a6b4f'] };

function graph(history: number[][], seats: number): string {
  const top = Math.max(1, ...history.flat());
  const x = (i: number) => 10 + (i / Math.max(1, history.length - 1)) * (W - 20);
  const y = (v: number) => H - 12 - (v / top) * (H - 34);
  let out = `<line x1="10" x2="${W - 10}" y1="${y(0)}" y2="${y(0)}" stroke="#f3e4c4" stroke-opacity=".4"/>`;
  out += `<line x1="10" x2="${W - 10}" y1="${y(top)}" y2="${y(top)}" stroke="#f3e4c4" stroke-opacity=".18"/>`;
  out += `<text x="10" y="${y(top) - 5}" fill="#f3e4c4">${formatChips(top)} chips</text>`;
  for (let s = 0; s < seats; s++) {
    const pts: string[] = [];
    for (let i = 0; i < history.length; i++) {
      pts.push(`${x(i).toFixed(1)},${y(history[i]![s]!).toFixed(1)}`);
      if (history[i]![s] === 0) break; // out: the line ends on the floor
    }
    out += `<polyline points="${pts.join(' ')}" fill="none" stroke="${seatColor(s)}" stroke-width="2.6" stroke-linejoin="round" stroke-dasharray="${DASH[s % DASH.length]}"/>`;
  }
  return `<svg class="nr-graph" viewBox="0 0 ${W} ${H}" role="img" aria-label="Chips after each hand">${out}</svg>`;
}

function miniCard(card: string): string {
  const [glyph, ink] = SUITS[card[1]!]!;
  const r = card[0] === 'T' ? '10' : card[0];
  return `<svg width="34" height="46" viewBox="0 0 34 46" role="img" aria-label="${r}${glyph}"><rect x=".5" y=".5" width="33" height="45" rx="4" fill="#faf0da"/><g fill="${ink}" text-anchor="middle" font-weight="700"><text x="17" y="21" font-size="20">${r}</text><text x="17" y="40" font-size="18">${glyph}</text></g></svg>`;
}

export function renderResults(rc: ResultsCtx<THView>): HTMLElement {
  const v = rc.view;
  const root = h('div', { class: 'nr-res' });
  const st = v.stats;
  if (!st) return root;
  const name = (s: number) => rc.players[s]?.name ?? v.names[s] ?? 'Player';

  if (st.history.length > 1) {
    const box = h('section', {}, h('h4', { text: 'Chips, hand by hand' }));
    box.insertAdjacentHTML('beforeend', graph(st.history, v.names.length));
    root.append(box);
  }
  // Standing: chips, then who lasted longest.
  const lasted = v.names.map((_, s) => {
    const i = st.history.findIndex((row) => row[s] === 0);
    return i < 0 ? Infinity : i;
  });
  const order = v.names.map((_, s) => s).sort((a, b) => v.stacks[b]! - v.stacks[a]! || lasted[b]! - lasted[a]!);
  root.append(
    h(
      'ol',
      { class: 'nr-stand' },
      ...order.map((s) => {
        const li = h('li', {}, h('span', { class: 'who', text: name(s) }), h('b', { text: v.stacks[s]! > 0 ? formatChips(v.stacks[s]!) : 'Out' }));
        li.insertAdjacentHTML('afterbegin', `<svg class="key" viewBox="0 0 26 10" aria-hidden="true"><line x1="1" x2="25" y1="5" y2="5" stroke="${seatColor(s)}" stroke-width="3" stroke-dasharray="${DASH[s % DASH.length]}"/></svg>`);
        return li;
      }),
    ),
  );
  const facts = h('div', { class: 'nr-facts' });
  if (st.biggestPot) {
    const b = st.biggestPot;
    facts.append(h('section', {}, h('h4', { text: 'Biggest pot' }), h('p', { class: 'big', text: formatChips(b.amount) }), h('p', { text: `${name(b.seat)}, hand ${b.hand}${b.handName === 'Uncontested' ? ', everyone else folded' : `: ${b.handName}`}` })));
  }
  if (st.bestHand) {
    const b = st.bestHand;
    const cards = h('div', { class: 'nr-cards' });
    cards.innerHTML = b.cards.map(miniCard).join('');
    facts.append(h('section', {}, h('h4', { text: 'Best hand shown' }), h('p', { class: 'big', text: b.name }), h('p', { text: `${name(b.seat)}, hand ${b.hand}` }), cards));
  }
  root.append(facts);
  return root;
}
