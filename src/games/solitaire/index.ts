import '@fontsource/averia-serif-libre/latin-700.css';
import '@fontsource/bitter/latin-500.css';
import '@fontsource/bitter/latin-600.css';
import '@fontsource/bitter/latin-700.css';
import './theme.css';
import { h } from '../../ui/dom';
import { segmented, toggle } from '../../ui/widgets';
import { lazyUI } from '../lazyUI';
import type { GameDef } from '../types';
import {
  DEFAULT_SETTINGS,
  engine,
  parseSettings,
  type DrawMode,
  type EmptyRule,
  type ScoringMode,
  type SolitaireAction,
  type SolitaireSettings,
  type SolitaireState,
  type SolitaireView,
} from './engine';
import { tableHabits } from './habits';
import { renderHero } from './hero';
import { renderResults } from './results';

/** Home-card icon: a rainy window over a card on linen. viewBox 0 0 100 100. */
const icon = `
  <rect x="4" y="4" width="92" height="92" rx="16" fill="#d9cdb4"/><path d="M4 56V20Q4 4 20 4H80Q96 4 96 20V56Z" fill="#7d98a0"/><path d="M4 56V46Q30 34 54 45T96 42V56Z" fill="#6b7f5e"/>
  <path d="M20 14l-3 11M36 22l-3 11M66 12l-3 11M82 24l-3 11" stroke="#eef4f4" stroke-width="2.500"/><path d="M50 4V54" stroke="#8a6a48" stroke-width="6"/><path d="M4 57H96" stroke="#5f4730" stroke-width="6"/>
  <g transform="rotate(-8 50 62)"><rect x="33" y="34" width="38" height="53" rx="5" fill="#fbf6ea" stroke="#5f4730" stroke-width="2"/><text x="37" y="53" font-family="Georgia,serif" font-weight="700" font-size="20" fill="#a8372a">A</text><path d="M52 81C42 72 40 68 40 64Q41 58 46 59Q50 60 52 64Q54 60 58 59Q63 58 64 64C64 68 62 72 52 81Z" fill="#a8372a"/></g>`;

const game: GameDef<SolitaireState, SolitaireAction, SolitaireView, SolitaireSettings> = {
  id: 'solitaire',
  name: 'Klondike Solitaire',
  blurb: 'A quiet hour by a rainy window: bring four suits home, from ace to king.',
  rules: [
    'Bring all 52 cards to the four home piles: one pile per suit, from ace up to king.',
    'In the columns, stack downwards with red and black taking turns: a black 6 on a red 7. Cards that lie in order move together.',
    'When a column is empty, only a king (with the cards on it) may go there. If you find that too strict, set “Empty columns take” to “Any card”.',
    'Tap the stock to turn 1 or 3 cards. Only the top card of the waste can be played. When the stock is used up, tap it again to go through once more.',
    'Tap a card to send it to the best place it fits, or drag it. A card at home can be dragged back to a column.',
    'With “Only deals that can be won”, every deal marked ✓ was played to the end by a solver before you get it. Should none be found, the mark says so. A random deal cannot be won about one time in five.',
    'Standard scoring: 10 points for a card brought home, 5 for a card turned over or played from the waste, minus 15 for taking a card back from home, minus 100 for going through the stock again when you draw 1. A win adds a time bonus.',
    'Vegas scoring: a deal costs $52 and each card at home pays $5. You may go through the stock once when you draw 1, and three times when you draw 3.',
    'A deal you give up, replace or leave after your first move counts as not won and ends your run of wins. The clock stands still while the app is in the background or the menu is open.',
    'Keys: arrows and Enter play a card, space turns the stock, Z takes back, H gives a hint, F sends everything home.',
  ],
  minPlayers: 1,
  maxPlayers: 1,
  hiddenInfo: false,
  order: 70,
  icon,
  settings: {
    defaults: DEFAULT_SETTINGS,
    parse: parseSettings,
    summary: (s) => `Draw ${s.draw} · ${s.scoring === 'vegas' ? 'Vegas' : 'Standard'}${s.empty === 'any' ? ' · Any card on empty columns' : ''}${s.winnable ? ' · Can be won' : ''}`,
    form(get, set, disabled) {
      return h(
        'div',
        { class: 'settings-form' },
        toggle(
          'Only deals that can be won',
          () => get().winnable,
          (winnable) => set({ ...get(), winnable }),
          { disabled, hint: 'A solver has won each deal before you get it' },
        ),
        segmented<EmptyRule>(
          'Empty columns take',
          [
            { value: 'king', text: 'Only kings', sub: 'Classic' },
            { value: 'any', text: 'Any card', sub: 'Much easier' },
          ],
          () => get().empty,
          (empty) => set({ ...get(), empty }),
          { disabled },
        ),
        segmented<string>(
          'Draw',
          [
            { value: '1', text: 'Draw 1', sub: 'Easier' },
            { value: '3', text: 'Draw 3', sub: 'Classic' },
          ],
          () => String(get().draw),
          (x) => set({ ...get(), draw: (Number(x) === 3 ? 3 : 1) as DrawMode }),
          { disabled },
        ),
        segmented<ScoringMode>(
          'Scoring',
          [
            { value: 'standard', text: 'Standard' },
            { value: 'vegas', text: 'Vegas', sub: 'Limited passes' },
          ],
          () => get().scoring,
          (scoring) => set({ ...get(), scoring }),
          { disabled },
        ),
        tableHabits(() => undefined),
      );
    },
  },
  engine,
  renderHero,
  renderResults,
  createUI: lazyUI(() => import('./ui').then((m) => m.createUI)),
};

export default game;
