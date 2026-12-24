import '@fontsource/cormorant-infant/latin-700.css';
import '@fontsource/alegreya-sans/latin-500.css';
import '@fontsource/alegreya-sans/latin-700.css';
import '@fontsource/alegreya-sans/latin-800.css';
import './theme.css';
import { h } from '../../ui/dom';
import { segmented, toggle } from '../../ui/widgets';
import { lazyUI } from '../lazyUI';
import type { GameDef } from '../types';
import {
  DEFAULT_SETTINGS,
  engine,
  parseSettings,
  type HeartsAction,
  type HeartsSettings,
  type HeartsState,
  type HeartsView,
} from './engine';
import { renderHero } from './hero';
import { renderResults } from './results';

/** Home-card icon: a pressed rose with thorns on an album page. viewBox 0 0 100 100. */
const icon = `
  <rect x="4" y="4" width="92" height="92" rx="16" fill="#4a1626"/><rect x="13" y="13" width="74" height="74" rx="4" fill="#f3e9df"/><rect x="17" y="17" width="66" height="66" fill="none" stroke="#c9a35a" stroke-width="1.500"/>
  <path d="M50 80Q56 64 50 46" fill="none" stroke="#2a1a2e" stroke-width="4" stroke-linecap="round"/><path d="M53 76L66 70L54 67ZM53 68L41 62L53 59Z" fill="#2a1a2e"/>
  <g stroke="#4a1626" stroke-width="1.600"><circle cx="61.2" cy="38.0" r="8.8" fill="#b8405e"/><circle cx="53.5" cy="48.7" r="8.8" fill="#b8405e"/><circle cx="40.9" cy="44.6" r="8.8" fill="#b8405e"/><circle cx="40.9" cy="31.4" r="8.8" fill="#b8405e"/><circle cx="53.5" cy="27.3" r="8.8" fill="#b8405e"/><circle cx="55.6" cy="41.8" r="6.8" fill="#d98a9b"/><circle cx="48.1" cy="44.5" r="6.8" fill="#d98a9b"/><circle cx="43.2" cy="38.2" r="6.8" fill="#d98a9b"/><circle cx="47.7" cy="31.6" r="6.8" fill="#d98a9b"/><circle cx="55.4" cy="33.8" r="6.8" fill="#d98a9b"/><circle cx="50" cy="38" r="6.0" fill="#b8405e"/></g>`;

const game: GameDef<HeartsState, HeartsAction, HeartsView, HeartsSettings> = {
  id: 'hearts',
  name: 'Hearts',
  blurb: 'Leave the roses alone and dodge the queen of spades, or dare to take every last one.',
  rules: [
    'Everyone gets 13 cards. First you pass three of them: to the left in the first hand, then to the right, then across, and in the fourth hand nobody passes. Then it starts over.',
    'Whoever has the 2♣ opens with it. Play a card of the suit that was led if you have one; otherwise play any card.',
    'The highest card of the suit that was led takes all four cards and leads the next trick.',
    'You may not lead a heart until a heart or the Q♠ has been played (hearts are broken), unless you have nothing but hearts.',
    'Each heart you take is 1 point and the Q♠ is 13 points.',
    'With “No points in the first trick”, hearts and the Q♠ may not be played on the first trick unless you have nothing else.',
    'Shooting the moon: take all 13 hearts and the Q♠ in one hand and you get 0 points, while everyone else gets 26.',
    'When somebody reaches 50 or 100 points at the end of a hand, the lowest score wins.',
  ],
  minPlayers: 4,
  maxPlayers: 4,
  hiddenInfo: true,
  order: 50,
  icon,
  settings: {
    defaults: DEFAULT_SETTINGS,
    parse: parseSettings,
    summary: (s) => `Ends at ${s.target} points · ${s.noPointsFirstTrick ? 'No points' : 'Points allowed'} in the first trick`,
    form(get, set, disabled) {
      return h(
        'div',
        { class: 'settings-form' },
        segmented<50 | 100>(
          'Ends at',
          [
            { value: 50, text: '50 points', sub: 'Quick' },
            { value: 100, text: '100 points', sub: 'Standard' },
          ],
          () => get().target,
          (target) => set({ ...get(), target }),
          { disabled },
        ),
        toggle(
          'No points in the first trick',
          () => get().noPointsFirstTrick,
          (noPointsFirstTrick) => set({ ...get(), noPointsFirstTrick }),
          { disabled, hint: 'Hearts and Q♠ stay in hand unless you have nothing else' },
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
