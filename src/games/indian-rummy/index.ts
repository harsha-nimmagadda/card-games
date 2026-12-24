import '@fontsource/khand/latin-500.css';
import '@fontsource/khand/latin-600.css';
import '@fontsource/khand/latin-700.css';
import '@fontsource/sanchez/latin-400.css';
import './theme.css';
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
import { renderHero } from './hero';
import { renderResults } from './results';

/** Home-card icon: a run of cards by a barred train window. viewBox 0 0 100 100. */
const icon = `
  <rect x="10" y="12" width="80" height="50" rx="8" fill="#9ed0e0"/>
  <path d="M10 48Q30 34 50 44T90 42V54a8 8 0 0 1-8 8H18a8 8 0 0 1-8-8Z" fill="#6f9d4f"/>
  <path d="M10 28H90M10 45H90" stroke="#5c6670" stroke-width="3"/>
  <rect x="10" y="12" width="80" height="50" rx="8" stroke="#5c6670" stroke-width="5"/>
  <rect x="18" y="42" width="30" height="44" rx="4" fill="#fff8e6" stroke="#3a2110" stroke-width="2" transform="rotate(-12 33 64)"/>
  <rect x="35" y="39" width="30" height="44" rx="4" fill="#fff8e6" stroke="#3a2110" stroke-width="2"/>
  <rect x="52" y="42" width="30" height="44" rx="4" fill="#fff8e6" stroke="#3a2110" stroke-width="2" transform="rotate(12 67 64)"/>
  <path d="M67 74C59 67 55 63 55 58C55 51 64 50 67 57C70 50 79 51 79 58C79 63 75 67 67 74Z" fill="#8f2d24" transform="rotate(12 67 64)"/>
  <path d="M6 88H94" stroke="#8a4b2d" stroke-width="7"/>`;

const game: GameDef<IRState, IRAction, IRView, IRSettings> = {
  id: 'indian-rummy',
  name: 'Indian Rummy',
  blurb: '13-card rummy: build runs and sets, mind the jokers, keep your points low.',
  rules: [
    'Everyone gets 13 cards. One more card is turned up: its rank is wild, so every card of that rank is a joker (Aces if a printed joker turns up).',
    'On your turn, take one card from the closed deck or the top of the open pile, then throw one card onto the open pile.',
    'A card you just took from the open pile cannot be thrown again in the same turn. A joker that somebody threw cannot be picked up; only the card turned up at the start may be taken if it is a joker.',
    'A run is 3 or more cards of one suit in order (A-2-3 and Q-K-A are fine, K-A-2 is not). A pure run has no joker standing in for another card.',
    'A set is 3 or 4 cards of the same rank in different suits. Jokers may fill gaps in runs and sets.',
    'To win the deal, put 13 cards into runs and sets, with at least two runs and one of them pure. Then choose the spare 14th card and tap Declare.',
    'Declaring a hand that is not complete costs 80 points and ends the deal for you.',
    'Bad hand? You may drop, but only before you draw. It costs 20 points on your first turn and 40 later (25 and 50 in Pool 201).',
    'When somebody declares, the others count their loose cards: A, K, Q, J and 10 are 10 points, 2 to 9 their number, jokers 0, at most 80. Without a pure run every card counts; without a second run everything outside the pure run counts.',
    'Pool: reach 101 (or 201) points and you are out; the last one left wins. 2 or 3 deals: the lowest total wins.',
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
            { value: 'pool101', text: 'Pool 101', sub: 'Out at 101' },
            { value: 'pool201', text: 'Pool 201', sub: 'Out at 201' },
            { value: 'deals2', text: '2 Deals', sub: 'Lowest total' },
            { value: 'deals3', text: '3 Deals', sub: 'Lowest total' },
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
  renderHero,
  renderResults,
  createUI: lazyUI(() => import('./ui').then((m) => m.createUI)),
};

export default game;
