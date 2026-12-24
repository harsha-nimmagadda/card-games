/** Results: final points, the race over all hands, queens, clean hands and moons. */
import { seatColor } from '../../cards/colors';
import { h } from '../../ui/dom';
import type { ResultsCtx } from '../types';
import type { HeartsView } from './engine';

/** Lines differ by dash as well as colour. */
const DASH = ['', '8 4', '2 3', '10 3 2 3'];
const W = 340;
const H = 124;

function graph(history: number[][], target: number): string {
  const top = Math.max(target, ...history.flat());
  const x = (i: number) => 8 + (i / Math.max(1, history.length - 1)) * (W - 16);
  const y = (v: number) => 12 + (v / top) * (H - 24);
  let out = `<line x1="8" x2="${W - 8}" y1="${y(target)}" y2="${y(target)}" stroke="#8b2f45" stroke-width="1.200" stroke-dasharray="3 3"/><text x="8" y="${y(target) - 4}" fill="#8b2f45">${target} points</text>`;
  for (let s = 0; s < 4; s++) {
    const pts = history.map((r, i) => `${x(i).toFixed(1)},${y(r[s]!).toFixed(1)}`).join(' ');
    for (const [stroke, width] of [['#2a1a2e', 4.4], [seatColor(s), 2.6]] as const) out += `<polyline points="${pts}" fill="none" stroke="${stroke}" stroke-width="${width}" stroke-linejoin="round" stroke-dasharray="${DASH[s]}"/>`;
  }
  return `<svg class="tq-graph" viewBox="0 0 ${W} ${H}" role="img" aria-label="Points after each hand, fewer is higher">${out}</svg>`;
}

export function renderResults(rc: ResultsCtx<HeartsView>): HTMLElement {
  const v = rc.view;
  const root = h('div', { class: 'tq-res' });
  const st = v.stats;
  if (!st) return root;
  const name = (s: number) => rc.players[s]?.name ?? v.names[s] ?? 'Player';
  const order = [0, 1, 2, 3].sort((a, b) => v.scores[a]! - v.scores[b]! || a - b);
  const best = v.scores[order[0]!]!;
  root.append(
    h(
      'ol',
      { class: 'tq-stand' },
      ...order.map((s) => {
        const li = h('li', { class: v.scores[s] === best ? 'won' : '' }, h('span', { class: 'who', text: name(s) }), h('b', { text: `${v.scores[s]}` }), h('span', { class: 'note', text: 'points' }));
        li.insertAdjacentHTML('afterbegin', `<svg class="key" viewBox="0 0 26 10" aria-hidden="true"><line x1="1" x2="25" y1="5" y2="5" stroke="#2a1a2e" stroke-width="5" stroke-dasharray="${DASH[s]}"/><line x1="1" x2="25" y1="5" y2="5" stroke="${seatColor(s)}" stroke-width="3" stroke-dasharray="${DASH[s]}"/></svg>`);
        return li;
      }),
    ),
  );
  if (st.history.length > 2) {
    const box = h('section', {}, h('h4', { text: 'Points, hand by hand (higher is better)' }));
    box.insertAdjacentHTML('beforeend', graph(st.history, v.settings.target));
    root.append(box);
  }
  const facts = h('div', { class: 'tq-facts' });
  const fact = (title: string, list: number[], none: string) => {
    const m = Math.max(...list);
    const who = list.flatMap((c, s) => (c === m ? [name(s)] : []));
    facts.append(h('section', {}, h('h4', { text: title }), h('p', { class: 'big', text: String(m) }), h('p', { text: m ? (who.length === 4 ? 'Everybody' : who.join(' & ')) : none })));
  };
  fact('Queens taken', st.queens, 'Nobody');
  fact('Clean hands', st.clean, 'Nobody had one');
  fact('Moons shot', st.moons, 'Nobody dared');
  root.append(facts);
  return root;
}
