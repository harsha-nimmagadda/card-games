/** Results: final chips, the chip graph, the longest winning run, blackjacks dealt and the biggest round. */
import { seatColor } from '../../cards/colors';
import { formatChips } from '../../cards/render';
import { h } from '../../ui/dom';
import type { ResultsCtx } from '../types';
import type { BJView } from './engine';

/** Lines differ by dash as well as colour. */
const DASH = ['', '8 4', '2 3', '10 3 2 3', '5 2', '14 4'];
const W = 340;
const H = 118;

function graph(history: number[][], seats: number, start: number): string {
  const top = Math.max(1, ...history.flat());
  const low = Math.min(...history.flat());
  // Close matches are zoomed in, and then say so with a number at the bottom.
  const base = low > top * 0.35 ? low : 0;
  const x = (i: number) => 8 + (i / Math.max(1, history.length - 1)) * (W - 16);
  const y = (v: number) => H - 10 - ((v - base) / Math.max(1, top - base)) * (H - 32);
  let out = `<line x1="8" x2="${W - 8}" y1="${y(start)}" y2="${y(start)}" stroke="#c9a35a" stroke-opacity=".6" stroke-dasharray="1 4"/><line x1="8" x2="${W - 8}" y1="${y(base)}" y2="${y(base)}" stroke="#f4ead2" stroke-opacity=".35"/><text x="8" y="${y(top) - 6}" fill="#b9b49f">${formatChips(top)}</text><text x="${W - 8}" y="${H - 14}" text-anchor="end" fill="#b9b49f">${formatChips(base)}</text>`;
  for (let s = 0; s < seats; s++) {
    const pts = history.map((row, i) => `${x(i).toFixed(1)},${y(row[s]!).toFixed(1)}`);
    out += `<polyline points="${pts.join(' ')}" fill="none" stroke="${seatColor(s)}" stroke-width="2.6" stroke-linejoin="round" stroke-dasharray="${DASH[s % DASH.length]}"/>`;
  }
  return `<svg class="s21-graph" viewBox="0 0 ${W} ${H}" role="img" aria-label="Chips after each round">${out}</svg>`;
}

export function renderResults(rc: ResultsCtx<BJView>): HTMLElement {
  const v = rc.view;
  const root = h('div', { class: 's21-res' });
  const st = v.stats;
  if (!st) return root;
  const name = (s: number) => rc.players[s]?.name ?? v.seats[s]?.name ?? 'Player';
  if (v.seats.length > 1) {
    const order = v.seats.map((_, s) => s).sort((a, b) => v.seats[b]!.chips - v.seats[a]!.chips || a - b);
    root.append(
      h(
        'ol',
        { class: 's21-stand' },
        ...order.map((s) => {
          const li = h('li', {}, h('span', { class: 'who', text: name(s) }), h('b', { text: formatChips(v.seats[s]!.chips) }));
          li.insertAdjacentHTML('afterbegin', `<svg class="key" viewBox="0 0 26 10" aria-hidden="true"><line x1="1" x2="25" y1="5" y2="5" stroke="${seatColor(s)}" stroke-width="3" stroke-dasharray="${DASH[s % DASH.length]}"/></svg>`);
          return li;
        }),
      ),
    );
  }
  if (st.history.length > 2) {
    const box = h('section', {}, h('h4', { text: 'Chips, round by round' }));
    box.insertAdjacentHTML('beforeend', graph(st.history, v.seats.length, v.startingChips));
    root.append(box);
  }
  const facts = h('div', { class: 's21-facts' });
  const fact = (title: string, big: string, text: string) => facts.append(h('section', {}, h('h4', { text: title }), h('p', { class: 'big', text: big }), h('p', { text })));
  const best = (list: number[]): string => {
    const m = Math.max(...list);
    return list.flatMap((c, s) => (c === m ? [name(s)] : [])).join(' & ');
  };
  const run = Math.max(...st.bestStreak);
  if (run > 1) fact('Longest winning run', `${run} rounds`, best(st.bestStreak));
  const total = st.blackjacks.reduce((a, b) => a + b, 0);
  if (total > 0) fact('Blackjacks dealt', String(total), v.seats.length === 1 ? 'All yours' : st.blackjacks.every((b) => b === st.blackjacks[0]) ? 'Shared evenly' : `Most: ${best(st.blackjacks)}`);
  if (st.biggestWin) fact('Best round', `+${formatChips(st.biggestWin.amount)}`, `${name(st.biggestWin.seat)}, round ${st.biggestWin.round}`);
  root.append(facts);
  return root;
}
