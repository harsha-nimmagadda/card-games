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

/** Home-card icon: Ace of Hearts & a Joker star card with gold accent. viewBox 0 0 100 100. */
const icon = `
  <rect x="16" y="22" width="40" height="56" rx="5" fill="#fdfcf7" stroke="#222" stroke-width="1.8" transform="rotate(-12 36 50)"/>
  <text x="25" y="42" font-family="Georgia,serif" font-weight="700" font-size="16" fill="#c8102e" transform="rotate(-12 36 50)">A</text>
  <path d="M36 52 c-4 -6 -11 -2 -11 4 c0 6 11 12 11 12 s11 -6 11 -12 c0 -6 -7 -10 -11 -4z" fill="#c8102e" transform="rotate(-12 36 50)"/>
  <rect x="42" y="18" width="40" height="56" rx="5" fill="#fdfcf7" stroke="#222" stroke-width="1.8" transform="rotate(10 62 46)"/>
  <polygon points="62,31 65.2,40 74.5,40 67,45.5 69.8,54.5 62,49 54.2,54.5 57,45.5 49.5,40 58.8,40" fill="#e8b64c" stroke="#78350f" stroke-width="1.4" transform="rotate(10 62 46)"/>
  <circle cx="72" cy="76" r="14" fill="#081e14" stroke="#e8b64c" stroke-width="2"/>
  <text x="72" y="80" text-anchor="middle" font-family="system-ui,sans-serif" font-weight="800" font-size="11" fill="#e8b64c">LOW</text>`;

const game: GameDef<LCState, LCAction, LCView, LCSettings> = {
  id: 'least-count',
  name: 'Least Count',
  blurb: 'Drop high cards and sets, watch the joker, and call Show with the lowest total.',
  rules: [
    'Each player is dealt 5 or 7 cards (1 deck for 2–4 players, 2 decks for 5–6).',
    'Card values: Ace = 1, 2–10 = face value, J/Q/K = 11/12/13 (or all 10), and all jokers = 0.',
    'On your turn, discard one card or a set of the same rank, then pick one card from the deck or the previous player’s discard.',
    'From your second turn of the round, you may call Show instead of discarding if your total is within the show limit.',
    'If your total is strictly lowest, everyone else scores their hand. Ties or beaten calls score the wrong-show penalty!',
    'Reach the elimination score and you are out (last standing wins), or play a fixed number of rounds for the lowest score.',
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
      const mode = s.elim === 'off' ? `${s.rounds} rounds` : `Elim ${s.elim}`;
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
          'Elimination score',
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
            { disabled, hint: '2 per deck, worth 0' },
          ),
          toggle(
            'Cut joker rank',
            () => get().cutJoker,
            (cutJoker) => set({ ...get(), cutJoker }),
            { disabled, hint: 'Face-up card rank counts as 0 each round' },
          ),
          toggle(
            'Others add their totals on a wrong show',
            () => get().wrongShowOthersScore,
            (wrongShowOthersScore) => set({ ...get(), wrongShowOthersScore }),
            { disabled, hint: 'Off: only the caller takes the penalty' },
          ),
        ),
      );
    },
  },
  engine,
  createUI: lazyUI(() => import('./ui').then((m) => m.createUI)),
};

export default game;
