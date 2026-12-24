/** Results: the places, and what really happened: lies told, lies caught, calls that were right. */
import { seatColor } from '../../cards/colors';
import { h } from '../../ui/dom';
import type { ResultsCtx } from '../types';
import { ordinal, type BluffView } from './engine';

export function renderResults(rc: ResultsCtx<BluffView>): HTMLElement {
  const v = rc.view;
  const st = v.stats;
  const root = h('div', { class: 'ts-res' });
  if (!st) return root;
  const name = (s: number) => rc.players[s]?.name ?? v.names[s] ?? 'Player';
  const top = (f: (s: number) => number): number | null => {
    const best = Math.max(...v.names.map((_, s) => f(s)));
    const who = v.names.map((_, s) => s).filter((s) => f(s) === best);
    return best > 0 && who.length === 1 ? who[0]! : null;
  };
  const row = (cells: (string | Node)[], tag: 'td' | 'th', cls = '') => h('tr', { class: cls }, ...cells.map((c) => h(tag, {}, c)));
  root.append(
    h(
      'table',
      {},
      h('thead', {}, row(['', 'Player', 'Lies', 'Caught', 'Good calls'], 'th')),
      h(
        'tbody',
        {},
        ...v.finished.map((s) => {
          const who = h('span', { class: 'who', text: name(s) });
          who.style.borderColor = seatColor(s);
          return row([ordinal(v.finished.indexOf(s) + 1), who, `${st.lies[s]}/${st.plays[s]}`, String(st.caught[s]), st.calls[s] ? `${st.right[s]}/${st.calls[s]}` : '–'], 'td', rc.localSeats.includes(s) && rc.localSeats.length === 1 ? 'me' : '');
        }),
      ),
    ),
  );
  const facts: [string, string][] = [];
  const liar = top((s) => st.lies[s]! - st.caught[s]!);
  if (liar !== null) facts.push(['Tallest stories', `${name(liar)} got away with ${st.lies[liar]! - st.caught[liar]!} ${st.lies[liar]! - st.caught[liar]! === 1 ? 'lie' : 'lies'}`]);
  const nose = top((s) => st.right[s]!);
  if (nose !== null) facts.push(['Best nose', `${name(nose)} caught ${st.right[nose]} ${st.right[nose] === 1 ? 'liar' : 'liars'}`]);
  const rash = top((s) => st.calls[s]! - st.right[s]!);
  if (rash !== null) facts.push(['Falsely accused', `${name(rash)} was wrong ${st.calls[rash]! - st.right[rash]! === 1 ? 'once' : `${st.calls[rash]! - st.right[rash]!} times`}`]);
  if (facts.length) root.append(h('div', { class: 'ts-facts' }, ...facts.map(([t, x]) => h('p', {}, h('b', { text: t }), h('span', { text: x })))));
  return root;
}
