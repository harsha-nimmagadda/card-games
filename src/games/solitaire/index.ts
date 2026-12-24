import { h } from '../../ui/dom';
import { segmented, toggle } from '../../ui/widgets';
import { lazyUI } from '../lazyUI';
import type { GameDef } from '../types';
import {
  DEFAULT_SETTINGS,
  engine,
  parseSettings,
  type DrawMode,
  type ScoringMode,
  type SolitaireAction,
  type SolitaireSettings,
  type SolitaireState,
  type SolitaireView,
} from './engine';

/** Home-card icon: cascading Klondike cards with Ace of Hearts and gold crown accent. viewBox 0 0 100 100. */
const icon = `
  <rect x="14" y="18" width="32" height="44" rx="4" fill="#a3162c" stroke="#222" stroke-width="1.5"/>
  <rect x="18" y="22" width="24" height="36" rx="2" fill="none" stroke="#f0d58a" stroke-width="1.2"/>
  <rect x="34" y="24" width="32" height="44" rx="4" fill="#fdfcf7" stroke="#222" stroke-width="1.5"/>
  <text x="41" y="39" font-family="Georgia,serif" font-weight="700" font-size="13" fill="#161616">K</text>
  <rect x="52" y="36" width="34" height="46" rx="4" fill="#fdfcf7" stroke="#222" stroke-width="1.5"/>
  <text x="58" y="51" font-family="Georgia,serif" font-weight="700" font-size="13" fill="#c8102e">A</text>
  <path d="M69 65 c-4-5-9-5-9-1 c0 5 9 10 9 10 s9-5 9-10 c0-4-5-4-9 1z" fill="#c8102e"/>
  <rect x="14" y="68" width="26" height="14" rx="3" fill="none" stroke="#e8b64c" stroke-width="1.6" stroke-dasharray="3 2"/>`;

const game: GameDef<SolitaireState, SolitaireAction, SolitaireView, SolitaireSettings> = {
  id: 'solitaire',
  name: 'Klondike Solitaire',
  blurb: 'Build four suit foundations from Ace to King.',
  rules: [
    'Build the four foundations up by suit from Ace to King.',
    'On the tableau, stack cards in alternating colours and descending rank (only Kings on empty columns).',
    'Tap the stock to draw 1 or 3 cards to the waste; tap the empty stock to recycle.',
    'Tap any card to auto-move it to the best spot, double-tap for foundations, or drag stacks between piles.',
    'Standard scoring awards points for moves, flips, and speed; Vegas starts at -$52 and pays $5 per foundation card.',
    'About 1 in 5 random Klondike deals cannot be won at all. "Winnable deals only" (on by default) only deals games a solver has finished.',
  ],
  minPlayers: 1,
  maxPlayers: 1,
  hiddenInfo: false,
  order: 70,
  icon,
  settings: {
    defaults: DEFAULT_SETTINGS,
    parse: parseSettings,
    summary: (s) => `Draw ${s.draw} · ${s.scoring === 'vegas' ? 'Vegas' : 'Standard'}${s.winnable ? ' · Winnable' : ''}`,
    form(get, set, disabled) {
      return h(
        'div',
        { class: 'settings-form' },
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
        toggle(
          'Winnable deals only',
          () => get().winnable,
          (winnable) => set({ ...get(), winnable }),
          { disabled, hint: 'Only deal games the solver can finish' },
        ),
      );
    },
  },
  engine,
  createUI: lazyUI(() => import('./ui').then((m) => m.createUI)),
};

export default game;
