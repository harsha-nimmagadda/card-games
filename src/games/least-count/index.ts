import '@fontsource/lilita-one/latin-400.css';
import '@fontsource/nunito/latin-600.css';
import '@fontsource/nunito/latin-700.css';
import '@fontsource/nunito/latin-800.css';
import './theme.css';
import { h } from '../../ui/dom';
import { segmented, toggle } from '../../ui/widgets';
import { lazyUI } from '../lazyUI';
import type { GameDef } from '../types';
import {
  DEFAULT_SETTINGS,
  engine,
  parseSettings,
  type LCAction,
  type LCSettings,
  type LCState,
  type LCView,
} from './engine';
import { renderHero } from './hero';
import { renderResults } from './results';

/** Home-card icon: a red hanging scale with its needle in the green. viewBox 0 0 100 100. */
const icon = `
  <rect x="4" y="4" width="92" height="92" rx="16" fill="#cfe9dc"/>
  <path d="M4 20V20A16 16 0 0 1 20 4H80A16 16 0 0 1 96 20V22H4Z" fill="#c22f35"/>
  <path d="M22.400 4.200V22H40.800V4ZM59.200 4V22H77.600V4.200Z" fill="#fffdf6"/>
  <path d="M41 70L20 82M59 70L80 82" stroke="#23404a" stroke-width="3"/>
  <path d="M12 80H88Q85 92 72 92H28Q15 92 12 80Z" fill="#dbe3df" stroke="#23404a" stroke-width="3"/>
  <circle cx="50" cy="49" r="29" fill="#c22f35" stroke="#23404a" stroke-width="3"/><circle cx="50" cy="49" r="23.500" fill="#fffdf6"/>
  <path d="M36.600 62.400A19 19 0 0 1 32.500 41.700" fill="none" stroke="#2f9e63" stroke-width="6"/>
  <path d="M45.500 30.600A19 19 0 0 1 63.400 62.400" fill="none" stroke="#23404a" stroke-width="6" stroke-dasharray="2 7"/>
  <path d="M28 46L52 45.500L52 53Z" fill="#e4573d" stroke="#23404a" stroke-width="1.800" stroke-linejoin="round"/><circle cx="52" cy="49.300" r="5" fill="#23404a"/>`;

const game: GameDef<LCState, LCAction, LCView, LCSettings> = {
  id: 'least-count',
  name: 'Least Count',
  blurb: 'Throw the heavy cards, keep your hand light, and call Show when nobody is lighter.',
  rules: [
    'Everyone gets 5 or 7 cards (one deck for 2 to 4 players, two decks for 5 or 6). Keep your hand as light as you can.',
    'An ace weighs 1, number cards weigh their number, and J, Q, K weigh 11, 12, 13 (or 10 each). Jokers weigh 0, and so does every card of the rank turned up as the cut joker.',
    'On your turn, throw one card or several cards of the same rank. Then take one card: from the deck, or one of those the player before you threw.',
    'Cards taken from the counter are seen by everybody, so they stay face up in small above that player’s name.',
    'From your second turn of the round you may call Show instead of throwing, if your hand is within the Show limit.',
    'If the caller is lighter than everyone else, all the others add the weight of their hands as points. If anyone is as light or lighter, the caller takes the penalty instead.',
    'Reach 100 points (or 200) and you are out; the last player left wins. Or play a fixed number of rounds: fewest points wins.',
  ],
  minPlayers: 2,
  maxPlayers: 6,
  hiddenInfo: true,
  order: 25,
  icon,
  settings: {
    defaults: DEFAULT_SETTINGS,
    parse: parseSettings,
    summary: (s) => {
      const mode = s.elim === 'off' ? `${s.rounds} rounds` : `Out at ${s.elim}`;
      const jokers = [s.cutJoker ? 'Cut joker' : null, s.printedJokers ? 'Printed jokers' : null].filter(Boolean).join(' + ') || 'No jokers';
      return `${s.deal} cards · Show ≤${s.showLimit} · ${mode} · ${jokers}`;
    },
    form(get, set, disabled) {
      const roundsField = segmented<5 | 10>(
        'Rounds',
        [
          { value: 5, text: '5' },
          { value: 10, text: '10' },
        ],
        () => get().rounds,
        (rounds) => set({ ...get(), rounds }),
        { disabled },
      );
      roundsField.hidden = get().elim !== 'off';

      return h(
        'div',
        { class: 'settings-form' },
        segmented<5 | 7>(
          'Cards dealt',
          [
            { value: 5, text: '5' },
            { value: 7, text: '7' },
          ],
          () => get().deal,
          (deal) => set({ ...get(), deal }),
          { disabled },
        ),
        segmented<5 | 10 | 15 | 20>(
          'Show limit',
          [
            { value: 5, text: '5' },
            { value: 10, text: '10' },
            { value: 15, text: '15' },
            { value: 20, text: '20' },
          ],
          () => get().showLimit,
          (showLimit) => set({ ...get(), showLimit }),
          { disabled },
        ),
        segmented<25 | 40 | 50 | 60>(
          'Wrong-show penalty',
          [
            { value: 25, text: '+25' },
            { value: 40, text: '+40' },
            { value: 50, text: '+50' },
            { value: 60, text: '+60' },
          ],
          () => get().penalty,
          (penalty) => set({ ...get(), penalty }),
          { disabled },
        ),
        segmented<100 | 200 | 'off'>(
          'Out at',
          [
            { value: 100, text: '100' },
            { value: 200, text: '200' },
            { value: 'off', text: 'Off', sub: 'Fixed rounds' },
          ],
          () => get().elim,
          (elim) => {
            roundsField.hidden = elim !== 'off';
            set({ ...get(), elim });
          },
          { disabled },
        ),
        roundsField,
        segmented<'11-13' | '10'>(
          'Face card values',
          [
            { value: '11-13', text: 'J 11 · Q 12 · K 13' },
            { value: '10', text: 'All 10' },
          ],
          () => get().face,
          (face) => set({ ...get(), face }),
          { disabled },
        ),
        h(
          'div',
          { class: 'toggles' },
          toggle(
            'Printed jokers',
            () => get().printedJokers,
            (printedJokers) => set({ ...get(), printedJokers }),
            { disabled, hint: '2 per deck, they weigh 0' },
          ),
          toggle(
            'Cut joker',
            () => get().cutJoker,
            (cutJoker) => set({ ...get(), cutJoker }),
            { disabled, hint: 'The rank turned up each round weighs 0' },
          ),
          toggle(
            'On a wrong Show, others add their weight too',
            () => get().wrongShowOthersScore,
            (wrongShowOthersScore) => set({ ...get(), wrongShowOthersScore }),
            { disabled, hint: 'Off: only the caller takes the penalty' },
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
