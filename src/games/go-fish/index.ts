import { h } from '../../ui/dom';
import { segmented } from '../../ui/widgets';
import { lazyUI } from '../lazyUI';
import type { GameDef } from '../types';
import { DEFAULT_SETTINGS, engine, parseSettings, type GFAction, type GFSettings, type GFState, type GFView } from './engine';

/** Home-card icon: a fish over two cards. viewBox 0 0 100 100. */
const icon = `
  <rect x="18" y="22" width="40" height="56" rx="5" fill="#fdfcf7" stroke="#333" stroke-width="1.5" transform="rotate(-12 38 50)"/>
  <rect x="40" y="20" width="40" height="56" rx="5" fill="#fdfcf7" stroke="#333" stroke-width="1.5" transform="rotate(10 60 48)"/>
  <text x="50" y="44" font-family="Georgia,serif" font-weight="700" font-size="16" fill="#c8102e" transform="rotate(10 60 48)">7</text>
  <path d="M30 70 q14 -14 30 0 q-16 14 -30 0z" fill="#38bdf8" stroke="#0c4a6e" stroke-width="2"/>
  <path d="M60 70 l10 -8 v16z" fill="#38bdf8" stroke="#0c4a6e" stroke-width="2"/>
  <circle cx="37" cy="68" r="2" fill="#0c4a6e"/>`;

const game: GameDef<GFState, GFAction, GFView, GFSettings> = {
  id: 'go-fish',
  name: 'Go Fish',
  blurb: 'Ask for cards, fish from the pond, collect books of four.',
  rules: [
    'On your turn, pick a rank you hold and ask another player for it.',
    'If they have any, they hand them all over and you go again.',
    'If not: "Go fish!" Draw a card. Drew the rank you asked for? Go again. Otherwise the turn passes.',
    'Four of a kind is a book and goes face up in front of you.',
    'Run out of cards? Draw one from the pond.',
    'When all 13 books are made, the most books wins.',
  ],
  minPlayers: 2,
  maxPlayers: 6,
  hiddenInfo: true,
  order: 90,
  icon,
  settings: {
    defaults: DEFAULT_SETTINGS,
    parse: parseSettings,
    summary: (s) => (s.deal === 'auto' ? '7 cards each (5 with 4+ players)' : `${s.deal} cards each`),
    form(get, set, disabled) {
      return h(
        'div',
        { class: 'settings-form' },
        segmented<string>(
          'Cards dealt',
          [
            { value: 'auto', text: 'Auto', sub: '7, or 5 for 4+' },
            { value: '5', text: '5' },
            { value: '7', text: '7' },
          ],
          () => String(get().deal),
          (x) => set({ ...get(), deal: x === 'auto' ? 'auto' : (Number(x) as 5 | 7) }),
          { disabled },
        ),
      );
    },
  },
  engine,
  createUI: lazyUI(() => import('./ui').then((m) => m.createUI)),
};

export default game;
