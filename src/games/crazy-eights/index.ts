import '@fontsource/bowlby-one/latin-400.css';
import '@fontsource/fredoka/latin-500.css';
import '@fontsource/fredoka/latin-600.css';
import '@fontsource/fredoka/latin-700.css';
import './theme.css';
import { h } from '../../ui/dom';
import { segmented, toggle } from '../../ui/widgets';
import { lazyUI } from '../lazyUI';
import type { GameDef } from '../types';
import {
  DEFAULT_SETTINGS,
  engine,
  parseSettings,
  type CEAction,
  type CESettings,
  type CEState,
  type CEView,
  type ScoringMode,
} from './engine';
import { renderHero } from './hero';
import { renderResults } from './results';

/** Home-card icon: an eight in ink with the four colour shapes, under bunting. viewBox 0 0 100 100. */
const icon = `
  <rect x="4" y="4" width="92" height="92" rx="16" fill="#ffe7b0"/>
  <path d="M8 10H28L18 25ZM30 10H50L40 25Z" fill="#ee4a40"/><path d="M30 10H50L40 25Z" fill="#ffb400"/><path d="M52 10H72L62 25Z" fill="#00897a"/><path d="M74 10H92L83 24Z" fill="#6a4cff"/>
  <g transform="rotate(-9 50 58)"><rect x="27" y="27" width="46" height="63" rx="6" fill="#1f1a3d" stroke="#fffdf5" stroke-width="2"/>
  <path d="M37 32L43 42H31Z" fill="#ee4a40"/><circle cx="63" cy="37" r="5" fill="#ffb400"/><rect x="32" y="75" width="10" height="10" fill="#00897a"/><path d="M57 78Q60 73 63 78T69 78V83Q66 88 63 83T57 83Z" fill="#6a4cff"/>
  <circle cx="50" cy="51" r="7.500" fill="none" stroke="#fffdf5" stroke-width="6.500"/><circle cx="50" cy="66.500" r="8.500" fill="none" stroke="#fffdf5" stroke-width="7"/></g>`;

const game: GameDef<CEState, CEAction, CEView, CESettings> = {
  id: 'crazy-eights',
  name: 'Crazy Eights',
  blurb: 'Match the colour or the sign, make the others draw, and call your last card.',
  rules: [
    'Everybody starts with 7 cards. In turn, play a card that matches the top card in colour (coral triangle, amber circle, teal square, violet wave) or in number or sign.',
    'All eights are wild: they fit on anything, and you choose the colour that goes on. The deck has eight of them; four also make the next player draw 4.',
    'Skip (barrier): the next player misses a turn. Reverse (U-turn): the turn goes the other way round; with two players it works as a skip. +2: the next player draws 2 and misses a turn.',
    'Nothing fits, or you would rather wait? Draw one card. If it fits you may play it at once or keep it.',
    'Strict +4 (on by default): the eight +4 is only allowed when you have no card of the colour in play.',
    'Stacking (off by default): answer a +2 with a +2, or a +4 with a +4, and the next player has to draw for all of them.',
    'Two cards left? Press “Last card!” before you play one of them. If you forget, anybody may catch you until the next player has played or drawn, and you draw 2.',
    'Whoever gets rid of every card first wins the round and scores what the others still hold: numbers their value, signs 20, eights 50. Play one round, or on until somebody has 500 points.',
    'If no cards are left to draw and nobody can play, the smallest hand wins the round.',
  ],
  minPlayers: 2,
  maxPlayers: 6,
  hiddenInfo: true,
  order: 40,
  icon,
  settings: {
    defaults: DEFAULT_SETTINGS,
    parse: parseSettings,
    summary: (s) => {
      const parts = [s.scoring === '500' ? 'First to 500 points' : 'One round'];
      if (s.strictWild4) parts.push('strict +4');
      if (s.stacking) parts.push('stacking');
      return parts.join(' · ');
    },
    form(get, set, disabled) {
      return h(
        'div',
        { class: 'settings-form' },
        segmented<ScoringMode>(
          'Match',
          [
            { value: 'single', text: 'One round', sub: 'First out wins' },
            { value: '500', text: 'To 500 points', sub: 'Several rounds' },
          ],
          () => get().scoring,
          (scoring) => set({ ...get(), scoring }),
          { disabled },
        ),
        h(
          'div',
          { class: 'toggles' },
          toggle(
            'Strict +4',
            () => get().strictWild4,
            (strictWild4) => set({ ...get(), strictWild4 }),
            { disabled, hint: 'Eight +4 only when you have no card of the colour in play' },
          ),
          toggle(
            'Stacking',
            () => get().stacking,
            (stacking) => set({ ...get(), stacking }),
            { disabled, hint: 'Answer a +2 with a +2, or a +4 with a +4, to pass it on' },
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
