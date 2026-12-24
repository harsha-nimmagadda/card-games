import '@fontsource/rozha-one/latin-400.css';
import '@fontsource/mukta/latin-500.css';
import '@fontsource/mukta/latin-600.css';
import '@fontsource/mukta/latin-700.css';
import './theme.css';
import { h } from '../../ui/dom';
import { segmented, toggle } from '../../ui/widgets';
import { lazyUI } from '../lazyUI';
import type { GameDef } from '../types';
import {
  DEFAULT_SETTINGS,
  engine,
  parseSettings,
  type MatchLengthSetting,
  type PotLimitSetting,
  type TPAction,
  type TPSettings,
  type TPState,
  type TPView,
} from './engine';
import { renderHero } from './hero';
import { renderResults } from './results';

/** Home-card icon: a lamp in front of a rangoli. viewBox 0 0 100 100. */
const icon = `
  <rect x="4" y="4" width="92" height="92" rx="16" fill="#3a0f3d"/>
  <path d="M77.0 46.0Q83.3 39.2 91.0 46.0Q83.3 52.8 77.0 46.0M74.9 56.3Q83.4 52.5 87.9 61.7Q78.2 65.0 74.9 56.3M69.1 65.1Q78.3 64.8 79.0 75.0Q68.8 74.3 69.1 65.1M60.3 70.9Q69.0 74.2 65.7 83.9Q56.5 79.4 60.3 70.9M50.0 73.0Q56.8 79.3 50.0 87.0Q43.2 79.3 50.0 73.0M39.7 70.9Q43.5 79.4 34.3 83.9Q31.0 74.2 39.7 70.9M30.9 65.1Q31.2 74.3 21.0 75.0Q21.7 64.8 30.9 65.1M25.1 56.3Q21.8 65.0 12.1 61.7Q16.6 52.5 25.1 56.3M23.0 46.0Q16.7 52.8 9.0 46.0Q16.7 39.2 23.0 46.0M25.1 35.7Q16.6 39.5 12.1 30.3Q21.8 27.0 25.1 35.7M30.9 26.9Q21.7 27.2 21.0 17.0Q31.2 17.7 30.9 26.9M39.7 21.1Q31.0 17.8 34.3 8.1Q43.5 12.6 39.7 21.1M50.0 19.0Q43.2 12.7 50.0 5.0Q56.8 12.7 50.0 19.0M60.3 21.1Q56.5 12.6 65.7 8.1Q69.0 17.8 60.3 21.1M69.1 26.9Q68.8 17.7 79.0 17.0Q78.3 27.2 69.1 26.9M74.9 35.7Q78.2 27.0 87.9 30.3Q83.4 39.5 74.9 35.7" fill="#d9366f"/>
  <path d="M63.5 49.6Q71.5 45.8 78.0 53.5Q68.5 56.9 63.5 49.6M59.9 55.9Q68.7 56.6 70.5 66.5Q60.6 64.7 59.9 55.9M53.6 59.5Q60.9 64.5 57.5 74.0Q49.8 67.5 53.6 59.5M46.4 59.5Q50.2 67.5 42.5 74.0Q39.1 64.5 46.4 59.5M40.1 55.9Q39.4 64.7 29.5 66.5Q31.3 56.6 40.1 55.9M36.5 49.6Q31.5 56.9 22.0 53.5Q28.5 45.8 36.5 49.6M36.5 42.4Q28.5 46.2 22.0 38.5Q31.5 35.1 36.5 42.4M40.1 36.1Q31.3 35.4 29.5 25.5Q39.4 27.3 40.1 36.1M46.4 32.5Q39.1 27.5 42.5 18.0Q50.2 24.5 46.4 32.5M53.6 32.5Q49.8 24.5 57.5 18.0Q60.9 27.5 53.6 32.5M59.9 36.1Q60.6 27.3 70.5 25.5Q68.7 35.4 59.9 36.1M63.5 42.4Q68.5 35.1 78.0 38.5Q71.5 46.2 63.5 42.4" fill="#f59e0b"/>
  <path d="M50 18Q68 46 50 60Q32 46 50 18Z" fill="#ff8a1f"/><path d="M50 30Q61 48 50 59Q39 48 50 30Z" fill="#ffd166"/>
  <path d="M20 58Q30 88 50 88Q70 88 80 58Q50 72 20 58Z" fill="#b4532a"/><path d="M20 58Q50 72 80 58" fill="none" stroke="#dd8350" stroke-width="4" stroke-linecap="round"/>
  <g fill="#fff4dc"><circle cx="50" cy="78" r="2.4"/><circle cx="38" cy="75" r="2.4"/><circle cx="62" cy="75" r="2.4"/></g>`;

