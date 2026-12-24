/** Results: both teams' totals, the race over all hands, bids kept, Nils and bags. */
import { h } from '../../ui/dom';
import type { ResultsCtx } from '../types';
import type { SpadesView } from './engine';

const W = 340;
const H = 128;

export function renderResults(rc: ResultsCtx<SpadesView>): HTMLElement {
  const v = rc.view;
  const root = h('div', { class: 'ls-res' });
  const st = v.stats;
  if (!st) return root;
  // Orange is always the side of the first person on this device, as on the table.
  const us = (rc.localSeats[0] ?? 0) % 2;
  const teams = [us, 1 - us];
  const name = (s: number) => rc.players[s]?.name ?? v.names[s] ?? 'Player';
  root.append(
    h(
      'div',
      { class: 'ls-sides' },
      ...teams.map((t, i) =>
        h(
          'section',
          { class: i === 0 ? 'us' : 'them' },
          h('p', { class: 'who', text: `${name(t)} & ${name(t + 2)}` }),
          h('p', { class: 'big', text: String(v.teamScores[t as 0 | 1]).replace('-', '−') }),
          h('p', { text: !rc.outcome.winners.length ? 'Level' : rc.outcome.winners.includes(t) ? 'Winners' : 'Runners-up' }),
        ),
      ),
    ),
  );
  if (st.history.length > 2) {
    const all = st.history.flat();
    const top = Math.max(v.settings.target, ...all);
    const low = Math.min(0, ...all);
    const x = (i: number) => 8 + (i / (st.history.length - 1)) * (W - 16);
    const y = (n: number) => H - 12 - ((n - low) / (top - low)) * (H - 24);
    const line = (t: number, stroke: string, dash: string) => `<polyline points="${st.history.map((r, i) => `${x(i).toFixed(1)},${y(r[t]!).toFixed(1)}`).join(' ')}" fill="none" stroke="${stroke}" stroke-width="4" stroke-linejoin="round" stroke-dasharray="${dash}"/>`;
    const goal = y(v.settings.target);
    const box = h('section', {}, h('h4', { text: 'Points, hand by hand' }));
    box.insertAdjacentHTML(
      'beforeend',
      `<svg class="ls-graph" viewBox="0 0 ${W} ${H}" role="img" aria-label="Points of both teams after each hand"><line x1="8" x2="${W - 8}" y1="${goal}" y2="${goal}" stroke="#1c1c22" stroke-dasharray="3 3"/><text x="8" y="${goal + 13}">${v.settings.target}</text><line x1="8" x2="${W - 8}" y1="${y(0)}" y2="${y(0)}" stroke="#1c1c22" stroke-opacity=".35"/>${line(teams[1]!, '#16324f', '3 5')}${line(teams[0]!, '#f08a24', '')}</svg>`,
    );
    root.append(box);
  }
  const rows: [string, (t: 0 | 1) => string][] = [['Bids kept', (t) => `${st.made[t]} of ${st.bid[t]}`]];
  if (st.nils[0] + st.nils[1] > 0) rows.push(['Nils kept', (t) => (st.nils[t] ? `${st.nilsMade[t]} of ${st.nils[t]}` : '–')]);
  rows.push(['Bags', (t) => String(st.bags[t])]);
  root.append(h('div', { class: 'ls-rows' }, ...rows.map(([title, f]) => h('div', {}, h('b', { text: f(teams[0] as 0 | 1) }), h('span', { text: title }), h('b', { text: f(teams[1] as 0 | 1) })))));
  return root;
}
