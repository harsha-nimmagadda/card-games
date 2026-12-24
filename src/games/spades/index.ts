import { h } from '../../ui/dom';
import { segmented, toggle } from '../../ui/widgets';
import { lazyUI } from '../lazyUI';
import type { GameDef } from '../types';
import {
  DEFAULT_SETTINGS,
  engine,
  parseSettings,
  type SpadesAction,
  type SpadesSettings,
  type SpadesState,
  type SpadesView,
} from './engine';

/** Home-card icon: Ace of Spades over a partner card with gold accent. viewBox 0 0 100 100. */
const icon = `
  <rect x="20" y="22" width="40" height="56" rx="5" fill="#fdfcf7" stroke="#333" stroke-width="1.5" transform="rotate(-12 40 50)"/>
  <text x="27" y="40" font-family="Georgia,serif" font-weight="700" font-size="14" fill="#c8102e" transform="rotate(-12 40 50)">K</text>
  <rect x="40" y="20" width="40" height="56" rx="5" fill="#fdfcf7" stroke="#333" stroke-width="1.5" transform="rotate(10 60 48)"/>
  <text x="47" y="38" font-family="Georgia,serif" font-weight="700" font-size="14" fill="#161616" transform="rotate(10 60 48)">A</text>
  <path d="M60 40 C56 47 47 52 47 58 C47 63 52 65 55 65 C57 65 58.5 63.5 59 62.5 C58.5 66 56 68 54 70 L66 70 C64 68 61.5 66 61 62.5 C61.5 63.5 63 65 65 65 C68 65 73 63 73 58 C73 52 64 47 60 40 Z" fill="#161616" transform="rotate(10 60 48)"/>
  <circle cx="77" cy="24" r="5" fill="#e8b64c" stroke="#161616" stroke-width="1.2"/>`;

const game: GameDef<SpadesState, SpadesAction, SpadesView, SpadesSettings> = {
  id: 'spades',
  name: 'Spades',
  blurb: 'Partnership trick-taking: bid your tricks, break spades, dodge bags.',
  rules: [
    'Four players in two partnerships: seats across the table play as a team.',
    'Each player is dealt 13 cards. Starting left of the dealer, everyone bids 0 (Nil) to 13 tricks.',
    'Follow the led suit if you can; otherwise play any card. Spades are always trump.',
    'Spades cannot be led until a spade has been played (broken), unless you hold only spades.',
    'Partners combine non-nil bids for a team contract: 10 pts per bid trick made, +1 per overtrick (bag), or −10 per bid trick if set.',
    'Every 10 bags costs −100 points. Nil scores +100 if you take 0 tricks, or −100 if you take any (and those tricks count as bags).',
    'First team to the target score wins (a team at −200 or below loses).',
  ],
  minPlayers: 4,
  maxPlayers: 4,
  hiddenInfo: true,
  order: 55,
  icon,
  settings: {
    defaults: DEFAULT_SETTINGS,
    parse: parseSettings,
    summary: (s) => `To ${s.target} · ${s.nil ? 'Nil on' : 'No nil'} · ${s.bagsPenalty ? '10-bag penalty' : 'No bag penalty'}`,
    form(get, set, disabled) {
      return h(
        'div',
        { class: 'settings-form' },
        segmented<300 | 500>(
          'Target score',
          [
            { value: 300, text: '300', sub: 'Quick' },
            { value: 500, text: '500', sub: 'Standard' },
          ],
          () => get().target,
          (target) => set({ ...get(), target }),
          { disabled },
        ),
        h(
          'div',
          { class: 'toggles' },
          toggle('Nil bids', () => get().nil, (nil) => set({ ...get(), nil }), {
            disabled,
            hint: 'Bid 0 for ±100 points',
          }),
          toggle('10-bag penalty', () => get().bagsPenalty, (bagsPenalty) => set({ ...get(), bagsPenalty }), {
            disabled,
            hint: '−100 points every 10 overtricks',
          }),
        ),
      );
    },
  },
  engine,
  createUI: lazyUI(() => import('./ui').then((m) => m.createUI)),
};

export default game;
