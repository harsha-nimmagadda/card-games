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

/** Home-card icon: pocket Aces with a gold casino chip. viewBox 0 0 100 100. */
const icon = `
  <rect x="16" y="18" width="42" height="58" rx="5" fill="#fdfcf7" stroke="#222" stroke-width="1.8" transform="rotate(-11 37 47)"/>
  <text x="27" y="40" font-family="Georgia,serif" font-weight="700" font-size="16" fill="#161616" transform="rotate(-11 37 47)">A</text>
  <text x="37" y="57" font-family="Georgia,serif" font-size="18" fill="#161616" transform="rotate(-11 37 47)">♠</text>
  <rect x="42" y="18" width="42" height="58" rx="5" fill="#fdfcf7" stroke="#222" stroke-width="1.8" transform="rotate(9 63 47)"/>
  <text x="53" y="40" font-family="Georgia,serif" font-weight="700" font-size="16" fill="#c8102e" transform="rotate(9 63 47)">A</text>
  <text x="61" y="57" font-family="Georgia,serif" font-size="18" fill="#c8102e" transform="rotate(9 63 47)">♥</text>
  <circle cx="72" cy="76" r="14" fill="#e8b64c" stroke="#7a5a00" stroke-width="2"/>
  <circle cx="72" cy="76" r="9.5" fill="none" stroke="#fdfcf7" stroke-width="2" stroke-dasharray="4 3"/>`;

const game: GameDef<THState, THAction, THView, THSettings> = {
  id: 'texas-holdem',
  name: "Texas Hold'em",
  blurb: 'No-limit poker with blinds, side pots, and bold bluffs.',
  rules: [
    'Each player is dealt two private hole cards; five community cards are dealt face up (Flop, Turn, River).',
    'Small and big blinds rotate clockwise each hand (in heads-up, the dealer posts the small blind and acts first preflop).',
    'On your turn, Fold, Check, Call, or Bet / Raise (min raise equals the last raise size, at least the big blind).',
    'An all-in short raise does not reopen betting for players who already acted on that street.',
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
            { value: 30, text: '30 s' },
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