const game: GameDef<TPState, TPAction, TPView, TPSettings> = {
  id: 'teen-patti',
  name: 'Teen Patti',
  blurb: 'Three-card Indian poker: play blind or seen, bluff, and call Show or Sideshow.',
  rules: [
    'Everyone pays the boot and gets 3 cards face down. Play starts left of the dealer; most chips at the end wins.',
    'Play blind without looking, or look at your cards first. Once you have looked you pay double: Blind costs 1× the stake, Chaal (seen) costs 2×.',
    'Raise pays twice as much and doubles the stake for everyone. Pack gives up the hand.',
    'Show: with 2 players left, pay your bet to compare cards. On a tie the player who did not ask wins. If you have looked, you cannot ask for a Show while the other player is still blind.',
    'Sideshow (if on, 3 or more players): a seen player may pay and ask the player before them, if also seen, to compare in private. They may decline. The lower hand packs; on a tie the one who asked packs.',
    'When the pot reaches the pot limit, everyone still in shows their cards.',
    'An all-in player can only win bets they matched; the others play on for a side pot.',
    'Hands, high to low: Trail (three alike), Pure Sequence, Sequence (A-K-Q, then A-2-3, then K-Q-J…), Color, Pair, High Card.',
  ],
  minPlayers: 2,
  maxPlayers: 6,
  hiddenInfo: true,
  order: 15,
  icon,
  settings: {
    defaults: DEFAULT_SETTINGS,
    parse: parseSettings,
    summary: (s) => {
      const lim = s.potLimit === 0 ? 'No pot limit' : `${s.potLimit}× limit`;
      const len = s.matchLength === 0 ? 'Last standing' : `${s.matchLength} hands`;
      return `${s.startingChips} chips · Boot ${s.boot} · ${lim} · ${s.sideshow ? 'Sideshow on' : 'No sideshow'} · ${len}`;
    },
    form(get, set, disabled) {
      return h(
        'div',
        { class: 'settings-form' },
        segmented<number>(
          'Starting chips',
          [
            { value: 1000, text: '1,000' },
            { value: 5000, text: '5,000' },
          ],
          () => get().startingChips,
          (v) => set({ ...get(), startingChips: v as 1000 | 5000 }),
          { disabled },
        ),
        segmented<number>(
          'Boot (ante)',
          [
            { value: 5, text: '5' },
            { value: 10, text: '10' },
            { value: 50, text: '50' },
          ],
          () => get().boot,
          (v) => set({ ...get(), boot: v as 5 | 10 | 50 }),
          { disabled },
        ),
        segmented<number>(
          'Pot limit',
          [
            { value: 0, text: 'Off' },
            { value: 128, text: '128× boot' },
            { value: 1024, text: '1024× boot' },
          ],
          () => get().potLimit,
          (v) => set({ ...get(), potLimit: v as PotLimitSetting }),
          { disabled },
        ),
        segmented<number>(
          'Match length',
          [
            { value: 20, text: '20 hands' },
            { value: 0, text: 'Last standing', sub: 'Play until 1 left' },
          ],
          () => get().matchLength,
          (v) => set({ ...get(), matchLength: v as MatchLengthSetting }),
          { disabled },
        ),
        toggle(
          'Allow Sideshow',
          () => get().sideshow,
          (v) => set({ ...get(), sideshow: v }),
          { disabled, hint: 'Compare in private with the player before you' },
        ),
      );
    },
  },
  engine,
  createUI: lazyUI(() => import('./ui').then((m) => m.createUI)),
  renderHero,
  renderResults,
};

export default game;
