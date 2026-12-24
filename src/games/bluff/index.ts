import '@fontsource/rubik-dirt/latin-400.css';
import '@fontsource/courier-prime/latin-400.css';
import '@fontsource/courier-prime/latin-700.css';
import './theme.css';
import { h } from '../../ui/dom';
import { segmented } from '../../ui/widgets';
import { lazyUI } from '../lazyUI';
import type { GameDef } from '../types';
import { DEFAULT_SETTINGS, engine, parseSettings, type BluffAction, type BluffSettings, type BluffState, type BluffView } from './engine';
import { renderHero } from './hero';
import { renderResults } from './results';

/** Home-card icon: a face-down card under a lamp, with a red stamp. viewBox 0 0 100 100. */
const icon = `
  <rect x="4" y="4" width="92" height="92" rx="16" fill="#1d2125"/>
  <path d="M50 12L14 90H86Z" fill="#ffe2a3" fill-opacity=".3"/><path d="M36 22Q38 9 50 9T64 22Z" fill="#1f6b45"/><ellipse cx="50" cy="22" rx="14" ry="3" fill="#ffe2a3"/>
  <g transform="rotate(-8 50 60)"><rect x="29" y="32" width="42" height="56" rx="3" fill="#2f4858" stroke="#14171a"/><rect x="33" y="36" width="34" height="48" fill="none" stroke="#ece5d3" stroke-width="1.6"/><path d="M42 53Q42 45 50 45T58 53Q58 58 50 61V66M50 71V75" fill="none" stroke="#ece5d3" stroke-width="5"/></g>
  <g transform="translate(66 74) rotate(-12)"><rect x="-24" y="-11" width="48" height="22" fill="#f8f4e8" stroke="#b3261e" stroke-width="3"/><path d="M-16-5V5H-10Q-8 5-8 2T-11 0H-16H-11Q-9 0-9-2.500T-11-5ZM-4-5V5H1M5-5V3Q5 5 8 5T11 3V-5M19-5H15V5M15 0H18" fill="none" stroke="#b3261e" stroke-width="2.4"/></g>`;

const game: GameDef<BluffState, BluffAction, BluffView, BluffSettings> = {
  id: 'bluff',
  name: 'Bluff',
  blurb: 'Put cards down, say what they are, and catch the others lying.',
  rules: [
    'All cards are dealt out. Whoever starts puts 1 to 4 cards face down (up to 8 with two decks) and says which rank they are.',
    'In turn, everybody puts down cards and claims the same rank, or passes. The cards may be anything: lying is allowed.',
    'After each claim anybody may call the bluff until the next player goes on or the time is up.',
    'The cards of that claim are then turned up. If even one is not what was said, the liar takes the whole pile; if all are true, the caller takes it. The one who did not take the pile starts the next round.',
    'If everybody else passes, the pile leaves the game and the last to claim starts again with any rank.',
    'The first to get rid of all cards wins, but the last claim has to stand. The others play on for the places.',
    'Several people on one device: put the device in the middle after each claim, and whoever doubts it taps their name.',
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
      const decks = s.decks === 'auto' ? 'One deck, two for 5 or 6 players' : s.decks === 1 ? 'One deck' : 'Two decks';
      return `${decks} · ${s.challengeWindow} s to call a bluff`;
    },
    form(get, set, disabled) {
      return h(
        'div',
        { class: 'settings-form' },
        segmented<string>(
          'Decks',
          [
            { value: 'auto', text: 'By players', sub: 'Two for 5 or 6' },
            { value: '1', text: 'One', sub: 'Up to 4 cards' },
            { value: '2', text: 'Two', sub: 'Up to 8 cards' },
          ],
          () => String(get().decks),
          (x) => set({ ...get(), decks: x === 'auto' ? 'auto' : (Number(x) as 1 | 2) }),
          { disabled },
        ),
        segmented<number>(
          'Time to call a bluff',
          [
            { value: 5, text: '5 s' },
            { value: 6, text: '6 s' },
            { value: 8, text: '8 s' },
            { value: 12, text: '12 s', sub: 'For a shared device' },
          ],
          () => get().challengeWindow,
          (x) => set({ ...get(), challengeWindow: x as 5 | 6 | 8 | 12 }),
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
