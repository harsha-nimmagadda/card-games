/**
 * Coach marks: a few short tips over the table the first time a game is opened, and again from its "?" button.
 * Unstyled apart from class names (.coach...), so each game dresses it in its own theme.css.
 */
import { h } from './dom';
import { readStore, writeStore } from './storage';
import { button } from './widgets';

export interface CoachStep {
  title: string;
  text: string;
}

export function createCoach(mount: HTMLElement, storeKey: string, steps: CoachStep[]): { el: HTMLElement; show: () => void } {
  const el = h('div', { class: 'coach', attrs: { role: 'dialog', 'aria-label': 'Tips', hidden: '' } });
  const done = () => {
    el.hidden = true;
    writeStore(storeKey, '1');
  };
  const show = (i: number) => {
    const s = steps[i]!;
    const last = i === steps.length - 1;
    el.hidden = false;
    el.replaceChildren(
      h('p', { class: 'coach-step', text: s.title }),
      h('p', { class: 'coach-text', text: s.text }),
      h(
        'div',
        { class: 'coach-row' },
        button('Skip', done, 'small'),
        h('span', { class: 'coach-dots', text: steps.map((_, k) => (k === i ? '●' : '○')).join(' '), attrs: { 'aria-label': `Tip ${i + 1} of ${steps.length}` } }),
        button(last ? 'Got it' : 'Next', () => (last ? done() : show(i + 1)), 'small primary'),
      ),
    );
  };
  mount.append(el);
  if (readStore(storeKey) !== '1') show(0);
  return { el, show: () => show(0) };
}
