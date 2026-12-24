import '@fontsource/limelight/latin-400.css';
import '@fontsource/josefin-sans/latin-400.css';
import '@fontsource/josefin-sans/latin-600.css';
import '@fontsource/josefin-sans/latin-700.css';
import './theme.css';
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
import { renderHero } from './hero';
import { renderResults } from './results';

/** Home-card icon: a jade fan behind an ace and a king. viewBox 0 0 100 100. */
const icon = `
  <rect x="4" y="4" width="92" height="92" rx="10" fill="#101513"/>
  <path d="M38.0 74.0L10.0 74.0Q5.7 66.2 12.4 60.3L38.7 69.9Z" fill="#17634f" stroke="#c9a35a" stroke-width="1.4"/><path d="M38.7 69.9L12.4 60.3Q11.0 51.5 19.4 48.3L40.8 66.3Z" fill="#0f4a3c" stroke="#c9a35a" stroke-width="1.4"/><path d="M40.8 66.3L19.4 48.3Q21.1 39.5 30.0 39.4L44.0 63.6Z" fill="#17634f" stroke="#c9a35a" stroke-width="1.4"/><path d="M44.0 63.6L30.0 39.4Q34.6 31.7 43.1 34.6L47.9 62.2Z" fill="#0f4a3c" stroke="#c9a35a" stroke-width="1.4"/><path d="M47.9 62.2L43.1 34.6Q50.0 29.0 56.9 34.6L52.1 62.2Z" fill="#17634f" stroke="#c9a35a" stroke-width="1.4"/><path d="M52.1 62.2L56.9 34.6Q65.4 31.7 70.0 39.4L56.0 63.6Z" fill="#0f4a3c" stroke="#c9a35a" stroke-width="1.4"/><path d="M56.0 63.6L70.0 39.4Q78.9 39.5 80.6 48.3L59.2 66.3Z" fill="#17634f" stroke="#c9a35a" stroke-width="1.4"/><path d="M59.2 66.3L80.6 48.3Q89.0 51.5 87.6 60.3L61.3 69.9Z" fill="#0f4a3c" stroke="#c9a35a" stroke-width="1.4"/><path d="M61.3 69.9L87.6 60.3Q94.3 66.2 90.0 74.0L62.0 74.0Z" fill="#17634f" stroke="#c9a35a" stroke-width="1.4"/>
  <g stroke="#101513" stroke-width="1.5"><rect x="25" y="44" width="28" height="40" rx="3" fill="#fffdf6" transform="rotate(-9 39 64)"/><rect x="47" y="44" width="28" height="40" rx="3" fill="#fffdf6" transform="rotate(9 61 64)"/></g>
  <path d="M39 53C45 60 49 63 46 68C44 71 40.500 70 40 67.500L42 74H36L38 67.500C37.500 70 34 71 32 68C29 63 33 60 39 53Z" fill="#15181c" transform="rotate(-9 39 64)"/>
  <path d="M61 74C54 67 51 64 53 60C55 57 59 57 61 61C63 57 67 57 69 60C71 64 68 67 61 74Z" fill="#b3202a" transform="rotate(9 61 64)"/>
  <path d="M10 22V10H22M78 10H90V22M90 78V90H78M22 90H10V78" fill="none" stroke="#c9a35a" stroke-width="2.4"/>`;

const game: GameDef<BJState, BJAction, BJView, BJSettings> = {
  id: 'blackjack',
  name: 'Blackjack',
  blurb: 'Beat the dealer to 21 — hit, stand, double, split, or surrender.',
  rules: [
    'Bet before the cards are dealt (at most 50× the minimum), then get closer to 21 than the dealer without going over. An ace counts 1 or 11, faces count 10.',
    'Blackjack is an ace with a 10-value card as your first two cards. It pays 3 to 2; if the dealer has one too, you get your bet back (a push).',
    'Hit takes a card. Stand ends your hand. Double takes exactly one more card for twice the bet, on your first two cards.',
    'Split turns a pair (or any two 10-value cards) into two hands, each with its own bet, up to four hands. Split aces get one card each, and 21 after a split is not a Blackjack.',
    'Give up half (surrender) ends the hand on your first two cards and returns half the bet.',
    'If the dealer shows an ace you may insure for half your bet. It pays 2 to 1 if the dealer has Blackjack.',
    'The dealer turns the hole card and draws up to 17. A new shoe comes after three quarters of the cards.',
    'If you cannot pay the minimum bet you are out. Most chips after the last round wins; the match also ends when only one player is left.',
    'Rising stakes: the minimum bet doubles every 8 rounds until one player is left. Playing alone, reach five times your chips to break the bank.',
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
        s.rounds === 'broke' ? 'rising stakes' : `${s.rounds} rounds`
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
            { value: 'broke', text: 'Rising stakes', sub: 'minimum doubles every 8' },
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
  renderHero,
  renderResults,
  createUI: lazyUI(() => import('./ui').then((m) => m.createUI)),
};

export default game;
