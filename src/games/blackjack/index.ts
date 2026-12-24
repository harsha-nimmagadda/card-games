import { h } from '../../ui/dom';
import { segmented, toggle } from '../../ui/widgets';
import { lazyUI } from '../lazyUI';
import type { GameDef } from '../types';
import {
  DEFAULT_SETTINGS,
  engine,
  parseSettings,
  type BJAction,
  type BJSettings,
  type BJState,
  type BJView,
} from './engine';

/** Home-card icon: Ace + King (21) with a gold chip. viewBox 0 0 100 100. */
const icon = `
  <rect x="16" y="20" width="40" height="56" rx="5" fill="#fdfcf7" stroke="#333" stroke-width="1.5" transform="rotate(-12 36 48)"/>
  <text x="23" y="37" font-family="Georgia,serif" font-weight="700" font-size="14" fill="#161616" transform="rotate(-12 36 48)">A</text>
  <rect x="42" y="18" width="40" height="56" rx="5" fill="#fdfcf7" stroke="#333" stroke-width="1.5" transform="rotate(10 62 46)"/>
  <text x="50" y="36" font-family="Georgia,serif" font-weight="700" font-size="14" fill="#c8102e" transform="rotate(10 62 46)">K</text>
  <path d="M62 45 C62 39,55 39,55 44 C55 48,62 54,62 54 C62 54,69 48,69 44 C69 39,62 39,62 45 Z" fill="#c8102e" transform="rotate(10 62 46)"/>
  <circle cx="34" cy="74" r="13" fill="#e8b64c" stroke="#7a5a00" stroke-width="2"/>
  <circle cx="34" cy="74" r="8.5" fill="none" stroke="#fdfcf7" stroke-width="1.5" stroke-dasharray="3 2.5"/>`;

const game: GameDef<BJState, BJAction, BJView, BJSettings> = {
  id: 'blackjack',
  name: 'Blackjack',
  blurb: 'Beat the dealer to 21 — hit, stand, double, split, or surrender.',
  rules: [
    'Place your bet before the cards are dealt (max bet is 50× the minimum).',
    'Get closer to 21 than the dealer without going over. Aces count as 1 or 11; face cards count as 10.',
    'A natural Blackjack (Ace + 10-value on your first two cards) pays 3:2 unless the dealer also has Blackjack.',
    'If the dealer shows an Ace, you can take Insurance (half your bet, pays 2:1 if the dealer has Blackjack).',
    'On your turn: Hit, Stand, Double (first two cards, doubles bet for one card), Split (equal rank or any two tens, up to 4 hands; split Aces get one card each), or late Surrender (first two cards, lose half).',
    'The dealer reveals the hole card and draws to 17 (hitting soft 17 if enabled). Shoe reshuffles at 75% used.',
    'Players with fewer chips than the minimum bet are out. Most chips at the end wins!',
  ],
  minPlayers: 1,
  maxPlayers: 6,
  hiddenInfo: false,
  order: 30,
  icon,
  settings: {
    defaults: DEFAULT_SETTINGS,
    parse: parseSettings,
    summary: (s) =>
      `${s.decks} ${s.decks === 1 ? 'deck' : 'decks'} · ${s.hitSoft17 ? 'H17' : 'S17'} · ${s.startingChips} chips · min ${s.minBet} · ${
        s.rounds === 'broke' ? 'until broke' : `${s.rounds} rounds`
      }`,
    form(get, set, disabled) {
      return h(
        'div',
        { class: 'settings-form' },
        segmented<number>(
          'Starting chips',
          [
            { value: 500, text: '500' },
            { value: 1000, text: '1,000' },
          ],
          () => get().startingChips,
          (v) => set({ ...get(), startingChips: v as 500 | 1000 }),
          { disabled },
        ),
        segmented<number>(
          'Minimum bet',
          [
            { value: 10, text: '10', sub: 'max 500' },
            { value: 25, text: '25', sub: 'max 1,250' },
          ],
          () => get().minBet,
          (v) => set({ ...get(), minBet: v as 10 | 25 }),
          { disabled },
        ),
        segmented<string>(
          'Rounds',
          [
            { value: '10', text: '10' },
            { value: '20', text: '20' },
            { value: 'broke', text: 'Until broke' },
          ],
          () => String(get().rounds),
          (v) => set({ ...get(), rounds: v === 'broke' ? 'broke' : (Number(v) as 10 | 20) }),
          { disabled },
        ),
        segmented<number>(
          'Shoe size',
          [
            { value: 1, text: '1 deck' },
            { value: 6, text: '6 decks' },
          ],
          () => get().decks,
          (v) => set({ ...get(), decks: v as 1 | 6 }),
          { disabled },
        ),
        h(
          'div',
          { class: 'toggles' },
          toggle(
            'Dealer hits soft 17',
            () => get().hitSoft17,
            (v) => set({ ...get(), hitSoft17: v }),
            { disabled, hint: 'Off = dealer stands on all 17s' },
          ),
        ),
      );
    },
  },
  engine,
  createUI: lazyUI(() => import('./ui').then((m) => m.createUI)),
};

export default game;
