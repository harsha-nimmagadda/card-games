/** Results: time and moves against the best so far, the streak, and how the deal went. */
import { h } from '../../ui/dom';
import type { ResultsCtx } from '../types';
import { cardsHome, formatScore, formatTime, type SolitaireView } from './engine';
import { lastChange, modeKey, modeText } from './records';

export function renderResults(rc: ResultsCtx<SolitaireView>): HTMLElement {
  const v = rc.view;
  const root = h('div', { class: 'ws-res' });
  const ch = lastChange();
  const best = ch?.records.best[modeKey(v.settings)];
  const box = (title: string, big: string, small: string, star = false) =>
    h('section', { class: star ? 'new' : '' }, h('h4', { text: title }), h('p', { class: 'big', text: big }), h('p', { class: 'small-line', text: small }));

  if (!v.won) {
    const n = cardsHome(v);
    const bar = h('div', { class: 'ws-progress', attrs: { role: 'img', 'aria-label': `${n} of 52 cards home` } }, h('i'));
    (bar.firstElementChild as HTMLElement).style.width = `${(n / 52) * 100}%`;
    root.append(bar);
    root.append(h('p', { class: 'ws-line', text: v.deal === 'proven' ? 'This deal could have been won. Next time, Hint can show a way.' : v.deal === 'random' ? 'It was a random deal: about one in five cannot be won at all.' : 'It was not proven that this deal can be won.' }));
  }
  const grid = h('div', { class: 'ws-grid' });
  const versus = (isNew: boolean, old: string | null) => (!v.won ? (old ? `Best ${old}` : 'No win yet') : isNew ? (ch?.first ? 'First win' : '★ New best') : old ? `Best ${old}` : '');
  grid.append(
    box('Time', formatTime(v.elapsedMs), versus(!!ch?.newTime, best ? formatTime(best.ms) : null), !!ch?.newTime),
    box('Moves', String(v.moves), versus(!!ch?.newMoves, best ? String(best.moves) : null), !!ch?.newMoves),
  );
  if (ch) {
    const r = ch.records;
    grid.append(
      box('Wins in a row', String(r.streak), v.won ? `Longest ${r.longest}` : ch.endedStreak ? `It was ${ch.endedStreak}` : `Longest ${r.longest}`, v.won && r.streak === r.longest && r.streak > 1),
      box('Deals won', String(r.won), `of ${r.played} played`),
    );
  }
  root.append(grid);
  const help = [v.hints ? `${v.hints} ${v.hints === 1 ? 'hint' : 'hints'}` : 'no hints', v.undos ? `${v.undos} taken back` : 'nothing taken back'].join(', ');
  root.append(h('p', { class: 'ws-line', text: `Score ${formatScore(v.score, v.settings.scoring)}, ${help}.` }), h('p', { class: 'ws-line', text: `Best results are kept for each way of playing. This was: ${modeText(v.settings)}.` }));
  return root;
}
