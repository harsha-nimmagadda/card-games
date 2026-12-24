/** Results: everybody's string of fish, the luckiest catch and the best memory. */
import { seatColor } from '../../cards/colors';
import { h } from '../../ui/dom';
import type { ResultsCtx } from '../types';
import type { GFView } from './engine';
import { svgFish } from './fish';

const PER_ROW = 7;

function string(books: readonly string[]): string {
  const rows = Math.max(1, Math.ceil(books.length / PER_ROW));
  let out = '';
  for (let r = 0; r < rows; r++) {
    const y = 6 + r * 34;
    out += `<path d="M2 ${y}Q140 ${y + 9} 278 ${y}" fill="none" stroke="#1d3b4a" stroke-width="1.500"/>`;
  }
  books.forEach((b, i) => (out += svgFish(b, 21 + (i % PER_ROW) * 39.5, 22 + Math.floor(i / PER_ROW) * 34, 37)));
  return `<svg viewBox="0 0 280 ${rows * 34 + 4}" aria-hidden="true">${out}</svg>`;
}

export function renderResults(rc: ResultsCtx<GFView>): HTMLElement {
  const v = rc.view;
  const root = h('div', { class: 'pp-res' });
  const name = (s: number) => rc.players[s]?.name ?? v.names[s] ?? 'Player';
  const order = v.names.map((_, s) => s).sort((a, b) => v.books[b]!.length - v.books[a]!.length || a - b);
  root.append(
    h(
      'ol',
      { class: 'pp-strings' },
      ...order.map((s) => {
        const n = v.books[s]!.length;
        const who = h('span', { class: 'who', text: name(s) });
        who.style.borderColor = seatColor(s);
        const li = h('li', { class: rc.outcome.winners.includes(s) ? 'won' : '' }, h('p', {}, who, h('b', { text: `${n} fish` })));
        if (n) li.insertAdjacentHTML('beforeend', string(v.books[s]!));
        return li;
      }),
    ),
  );
  const st = v.stats;
  if (!st) return root;
  const facts: [string, string][] = [];
  const fact = (title: string, list: number[], text: (n: number) => string) => {
    const best = Math.max(...list);
    const who = list.flatMap((x, s) => (x === best ? [name(s)] : []));
    if (best > 0) facts.push([title, `${who.length === list.length && who.length > 1 ? 'Everybody' : who.join(' & ')}: ${text(best)}`]);
  };
  fact('Luckiest catch', st.lucky, (n) => `${n} wished-for ${n === 1 ? 'card' : 'cards'} from the pond`);
  fact('Best memory', st.remembered, (n) => `${n} ${n === 1 ? 'ask' : 'asks'} right from memory`);
  fact('Best asker', st.taken, (n) => `${n} ${n === 1 ? 'card' : 'cards'} from the others`);
  if (facts.length) root.append(h('div', { class: 'pp-facts' }, ...facts.map(([t, x]) => h('p', {}, h('b', { text: t }), h('span', { text: x })))));
  return root;
}
