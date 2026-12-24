import { h } from '../../ui/dom';
import { segmented } from '../../ui/widgets';
import { lazyUI } from '../lazyUI';
import type { GameDef } from '../types';
import { DEFAULT_SETTINGS, engine, parseSettings, type BluffAction, type BluffSettings, type BluffState, type BluffView } from './engine';

/** Home-card icon: two face-down/angled cards with a gold question/exclamation badge. viewBox 0 0 100 100. */
const icon = `
  <rect x="16" y="22" width="38" height="54" rx="5" fill="#fdfcf7" stroke="#333" stroke-width="1.5" transform="rotate(-12 35 49)"/>
  <rect x="20" y="26" width="30" height="46" rx="3" fill="#a3162c" transform="rotate(-12 35 49)"/>
  <rect x="42" y="20" width="38" height="54" rx="5" fill="#fdfcf7" stroke="#333" stroke-width="1.5" transform="rotate(10 61 47)"/>
  <text x="53" y="42" font-family="Georgia,serif" font-weight="700" font-size="16" fill="#c8102e" transform="rotate(10 61 47)">K</text>
  <circle cx="72" cy="70" r="16" fill="#dc2626" stroke="#fdfcf7" stroke-width="2"/>
  <text x="72" y="75" font-family="Georgia,serif" font-weight="800" font-size="18" text-anchor="middle" fill="#fdfcf7">!</text>`;

const game: GameDef<BluffState, BluffAction, BluffView, BluffSettings> = {
  id: 'bluff',
  name: 'Bluff',
  blurb: 'Place cards face down, claim a rank, and call out liars.',
  rules: [
    'All cards are dealt evenly. The starting player places 1–4 cards (up to 8 with 2 decks) face down and declares a rank.',
    'In turn order, each player either plays 1–4 cards claiming that same rank, or passes.',
    'After every play, anyone else can call "Bluff!" until the next player acts or the challenge timer runs out.',
    'If called: the last played cards are revealed. If any card differs from the declared rank, the player takes the whole pile; otherwise the caller takes it.',
    'If everyone else passes in a row, the pile is discarded and the last player starts a new round with any rank.',
    'Empty your hand and have your last play survive the challenge window to win. Play continues for places.',
  ],
  minPlayers: 3,
  maxPlayers: 6,
  hiddenInfo: true,
  order: 60,
  icon,
  settings: {
    defaults: DEFAULT_SETTINGS,
    parse: parseSettings,
    summary: (s) => {
      const decks = s.decks === 'auto' ? 'Auto decks (1 for 3–4, 2 for 5–6)' : `${s.decks} ${s.decks === 1 ? 'deck' : 'decks'}`;
      return `${decks} · ${s.challengeWindow} s challenge`;
    },
    form(get, set, disabled) {
      return h(
        'div',
        { class: 'settings-form' },
        segmented<string>(
          'Decks',
          [
            { value: 'auto', text: 'Auto', sub: '1 (3–4p) · 2 (5–6p)' },
            { value: '1', text: '1 deck', sub: 'max 4 cards' },
            { value: '2', text: '2 decks', sub: 'max 8 cards' },
          ],
          () => String(get().decks),
          (x) => set({ ...get(), decks: x === 'auto' ? 'auto' : (Number(x) as 1 | 2) }),
          { disabled },
        ),
        segmented<number>(
          'Challenge window',
          [
            { value: 5, text: '5 s' },
            { value: 6, text: '6 s' },
            { value: 8, text: '8 s' },
          ],
          () => get().challengeWindow,
          (x) => set({ ...get(), challengeWindow: x as 5 | 6 | 8 }),
          { disabled },
        ),
      );
    },
  },
  engine,
  createUI: lazyUI(() => import('./ui').then((m) => m.createUI)),
};

export default game;
