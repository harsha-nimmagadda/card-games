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

/** Home-card icon: Q♠ and ♥ cards with gold accent. viewBox 0 0 100 100. */
const icon = `
  <rect x="17" y="20" width="42" height="58" rx="5" fill="#fdfcf7" stroke="#222" stroke-width="2" transform="rotate(-12 38 49)"/>
  <text x="27" y="39" font-family="Georgia,serif" font-weight="700" font-size="15" fill="#161616" transform="rotate(-12 38 49)">Q</text>
  <path d="M36 44 c-4 5 -9 8 -9 13 c0 4 3 6 6 6 c2 0 3 -1 3 -2 c0 3 -2 5 -4 7 h8 c-2 -2 -4 -4 -4 -7 c0 1 1 2 3 2 c3 0 6 -2 6 -6 c0 -5 -5 -8 -9 -13z" fill="#161616" transform="rotate(-12 38 49)"/>
  <rect x="41" y="20" width="42" height="58" rx="5" fill="#fdfcf7" stroke="#222" stroke-width="2" transform="rotate(11 62 49)"/>
  <rect x="44" y="23" width="36" height="52" rx="3" fill="none" stroke="#e8b64c" stroke-width="1.3" transform="rotate(11 62 49)"/>
  <path d="M62 63 c-9 -8 -14 -13 -14 -19 c0 -5 4 -8 8 -8 c3 0 5 2 6 4 c1 -2 3 -4 6 -4 c4 0 8 3 8 8 c0 6 -5 11 -14 19z" fill="#c8102e" transform="rotate(11 62 49)"/>`;

const game: GameDef<HeartsState, HeartsAction, HeartsView, HeartsSettings> = {
  id: 'hearts',
  name: 'Hearts',
  blurb: 'Avoid hearts and the Queen of Spades — or take them all to shoot the moon.',
  rules: [
    'Four players receive 13 cards each. Before play, pass 3 cards left, right, across, then none (repeating).',
    'The holder of the 2♣ leads the first trick. Players must follow suit if able.',
    'Hearts cannot be led until a heart or the Q♠ has been played, unless you hold only hearts.',
    'When "No points on the first trick" is enabled, you cannot play a heart or Q♠ on trick 1 unless you have nothing else.',
    'Highest card of the led suit wins the trick. Each heart is 1 point and the Q♠ is 13 points.',
    'Shoot the Moon: take all 13 hearts and the Q♠ in one hand to score 0 while everyone else gets +26.',
    'When someone reaches the target score (50 or 100) at the end of a hand, the lowest score wins.',
  ],
  minPlayers: 4,
  maxPlayers: 4,
  hiddenInfo: true,
  order: 50,
  icon,
  settings: {
    defaults: DEFAULT_SETTINGS,
    parse: parseSettings,
    summary: (s) => `To ${s.target} pts · ${s.noPointsFirstTrick ? 'no pts 1st trick' : 'pts allowed 1st trick'}`,
    form(get, set, disabled) {
      return h(
        'div',
        { class: 'settings-form' },
        segmented<50 | 100>(
          'Play to',
          [
            { value: 50, text: '50 pts', sub: 'Quick' },
            { value: 100, text: '100 pts', sub: 'Standard' },
          ],
          () => get().target,
          (target) => set({ ...get(), target }),
          { disabled },
        ),
        toggle(
          'No points on the first trick',
          () => get().noPointsFirstTrick,
          (noPointsFirstTrick) => set({ ...get(), noPointsFirstTrick }),
          { disabled, hint: 'Hearts and Q♠ cannot be played on trick 1 unless forced.' },
        ),
      );
    },
  },
  engine,
  createUI: lazyUI(() => import('./ui').then((m) => m.createUI)),
};

export default game;
