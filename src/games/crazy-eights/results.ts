/** The board after each round, and the results: who had what left, and who made whom draw. */
import { seatColor } from '../../cards/colors';
import { h } from '../../ui/dom';
import type { ResultsCtx, Seat } from '../types';
import { handPoints, sortHand } from './cards';
import { TARGET_SCORE, type CEView } from './engine';
import { miniCard } from './shapes';

const nameTag = (name: string, s: Seat, me: boolean) => {
  const el = h('span', { class: 'who', text: me ? `${name} (you)` : name });
  el.style.borderColor = seatColor(s);
  return el;
};

/** One line per player: cards left in hand and what they are worth. The winner comes first, then the smallest hands. */
export function leftovers(v: CEView, names: string[], me: Seat | null): HTMLElement {
  const left = (s: Seat) => handPoints(v.hands[s] as string[]);
  const order = names.map((_, s) => s).sort((a, b) => Number(b === v.roundWinner) - Number(a === v.roundWinner) || left(a) - left(b));
  const total = v.settings.scoring === '500';
  return h(
    'div',
    { class: 'ep-left' },
    ...order.map((s) => {
      const won = s === v.roundWinner;
      const cards = sortHand(v.hands[s] as string[]);
      const show = cards.slice(0, 12);
      return h(
        'div',
        { class: `row${won ? ' won' : ''}` },
        nameTag(names[s]!, s, s === me),
        h('span', { class: 'cards' }, ...(cards.length ? show.map(miniCard) : [h('i', { text: 'No cards left' })]), cards.length > show.length ? h('i', { text: `and ${cards.length - show.length} more` }) : null),
        h('span', { class: 'pts', text: won ? `+${v.roundPoints}` : String(left(s)), attrs: { title: won ? 'Points won' : 'Points left in hand' } }),
        total ? h('span', { class: 'sum', text: `${v.scores[s]} of ${TARGET_SCORE}` }) : null,
      );
    }),
  );
}

export function renderResults(rc: ResultsCtx<CEView>): HTMLElement {
  const v = rc.view;
  const st = v.stats;
  const names = v.names.map((n, s) => rc.players[s]?.name ?? n);
  const me = rc.localSeats.length === 1 ? rc.localSeats[0]! : null;
  const root = h('div', { class: 'ep-res' });
  if (!st) return root;
  const row = (cells: (string | Node)[], tag: 'td' | 'th', cls = '') => h('tr', { class: cls }, ...cells.map((c) => h(tag, {}, c)));
  const order = names.map((_, s) => s).sort((a, b) => Number(b === v.roundWinner) - Number(a === v.roundWinner) || v.scores[b]! - v.scores[a]! || st.made[b]! - st.made[a]!);
  root.append(
    h(
      'table',
      {},
      h('thead', {}, row(['Player', 'Made to draw', 'Longest streak', 'Catches'], 'th')),
      h('tbody', {}, ...order.map((s) => row([nameTag(names[s]!, s, s === me), String(st.made[s]), String(st.streak[s]), String(st.catches[s])], 'td', s === v.roundWinner ? 'won' : ''))),
    ),
  );
  const top = (a: number[], least = 1): Seat | null => {
    const best = Math.max(...a);
    const who = a.map((_, s) => s).filter((s) => a[s] === best);
    return best >= least && who.length === 1 ? who[0]! : null;
  };
  const times = (n: number) => (n === 1 ? 'once' : n === 2 ? 'twice' : `${n} times`);
  const facts: [string, string][] = [];
  const made = top(st.made, 2);
  if (made !== null) facts.push(['Card thrower', `${names[made]} made the others draw ${st.made[made]} cards`]);
  const streak = top(st.streak, 3);
  if (streak !== null) facts.push(['Best march', `${names[streak]} played ${st.streak[streak]} cards without drawing one`]);
  const hawk = top(st.catches);
  if (hawk !== null) facts.push(['Sharp eyes', `${names[hawk]} caught a missing “Last card” ${times(st.catches[hawk]!)}`]);
  const quiet = top(st.caught);
  if (quiet !== null) facts.push(['Too quiet', `${names[quiet]} forgot to call and was caught ${times(st.caught[quiet]!)}`]);
  const eights = top(st.eights, 2);
  if (eights !== null) facts.push(['Eights', `${names[eights]} played ${st.eights[eights]} of them`]);
  if (facts.length) root.append(h('div', { class: 'ep-facts' }, ...facts.slice(0, 4).map(([t, x]) => h('p', {}, h('b', { text: t }), h('span', { text: x })))));
  root.append(h('div', {}, h('h4', { text: v.round > 1 ? 'Left in hand in the last round' : 'Left in hand' }), leftovers(v, names, me)));
  return root;
}
