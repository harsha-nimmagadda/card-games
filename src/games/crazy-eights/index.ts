import { h } from '../../ui/dom';
import { segmented, toggle } from '../../ui/widgets';
import { lazyUI } from '../lazyUI';
import type { GameDef } from '../types';
import {
  DEFAULT_SETTINGS,
  engine,
  parseSettings,
  type CEAction,
  type CESettings,
  type CEState,
  type CEView,
  type ScoringMode,
} from './engine';

/** Home-card icon: fanned Ruby & Sky action cards with gold accent. viewBox 0 0 100 100. */
const icon = `
  <g transform="rotate(-14 38 52)">
    <rect x="16" y="20" width="42" height="60" rx="6" fill="#fdfcf7" stroke="#222" stroke-width="2"/>
    <rect x="20" y="24" width="34" height="52" rx="4" fill="#d93a3a"/>
    <text x="37" y="57" text-anchor="middle" font-family="Segoe UI,sans-serif" font-weight="900" font-size="22" fill="#fff" stroke="#111" stroke-width="1.4">+2</text>
  </g>
  <g transform="rotate(11 62 48)">
    <rect x="40" y="18" width="42" height="60" rx="6" fill="#fdfcf7" stroke="#222" stroke-width="2"/>
    <rect x="44" y="22" width="34" height="52" rx="4" fill="#2f7fd9"/>
    <text x="61" y="57" text-anchor="middle" font-family="Segoe UI,sans-serif" font-weight="900" font-size="28" fill="#fff" stroke="#111" stroke-width="1.5">8</text>
  </g>
  <circle cx="50" cy="76" r="10" fill="#1f2533" stroke="#e8b64c" stroke-width="2"/>
  <path d="M50 76 L50 67 A9 9 0 0 1 59 76 Z" fill="#2f7fd9"/>
  <path d="M50 76 L59 76 A9 9 0 0 1 50 85 Z" fill="#3aa856"/>
  <path d="M50 76 L50 85 A9 9 0 0 1 41 76 Z" fill="#f2b632"/>
  <path d="M50 76 L41 76 A9 9 0 0 1 50 67 Z" fill="#d93a3a"/>`;

const game: GameDef<CEState, CEAction, CEView, CESettings> = {
  id: 'crazy-eights',
  name: 'Crazy Eights',
  blurb: 'Match colours or symbols, dodge draw penalties, and call Last card!',
  rules: [
    'Each player starts with 7 cards. Match the top discard card by colour, number, or symbol — or play a Wild.',
    'Wilds let you choose the active colour (Ruby, Sun, Leaf, or Sky).',
    'Skip skips the next player; Reverse flips direction (acts as Skip with 2 players); Draw Two forces the next player to draw 2 and lose their turn.',
    'With Strict +4 on, Wild +4 can only be played when you hold no card of the current colour.',
    'With Stacking on, you can answer +2 with +2 (or +4 with +4) to pass the combined penalty along.',
    'Can’t or don’t want to play? Draw 1 card. If it’s playable, you may play it right away or keep it and pass.',
    'Tap "Last card!" before playing your second-to-last card — otherwise anyone can Catch! you for +2 cards before the next play or draw.',
    'First out wins the round and scores the cards left in opponents’ hands (numbers face value, actions 20, Wilds 50).',
  ],
  minPlayers: 2,
  maxPlayers: 6,
  hiddenInfo: true,
  order: 40,
  icon,
  settings: {
    defaults: DEFAULT_SETTINGS,
    parse: parseSettings,
    summary: (s) => {
      const parts = [s.scoring === '500' ? 'First to 500' : 'Single round'];
      if (s.strictWild4) parts.push('Strict +4');
      if (s.stacking) parts.push('Stacking');
      return parts.join(' · ');
    },
    form(get, set, disabled) {
      return h(
        'div',
        { class: 'settings-form' },
        segmented<ScoringMode>(
          'Scoring',
          [
            { value: 'single', text: 'Single round', sub: 'First out wins' },
            { value: '500', text: 'First to 500', sub: 'Points across rounds' },
          ],
          () => get().scoring,
          (scoring) => set({ ...get(), scoring }),
          { disabled },
        ),
        h(
          'div',
          { class: 'toggles' },
          toggle(
            'Strict +4',
            () => get().strictWild4,
            (strictWild4) => set({ ...get(), strictWild4 }),
            { disabled, hint: 'Wild +4 only legal when holding no card of the current colour' },
          ),
          toggle(
            'Stack +2 / +4',
            () => get().stacking,
            (stacking) => set({ ...get(), stacking }),
            { disabled, hint: 'Answer +2 with +2 or +4 with +4 to pass the penalty' },
          ),
        ),
      );
    },
  },
  engine,
  createUI: lazyUI(() => import('./ui').then((m) => m.createUI)),
};

export default game;
