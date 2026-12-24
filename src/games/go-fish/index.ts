import '@fontsource/grandstander/latin-800.css';
import '@fontsource/averia-sans-libre/latin-400.css';
import '@fontsource/averia-sans-libre/latin-700.css';
import './theme.css';
import { h } from '../../ui/dom';
import { segmented } from '../../ui/widgets';
import { lazyUI } from '../lazyUI';
import type { GameDef } from '../types';
import { DEFAULT_SETTINGS, engine, parseSettings, type GFAction, type GFSettings, type GFState, type GFView } from './engine';
import { renderHero } from './hero';
import { renderResults } from './results';

/** Home-card icon: a numbered goldfish and a float. viewBox 0 0 100 100. */
const icon = `
  <rect x="4" y="4" width="92" height="92" rx="16" fill="#7fd0d6"/><path d="M4 20Q4 4 20 4H80Q96 4 96 20V26Q84 32 73 26T50 26 27 26 4 26Z" fill="#fdf1cf"/>
  <path d="M4 78Q16 71 27 78T50 78 73 78 96 78V80Q96 96 80 96H20Q4 96 4 80Z" fill="#2f9aa6"/>
  <path d="M74 12V30" stroke="#1d3b4a" stroke-width="1.600"/><circle cx="74" cy="37" r="7" fill="#fff" stroke="#1d3b4a" stroke-width="2"/><path d="M67 37a7 7 0 0 1 14 0Z" fill="#e2574c" stroke="#1d3b4a" stroke-width="2"/>
  <path d="M12 60Q19 40 38 40Q52 41 61 54L76 43Q80 42 79 49Q75 59 79 70Q80 77 75 75L61 65Q50 78 35 78Q19 77 12 60Z" fill="#f2843c" stroke="#1d3b4a" stroke-width="2.500" stroke-linejoin="round"/>
  <circle cx="24" cy="55" r="4" fill="#fff"/><circle cx="23" cy="55" r="1.800" fill="#1d3b4a"/><path d="M36 51H51L42 71" fill="none" stroke="#1d3b4a" stroke-width="8" stroke-linejoin="round" stroke-linecap="round"/><path d="M36 51H51L42 71" fill="none" stroke="#fff" stroke-width="4" stroke-linejoin="round" stroke-linecap="round"/>`;

const game: GameDef<GFState, GFAction, GFView, GFSettings> = {
  id: 'go-fish',
  name: 'Go Fish',
  blurb: 'Ask your friends for cards, fish in the pond, and collect all four.',
  rules: [
    'There are four cards of every number, and every number is one kind of fish. Suits do not matter here.',
    'On your turn, tap one of your cards, then a player: you ask them for more of that number.',
    'If they have any, they give you all of them and you ask again.',
    'If not: "Go fish!" You catch a card from the pond. Is it the number you asked for? Then you ask again. Otherwise the next player goes on.',
    'All four of a number go on your string as one big fish.',
    'No cards left? You take one from the pond at once. When the pond is empty too, you are done.',
    'When all 13 fish are caught, the longest string wins.',
    'Listen well: whoever asks for a number has at least one of it. The strip at the top helps you remember; it can be switched off in the settings.',
  ],
  minPlayers: 2,
  maxPlayers: 6,
  hiddenInfo: true,
  order: 90,
  icon,
  settings: {
    defaults: DEFAULT_SETTINGS,
    parse: parseSettings,
    summary: (s) => `${s.deal === 'auto' ? '7 cards each (5 with 4 or more players)' : `${s.deal} cards each`} · ${s.memory ? 'with' : 'without'} memory strip${s.pace === 'quick' ? ' · quick' : ''}`,
    form(get, set, disabled) {
      return h(
        'div',
        { class: 'settings-form' },
        segmented<string>(
          'Cards dealt',
          [
            { value: 'auto', text: 'Auto', sub: '7, or 5 from 4 players' },
            { value: '5', text: '5' },
            { value: '7', text: '7' },
          ],
          () => String(get().deal),
          (x) => set({ ...get(), deal: x === 'auto' ? 'auto' : (Number(x) as 5 | 7) }),
          { disabled },
        ),
        segmented<string>(
          'Memory strip',
          [
            { value: 'on', text: 'Show', sub: 'Who asked for what' },
            { value: 'off', text: 'Hide', sub: 'Remember it yourself' },
          ],
          () => (get().memory ? 'on' : 'off'),
          (x) => set({ ...get(), memory: x === 'on' }),
          { disabled },
        ),
        segmented<GFSettings['pace']>(
          'Pace',
          [
            { value: 'calm', text: 'Calm', sub: 'Time to watch' },
            { value: 'quick', text: 'Quick' },
          ],
          () => get().pace,
          (x) => set({ ...get(), pace: x }),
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
