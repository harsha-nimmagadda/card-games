import '@fontsource/yellowtail/latin-400.css';
import '@fontsource/barlow-condensed/latin-500.css';
import '@fontsource/barlow-condensed/latin-600.css';
import '@fontsource/barlow-condensed/latin-700.css';
import './theme.css';
import { h } from '../../ui/dom';
import { segmented, toggle } from '../../ui/widgets';
import { lazyUI } from '../lazyUI';
import type { GameDef } from '../types';
import {
  DEFAULT_SETTINGS,
  engine,
  parseSettings,
  type BigBlind,
  type MatchLength,
  type StartingStack,
  type THAction,
  type THSettings,
  type THState,
  type THView,
  type TurnTimer,
} from './engine';
import { renderHero } from './hero';
import { renderResults } from './results';

/** Home-card icon: a neon arrow sign over two cards. viewBox 0 0 100 100. */
const icon = `
  <rect x="4" y="4" width="92" height="92" rx="12" fill="#141a26"/>
  <g stroke="#141a26" stroke-width="1.5"><rect x="25" y="38" width="30" height="42" rx="4" fill="#faf0da" transform="rotate(-9 40 59)"/><rect x="46" y="38" width="30" height="42" rx="4" fill="#faf0da" transform="rotate(8 61 59)"/></g>
  <path d="M36 50c-3 5-9 8-9 13 0 5 6 6 8 3l-2 6h8l-2-6c3 3 8 1 7-4-1-5-7-7-10-12Z" fill="#1b2438" transform="rotate(-9 40 59)"/>
  <path d="M61 73c-6-6-11-9-11-15 0-6 8-8 11-2 3-6 11-4 11 2 0 6-5 9-11 15Z" fill="#c9302c" transform="rotate(8 61 59)"/>
  <path d="M16 14H72L86 25 72 36H16Z" fill="#2a1a22" stroke="#ff7a5c" stroke-width="4" stroke-linejoin="round"/>
  <path d="M16 14H72L86 25 72 36H16Z" fill="none" stroke="#ffd9c9" stroke-width="1.2" stroke-linejoin="round"/>
  <g fill="#ffc56b"><circle cx="27" cy="25" r="3"/><circle cx="39" cy="25" r="3"/><circle cx="51" cy="25" r="3"/><circle cx="63" cy="25" r="3"/></g>`;


const game: GameDef<THState, THAction, THView, THSettings> = {
  id: 'texas-holdem',
  name: "Texas Hold'em",
  blurb: 'No-limit poker with blinds, side pots, and bold bluffs.',
  rules: [
    'Each player is dealt two private hole cards; five community cards are dealt face up (Flop, Turn, River).',
    'Small and big blinds rotate clockwise each hand (in heads-up, the dealer posts the small blind and acts first preflop).',
    'On your turn, Fold, Check, Call, or Bet / Raise (min raise equals the last raise size, at least the big blind).',
    'An all-in short raise does not reopen betting for players who already acted on that street.',
    'When nobody can bet any more, the all-in hands are turned face up and the remaining cards are dealt one step at a time.',
    'A big blind who is short of chips goes all-in, but calling still costs the full big blind.',
    'Make the best 5-card poker hand from your two hole cards and the five community cards. Side pots handle multiple all-ins.',
  ],
  minPlayers: 2,
  maxPlayers: 6,
  hiddenInfo: true,
  order: 10,
  icon,
  settings: {
    defaults: DEFAULT_SETTINGS,
    parse: parseSettings,
    summary(s) {
      const sb = Math.floor(s.bigBlind / 2);
      const dbl = s.doubleBlinds ? ' (2×/10h)' : '';
      const len = s.matchLength === '30hands' ? '30 hands' : 'All chips';
      const tmr = s.turnTimer > 0 ? `${s.turnTimer}s timer` : 'No timer';
      return `${s.startingStack} chips · ${sb}/${s.bigBlind} blinds${dbl} · ${len} · ${tmr}`;
    },
    form(get, set, disabled) {
      return h(
        'div',
        { class: 'settings-form' },
        segmented<StartingStack>(
          'Starting stack',
          [
            { value: 500, text: '500' },
            { value: 1000, text: '1,000' },
            { value: 5000, text: '5,000' },
          ],
          () => get().startingStack,
          (startingStack) => set({ ...get(), startingStack }),
          { disabled },
        ),
        segmented<BigBlind>(
          'Blinds',
          [
            { value: 10, text: '5 / 10' },
            { value: 20, text: '10 / 20' },
            { value: 50, text: '25 / 50' },
          ],
          () => get().bigBlind,
          (bigBlind) => set({ ...get(), bigBlind }),
          { disabled },
        ),
        toggle(
          'Double blinds every 10 hands',
          () => get().doubleBlinds,
          (doubleBlinds) => set({ ...get(), doubleBlinds }),
          { disabled, hint: 'Escalates stakes in longer matches' },
        ),
        segmented<MatchLength>(
          'Match length',
          [
            { value: 'elimination', text: 'Last standing', sub: 'Until 1 player has all chips' },
            { value: '30hands', text: '30 hands', sub: 'Most chips wins' },
          ],
          () => get().matchLength,
          (matchLength) => set({ ...get(), matchLength }),
          { disabled },
        ),
        segmented<TurnTimer>(
          'Turn timer',
          [
            { value: 0, text: 'Off' },
            { value: 30, text: '30 s', sub: 'Then check or fold' },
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
  renderHero,
  renderResults,
};

export default game;
