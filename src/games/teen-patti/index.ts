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

/** Home-card icon: three fanned Ace cards with a gold chip accent. viewBox 0 0 100 100. */
const icon = `
  <rect x="14" y="22" width="36" height="52" rx="4" fill="#fdfcf7" stroke="#222" stroke-width="1.8" transform="rotate(-16 32 48)"/>
  <text x="20" y="38" font-family="Georgia,serif" font-weight="700" font-size="13" fill="#161616" transform="rotate(-16 32 48)">A</text>
  <rect x="32" y="16" width="36" height="52" rx="4" fill="#fdfcf7" stroke="#222" stroke-width="1.8"/>
  <text x="38" y="32" font-family="Georgia,serif" font-weight="700" font-size="13" fill="#c8102e">A</text>
  <rect x="50" y="22" width="36" height="52" rx="4" fill="#fdfcf7" stroke="#222" stroke-width="1.8" transform="rotate(16 68 48)"/>
  <text x="56" y="38" font-family="Georgia,serif" font-weight="700" font-size="13" fill="#161616" transform="rotate(16 68 48)">A</text>
  <circle cx="50" cy="73" r="14" fill="#e8b64c" stroke="#7a5a00" stroke-width="2"/>
  <circle cx="50" cy="73" r="9.5" fill="none" stroke="#fff7e0" stroke-width="1.8" stroke-dasharray="4 3"/>`;

const game: GameDef<TPState, TPAction, TPView, TPSettings> = {
  id: 'teen-patti',
  name: 'Teen Patti',
  blurb: 'Three-card Indian poker: play blind or seen, bluff, and call Show or Sideshow.',
  rules: [
    'Everyone antes the boot and gets 3 cards face down. Play starts left of the dealer.',
    'Play Blind (half stake) or tap See cards to view your hand and play Chaal (full stake).',
    'Betting: Blind pays 1× stake (or 2× to raise). Seen pays 2× stake (or 4× to raise).',
    'Show: when only 2 players remain, either may pay a call for a Show — higher hand wins (ties go to the opponent).',
    'Sideshow: if enabled and 3+ remain, a Seen player may call & challenge the previous Seen player privately; lower hand packs (ties pack requester).',
    'Hand ranks (high to low): Trail (AAA–222), Pure Sequence, Sequence (A-K-Q > A-2-3 > K-Q-J…), Color, Pair, High Card.',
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
          { disabled, hint: 'Seen players can privately compare with the previous seen player' },
        ),
      );
    },
  },
  engine,
  createUI: lazyUI(() => import('./ui').then((m) => m.createUI)),
};

export default game;
