import '@fontsource/staatliches/latin-400.css';
import '@fontsource/cabin/latin-500.css';
import '@fontsource/cabin/latin-600.css';
import '@fontsource/cabin/latin-700.css';
import './theme.css';
import { h } from '../../ui/dom';
import { segmented, toggle } from '../../ui/widgets';
import { lazyUI } from '../lazyUI';
import type { GameDef } from '../types';
import {
  DEFAULT_SETTINGS,
  engine,
  parseSettings,
  type SpadesAction,
  type SpadesSettings,
  type SpadesState,
  type SpadesView,
} from './engine';
import { renderHero } from './hero';
import { renderResults } from './results';

/** Home-card icon: a record with a spade label, half out of its sleeve. viewBox 0 0 100 100. */
const icon = `
  <rect x="4" y="4" width="92" height="92" rx="16" fill="#16324f"/>
  <circle cx="60" cy="50" r="33" fill="#1c1c22" stroke="#9db4cc"/><circle cx="60" cy="50" r="27" fill="none" stroke="#9db4cc" stroke-opacity=".5"/><circle cx="60" cy="50" r="22" fill="none" stroke="#9db4cc" stroke-opacity=".5"/>
  <circle cx="60" cy="50" r="15" fill="#f08a24"/><path transform="translate(60 50) scale(.19)" d="M0-50C-10-32-48-12-48 12C-48 30-32 38-20 38C-10 38-4 32-3 28Q-6 42-18 50H18Q6 42 3 28C4 32 10 38 20 38C32 38 48 30 48 12C48-12 10-32 0-50Z" fill="#1c1c22"/>
  <rect x="11" y="17" width="33" height="66" fill="#f4ecd8"/><path d="M16 76V56H20V76ZM23 76V42H27V76ZM30 76V50H34V76ZM37 76V34H41V76Z" fill="#16324f"/><path d="M23 76V42H27V76Z" fill="#f08a24"/>`;

const game: GameDef<SpadesState, SpadesAction, SpadesView, SpadesSettings> = {
  id: 'spades',
  name: 'Spades',
  blurb: 'Two against two: call your tricks, take them together, and don’t overdo it.',
  rules: [
    'You and the player across from you are partners. Everyone gets 13 cards.',
    'Starting left of the dealer, everyone bids how many tricks they will take. Your bid and your partner’s are added up.',
    'Play a card of the suit that was led if you have one; otherwise play any card. The highest card of that suit wins, but any spade beats it, and the highest spade beats all.',
    'You may not lead a spade until one has been played, unless you have nothing but spades.',
    'Keep the bid: 10 points for each trick bid, and 1 for each extra trick. Miss it: lose 10 points for each trick bid.',
    'Extra tricks are called bags. Every ten bags cost 100 points.',
    'Nil is a bid of no tricks at all: 100 points if you manage it, 100 off if you take even one. Tricks taken by a failed Nil count as bags and do not help your partner’s bid.',
    'The first side to reach 300 or 500 points wins. A side that falls to −200 loses.',
  ],
  minPlayers: 4,
  maxPlayers: 4,
  hiddenInfo: true,
  order: 55,
  icon,
  settings: {
    defaults: DEFAULT_SETTINGS,
    parse: parseSettings,
    summary: (s) => `First to ${s.target} · ${s.nil ? 'Nil allowed' : 'No Nil'} · ${s.bagsPenalty ? 'Ten bags cost 100' : 'Bags are free'}`,
    form(get, set, disabled) {
      return h(
        'div',
        { class: 'settings-form' },
        segmented<300 | 500>(
          'First to',
          [
            { value: 300, text: '300 points', sub: 'Quick' },
            { value: 500, text: '500 points', sub: 'Standard' },
          ],
          () => get().target,
          (target) => set({ ...get(), target }),
          { disabled },
        ),
        h(
          'div',
          { class: 'toggles' },
          toggle('Nil bids', () => get().nil, (nil) => set({ ...get(), nil }), {
            disabled,
            hint: 'Bid no tricks at all, for plus or minus 100',
          }),
          toggle('Bag penalty', () => get().bagsPenalty, (bagsPenalty) => set({ ...get(), bagsPenalty }), {
            disabled,
            hint: 'Every ten extra tricks cost 100 points',
          }),
        ),
      );
    },
  },
  engine,
  renderHero,
  renderResults,
  createUI: lazyUI(() => import('./ui').then((m) => m.createUI)),
};

export default game;
