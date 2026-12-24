import { h } from '../../ui/dom';
import { segmented } from '../../ui/widgets';
import { lazyUI } from '../lazyUI';
import type { GameDef } from '../types';
import {
  DEFAULT_SETTINGS,
  engine,
  modeConfig,
  parseSettings,
  type IRAction,
  type IRMode,
  type IRSettings,
  type IRState,
  type IRView,
  type TurnTimer,
} from './engine';

/** Home-card icon: fanned cards with a red suit and gold wild-joker star. viewBox 0 0 100 100. */
const icon = `
  <rect x="16" y="22" width="38" height="54" rx="5" fill="#fdfcf7" stroke="#222" stroke-width="2" transform="rotate(-14 35 49)"/>
  <rect x="30" y="18" width="38" height="54" rx="5" fill="#fdfcf7" stroke="#222" stroke-width="2" transform="rotate(-1 49 45)"/>
  <rect x="44" y="20" width="38" height="54" rx="5" fill="#fdfcf7" stroke="#222" stroke-width="2" transform="rotate(12 63 47)"/>
  <text x="39" y="40" font-family="Georgia,serif" font-weight="700" font-size="14" fill="#161616" transform="rotate(-1 49 45)">A</text>
  <path d="M52 29 l3 7 7 1-5 5 1 7-6-3-6 3 1-7-5-5 7-1z" fill="#e8b64c" stroke="#161616" stroke-width="1.2" transform="rotate(12 63 47)"/>
  <text x="54" y="64" font-family="Georgia,serif" font-weight="700" font-size="16" fill="#c8102e" transform="rotate(12 63 47)">♥</text>`;

const game: GameDef<IRState, IRAction, IRView, IRSettings> = {
  id: 'indian-rummy',
  name: 'Indian Rummy',
  blurb: '13-card rummy: pure sequences, wild jokers, and low-score survival.',
  rules: [
    'Each player is dealt 13 cards. One card is turned up as the wild joker (its rank in any suit is wild; if a printed joker is cut, Aces are wild).',
    'On your turn, draw one card from the closed deck or the top of the open pile, then discard one card.',
    'A sequence is 3+ consecutive cards of the same suit (A-2-3 or Q-K-A, no K-A-2 wrap). A pure sequence uses no jokers.',
    'A set is 3 or 4 cards of the same rank and different suits (jokers may substitute).',
    'To declare, group all 13 remaining cards into valid melds with at least 2 sequences, at least 1 pure, and tap Declare with your finishing discard.',
    'Declaring invalidly costs 80 points and removes you from the deal. Dropping costs 20 (25 in Pool 201) before your first draw, or 40 (50) later.',
    'Points: A/K/Q/J/10 = 10, 2–9 = face value, jokers = 0, capped at 80. No pure sequence = all cards count; 1 pure sequence only = all other cards count.',
  ],
  minPlayers: 2,
  maxPlayers: 6,
  hiddenInfo: true,
  order: 20,
  icon,
  settings: {
    defaults: DEFAULT_SETTINGS,
    parse: parseSettings,
    summary: (s) => `${modeConfig(s.mode).label}${s.turnTimer > 0 ? ` · ${s.turnTimer}s timer` : ''}`,
    form(get, set, disabled) {
      return h(
        'div',
        { class: 'settings-form' },
        segmented<IRMode>(
          'Mode',
          [
            { value: 'pool101', text: 'Pool 101', sub: '20/40 drop' },
            { value: 'pool201', text: 'Pool 201', sub: '25/50 drop' },
            { value: 'deals2', text: '2 Deals', sub: 'Low total' },
            { value: 'deals3', text: '3 Deals', sub: 'Low total' },
          ],
          () => get().mode,
          (mode) => set({ ...get(), mode }),
          { disabled },
        ),
        segmented<TurnTimer>(
          'Turn timer',
          [
            { value: 0, text: 'Off' },
            { value: 30, text: '30 s' },
            { value: 45, text: '45 s' },
          ],
          () => get().turnTimer,
          (turnTimer) => set({ ...get(), turnTimer }),
          { disabled },
        ),
      );
    },
  },
  engine,
  createUI: lazyUI(() => import('./ui').then((m) => m.createUI)),
};

export default game;
