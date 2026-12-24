/** Results: final points, the points race, rounds won, the lightest Show and wrong Shows. */
import { seatColor } from '../../cards/colors';
import { h } from '../../ui/dom';
import type { ResultsCtx } from '../types';
import { winnersOf, type LCView } from './engine';

/** Lines differ by dash as well as colour. */
const DASH = ['', '8 4', '2 3', '10 3 2 3', '5 2', '14 4'];
const W = 340;
const H = 124;

function graph(history: number[][], seats: number, limit: number | null): string {
  const top = Math.max(limit ?? 1, ...history.flat());
  const x = (i: number) => 8 + (i / Math.max(1, history.length - 1)) * (W - 16);
  // Light is good here: the fewer points, the higher up the line.
  const y = (v: number) => 12 + (v / top) * (H - 24);
  let out = '';
  if (limit !== null) out += `<line x1="8" x2="${W - 8}" y1="${y(limit)}" y2="${y(limit)}" stroke="#c22f35" stroke-width="1.500" stroke-dasharray="3 3"/><text x="8" y="${y(limit) - 4}" fill="#a12a14">Out at ${limit}</text>`;
  for (let s = 0; s < seats; s++) {
    // The line stops where the player went out.
    const end = limit === null ? -1 : history.findIndex((r) => r[s]! >= limit);
    const pts = history.slice(0, end < 0 ? undefined : end + 1).map((r, i) => `${x(i).toFixed(1)},${y(r[s]!).toFixed(1)}`);
    out += `<polyline points="${pts.join(' ')}" fill="none" stroke="#1c2f36" stroke-width="4.600" stroke-linejoin="round" stroke-dasharray="${DASH[s % DASH.length]}"/><polyline points="${pts.join(' ')}" fill="none" stroke="${seatColor(s)}" stroke-width="2.600" stroke-linejoin="round" stroke-dasharray="${DASH[s % DASH.length]}"/>`;
  }
  return `<svg class="lh-graph" viewBox="0 0 ${W} ${H}" role="img" aria-label="Points after each round, fewer is higher">${out}</svg>`;
}

export function renderResults(rc: ResultsCtx<LCView>): HTMLElement {
  const v = rc.view;
  const root = h('div', { class: 'lh-res' });
  const st = v.stats;
  if (!st) return root;
  const name = (s: number) => rc.players[s]?.name ?? v.names[s] ?? 'Player';
  const wins = winnersOf(v);
  const order = v.names.map((_, s) => s).sort((a, b) => Number(wins.includes(b)) - Number(wins.includes(a)) || v.scores[a]! - v.scores[b]! || a - b);
  root.append(
    h(
      'ol',
      { class: 'lh-stand' },
      ...order.map((s) => {
        const li = h('li', {}, h('span', { class: 'who', text: name(s) }), h('b', { text: `${v.scores[s]}` }), h('span', { class: 'note', text: v.eliminated[s] ? 'out' : 'points' }));
        li.insertAdjacentHTML('afterbegin', `<svg class="key" viewBox="0 0 26 10" aria-hidden="true"><line x1="1" x2="25" y1="5" y2="5" stroke="#1c2f36" stroke-width="5" stroke-dasharray="${DASH[s % DASH.length]}"/><line x1="1" x2="25" y1="5" y2="5" stroke="${seatColor(s)}" stroke-width="3" stroke-dasharray="${DASH[s % DASH.length]}"/></svg>`);
        return li;
      }),
    ),
  );
  if (st.history.length > 2) {
    const box = h('section', {}, h('h4', { text: 'Points, round by round (higher is lighter)' }));
    box.insertAdjacentHTML('beforeend', graph(st.history, v.names.length, v.settings.elim === 'off' ? null : v.settings.elim));
    root.append(box);
  }
  const facts = h('div', { class: 'lh-facts' });
  const fact = (title: string, big: string, text: string) => facts.append(h('section', {}, h('h4', { text: title }), h('p', { class: 'big', text: big }), h('p', { text })));
  const best = (list: number[]): string => {
    const m = Math.max(...list);
    return list.flatMap((c, s) => (c === m ? [name(s)] : [])).join(' & ');
  };
  if (Math.max(...st.roundsWon) > 0) fact('Most rounds won', `${Math.max(...st.roundsWon)} of ${v.round}`, best(st.roundsWon));
  if (st.lightest) fact('Lightest Show', String(st.lightest.total), `${name(st.lightest.seat)}, round ${st.lightest.round}`);
  const wrong = st.wrongShows.reduce((a, b) => a + b, 0);
  fact('Wrong Shows', String(wrong), wrong ? `Most: ${best(st.wrongShows)}` : 'Everyone judged well');
  root.append(facts);
  return root;
}
